package org

import (
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

func TestPublicConfigAllowlist(t *testing.T) {
	var p RuntimePublicSettings
	for _, v := range []sysConfig{{ConfigKey: "custom", ConfigValue: "private"}, {ConfigKey: "commerce.contract.prefix", ConfigValue: "private"}, {ConfigKey: "sales.margin.redline_pct", IsBuiltin: true, ConfigValue: "NaN"}} {
		if len(p.apply(v)) != 0 {
			t.Fatal("unbound config exposed")
		}
	}
	p.apply(sysConfig{ConfigKey: "sales.margin.redline_pct", ConfigValue: "13.5", IsBuiltin: true})
	if p.ContractPrefix != "" || p.DefaultMarginRedlinePct != 13.5 {
		t.Fatal(p)
	}
}

// 复用 TestOrgPostgres 的独立 schema 和回滚事务。
func testRuntimeBridge(t *testing.T, tx *gorm.DB, router *gin.Engine, actor *shared.AuthUser) {
	t.Helper()
	orig := *actor
	defer func() { *actor = orig }()
	exec := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, file := range []string{"004_workflow_engine.sql", "019_admin_menu_post_config.sql", "034_workflow_dispatch.sql", "052_workflow_designer.sql", "053_runtime_config_bridge.sql", "053_runtime_config_bridge.sql"} {
		raw, err := os.ReadFile("../../../migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		exec(string(raw))
	}
	call := func(method, path string, status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/api/v1/"+path, nil))
		if w.Code != status {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		return w.Body.String()
	}
	exec(`UPDATE sys_settings SET watermark_enabled=true,general='{"storage":{"maxFileSizeMb":17},"mail":{"authSecretEnc":"PRIVATE"}}';
 INSERT INTO sys_configs(id,config_key,config_name,config_group,config_value) VALUES('custom','custom','custom','custom','PRIVATE');
 INSERT INTO sys_notifications(id,user_id,category,title,content,biz_type,biz_id,link_path)
 VALUES('wf-sla-test','user:fangm','urge','审批已超时','业务复核','workflow','b2','/workflow-center/my-unfinished-workitem') ON CONFLICT DO NOTHING;
 INSERT INTO sys_notifications(id,user_id,title,category) VALUES ('n1','user:wanghy','审批','workflow'),('n2','user:wanghy','其他','system'),('n3','user:admin','PRIVATE','system');
 INSERT INTO sys_sub_admins(id,user_id,modules) VALUES('sub','user:wanghy','["字典管理"]')`)
	*actor = shared.AuthUser{ID: "user:fangm"}
	if !strings.Contains(call("GET", "notifications?category=urge&unreadOnly=true", 200), "审批已超时") {
		t.Fatal("missing SLA reminder")
	}
	*actor = shared.AuthUser{ID: "user:wanghy"}
	call("GET", "admin/system/dictionaries", 200)
	call("GET", "admin/org/users", 403)
	call("GET", "admin/monitor/events", 403)
	exec("UPDATE sys_sub_admins SET status='disabled' WHERE id='sub'")
	call("GET", "admin/system/dictionaries", 403)
	for path, want := range map[string]string{
		"org/staff-options?keyword=wanghy":        `"active":true`,
		"runtime/menus":                           `"menuKey":`,
		"runtime/dictionaries?codes=reason":       `"reason":[{`,
		"runtime/settings":                        `"maxFileSizeMb":17`,
		"notifications?category=workflow&limit=1": `"unreadCount":2`,
	} {
		body := call("GET", path, 200)
		if strings.Contains(body, "PRIVATE") || !strings.Contains(body, want) {
			t.Fatalf("unexpected %s response, missing %s", path, want)
		}
	}
	call("POST", "notifications/n3/read", 404)
	call("POST", "notifications/n1/read", 200)
	call("POST", "notifications/n1/read", 200)
	call("POST", "notifications/read-all", 200)
	if !strings.Contains(call("GET", "notifications?unreadOnly=true", 200), `"items":[]`) {
		t.Fatal("inbox not cleared")
	}
	*actor = orig
	if !strings.Contains(call("GET", "notifications", 200), `"unreadCount":1`) {
		t.Fatal("read-all crossed accounts")
	}
	bindings := call("GET", "admin/configs/binding-status", 200)
	if strings.Contains(bindings, "PRIVATE") || !strings.Contains(bindings, `"bound":false`) {
		t.Fatal("binding disclosure")
	}
	exec(`INSERT INTO wf_instances(id,instance_no,template_code,template_name,title,initiator_id,initiator_name,dept_name,status,current_node_index,nodes_json,sla_deadline)
 VALUES('b2','b2','wf_expense','测试','测试','user:wanghy','王','销售','RUNNING',0,'[{}]',now());
 INSERT INTO wf_tasks(id,instance_id,node_index,node_name,assignee_id,assignee_name,task_type)
 VALUES('b2-task','b2',0,'审批','user:wanghy','王','APPROVE');
 INSERT INTO wf_event_outbox(message_id,instance_id,task_id,payload) VALUES('msg','b2','b2-task','{"event":"workflow.urge","instanceId":"b2","taskId":"b2-task"}');
 CREATE TABLE crm_customers(owner_id text, owner_name text, dept_id text, dept_name text, updated_at timestamptz);
 INSERT INTO crm_customers(owner_id) VALUES('user:wanghy'),('user:admin');
 CREATE TABLE sal_projects (LIKE crm_customers,stage_active boolean,stage text);
 INSERT INTO sal_projects(owner_id,stage_active,stage) VALUES('user:wanghy',true,'2-1'),('user:wanghy',true,'lost');
 CREATE TABLE com_sales_contracts(owner_id text,owner_name text,dept_id text);
 INSERT INTO com_sales_contracts(owner_id) VALUES('user:wanghy');
 CREATE TABLE del_pmp_orders(owner_id text,dept_id text,tech_lead_id text,tech_lead_name text,pmp_stage text,updated_at timestamptz);
 INSERT INTO del_pmp_orders(owner_id,tech_lead_id,pmp_stage) VALUES('user:wanghy','user:wanghy','启动');
 CREATE TABLE srv_tickets_400(assignee_id text,assignee_name text,status text);
 INSERT INTO srv_tickets_400(assignee_id,status) VALUES('user:wanghy','处理中'),('user:wanghy','已关闭')`)
	data, err := handover(tx, &mutation{id: "user:wanghy", body: []byte(`{"targetUserId":"user:fangm","scopes":["customers","pendingWorkflows"]}`)})
	if err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(data)
	if !strings.Contains(string(encoded), `"totalTransferred":2`) {
		t.Fatal(string(encoded))
	}
	var n int64
	if err := tx.Table("wf_tasks").Where("id='b2-task' AND assignee_id='user:fangm'").Count(&n).Error; err != nil || n != 1 {
		t.Fatal("task not transferred", err)
	}
	counts, err := transferScopes(tx, User{ID: "user:wanghy"}, User{ID: "user:fangm", Name: "方明"}, []string{"contracts", "opportunities", "workOrders", "customers"})
	if err != nil || counts["contracts"] != 1 || counts["opportunities"] != 1 || counts["workOrders"] != 2 || counts["customers"] != 0 {
		t.Fatal(counts, err)
	}
	call("POST", "admin/monitor/workflow-events/b2/retry", 503)
	if !strings.Contains(call("GET", "admin/monitor/events", 200), `"failedCount":1`) {
		t.Fatal("retry failure not recorded")
	}
	sent, failed, err := retryPending(tx, "b2", func(e pendingEvent) error {
		if e.MessageID != "msg" || e.Event != "workflow.urge" {
			return errors.New("event mismatch")
		}
		return nil
	})
	if err != nil || sent != 1 || failed != 0 {
		t.Fatal(sent, failed, err)
	}
	call("POST", "admin/monitor/workflow-events/b2/retry", 200)
}
