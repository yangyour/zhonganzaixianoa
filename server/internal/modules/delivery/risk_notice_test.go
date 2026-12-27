package delivery

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

func TestRiskInbox(t *testing.T) {
	tx := postgresTx(t)
	exec := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"001_auth_sessions", "002_edition_rbac", "003_org_dict_audit", "004_workflow_engine", "008_sales_leads_projects", "010_commerce_contracts_finance", "011_consign_pmp_delivery", "061_delivery_risk_details", "019_admin_menu_post_config", "034_workflow_dispatch", "034_workflow_dispatch"} {
		raw, err := os.ReadFile("../../../migrations/" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		exec(string(raw))
	}
	exec(`INSERT INTO sys_users (id,username,name,title,role_ids,data_scope,status,password_hash)
 SELECT 'user:'||k,k,k,title,'["role:test-delivery"]','BUSINESS_RELATED',s,''
 FROM (VALUES
 ('seller','客户经理','active'),('lead','交付总监','active'),('peer','交付总监','active'),
 ('denied','交付经理','active'),('disabled','交付经理','disabled'),('no-inbox','售后经理','active'),
 ('technician','交付工程师','active')) seed(k,title,s);
 INSERT INTO sys_role_permissions(role_id,role_name,data_scope,default_actions)
 VALUES('role:test-delivery','交付测试','BUSINESS_RELATED','["consign.pmpDelivery:view","workflow.unread:view","consign.poc:view"]');
 INSERT INTO sys_user_action_overrides(user_id,user_name,resource_code,action_code,effect)
 VALUES ('user:denied','denied','consign.pmpDelivery','view','DENY'),('user:no-inbox','no-inbox','workflow.unread','view','DENY');
 UPDATE del_pmp_orders SET owner_id='user:seller',tech_lead_id='user:technician',
 collaborators='["user:lead","user:denied","user:disabled","user:no-inbox"]'
 WHERE order_type='DELIVERY';`)
	d := &shared.Deps{DB: tx}
	if _, err := rbac.NewModule(d); err != nil {
		t.Fatal(err)
	}
	actor := &shared.AuthUser{ID: "user:technician", Name: "工程师", DataScope: shared.ScopeBusinessRelated}
	router := gin.New()
	router.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	group := router.Group("")
	RegisterRoutes(group, d)
	workflow.NewModule(d).RegisterRoutes(group)
	call := func(method, path, body string, code int) string {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		if w.Code != code {
			t.Fatal(method, path, w.Code)
		}
		return w.Body.String()
	}
	const base = "/delivery/orders/del:202612-0136"
	check := func(table, filter string, want int64) {
		t.Helper()
		var n int64
		if err := tx.Table(table).Where(filter).Count(&n).Error; err != nil || n != want {
			t.Fatal(table, n, want, err)
		}
	}
	const notices = "related_biz_type='deliveryRisk'"
	const tasks = "instance_id IN (SELECT id FROM wf_instances WHERE " + notices + ")"
	call("POST", base+"/risks", `{"riskLevel":"中风险","description":"中风险样例"}`, 200)
	check("wf_instances", notices, 0)
	for i, level := range []string{"高风险", "阻塞风险"} {
		raw := call("POST", base+"/risks", fmt.Sprintf(`{"riskLevel":%q,"description":"不应复制","mitigationPlan":"应对正文"}`, level), 200)
		var out struct{ Data risk }
		if err := json.Unmarshal([]byte(raw), &out); err != nil || out.Data.ID == "" {
			t.Fatal("missing risk")
		}
		call("POST", base+"/risks", fmt.Sprintf(`{"riskId":%q,"mitigationPlan":"已更新"}`, out.Data.ID), 200)
		check("wf_instances", notices, int64(i+1))
		check("wf_tasks", tasks+" AND task_type='CC' AND assignee_id IN ('user:lead','user:seller')", int64(2*(i+1)))
		check("wf_tasks", tasks, int64(2*(i+1)))
	}
	actor.ID = "user:lead"
	_, unread, err := workflow.InboxCounts(tx, actor)
	if err != nil || unread != 2 {
		t.Fatal("unread", unread, err)
	}
	var item workflow.Task
	if err := tx.Where(tasks + " AND assignee_id='user:lead'").Take(&item).Error; err != nil {
		t.Fatal(err)
	}
	detail := call("GET", "/workflows/instances/"+item.InstanceID, "", 200)
	for _, s := range []string{"不应复制", "应对正文", "思乐数据", "1280000", "HT-202612"} {
		if strings.Contains(detail, s) {
			t.Fatal("待阅泄露业务内容")
		}
	}
	call("POST", "/workflows/tasks/"+item.ID+"/action", `{"action":"read"}`, 200)
	_, unread, err = workflow.InboxCounts(tx, actor)
	if err != nil || unread != 1 {
		t.Fatal("read", unread, err)
	}
	actor.ID = "user:peer"
	call("GET", base, "", 404)
	call("GET", "/workflows/instances/"+item.InstanceID, "", 404)
	actor.ID = "user:technician"
	var medium risk
	if err := tx.Where("description='中风险样例'").Take(&medium).Error; err != nil {
		t.Fatal(err)
	}
	for _, level := range []string{"高风险", "高风险", "阻塞风险"} {
		call("POST", base+"/risks", fmt.Sprintf(`{"riskId":%q,"riskLevel":%q}`, medium.ID, level), 200)
	}
	call("POST", base+"/risks", fmt.Sprintf(`{"riskId":%q,"riskLevel":"中风险"}`, medium.ID), 400)
	check("wf_instances", notices, 4)
	check("wf_tasks", tasks, 8)
	// 审批委托不授予待阅或原单权限，风险只留在被选中的站内收件箱。
	check("wf_event_outbox", tasks, 0)
	exec(`INSERT INTO wf_delegations(id,delegator_id,delegator_name,delegatee_id,delegatee_name,delegation_type,start_date,end_date)
 VALUES('test','user:lead','lead','user:peer','peer','全部',current_date,current_date)`)
	actor.ID = "user:peer"
	inbox := call("GET", "/workflows/tasks?mode=unread", "", 200)
	if strings.Contains(inbox, "PMP-RISK-") || strings.Contains(inbox, "风险预警") || strings.Contains(inbox, "不应复制") {
		t.Fatal("审批委托泄露风险待阅")
	}
	call("GET", base, "", 404)
	call("GET", "/workflows/instances/"+item.InstanceID, "", 404)
	actor.ID = "user:lead"
	ownInbox := call("GET", "/workflows/tasks?mode=unread", "", 200)
	if !strings.Contains(ownInbox, "风险预警") {
		t.Fatal("授权人员未收到风险待阅")
	}
	actor.ID = "user:technician"
	// 写入待阅失败时，上报及待阅一起回滚。
	exec("ALTER TABLE wf_tasks ADD CONSTRAINT reject_cc CHECK(task_type<>'CC') NOT VALID")
	call("POST", base+"/risks", `{"riskLevel":"高风险","description":"应回滚"}`, 500)
	check("del_pmp_risk_logs", "description='应回滚'", 0)
	check("wf_instances", notices, 4)
}
