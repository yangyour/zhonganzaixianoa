package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

func designerDB(t *testing.T) *gorm.DB {
	t.Helper()
	db := testDB(t)
	org, err := os.ReadFile("../../../migrations/003_org_dict_audit.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Exec(`ALTER TABLE sys_users ADD dept_id text DEFAULT 'd', ADD manager_id text DEFAULT '',
 ADD is_admin boolean DEFAULT false, ADD is_dept_lead boolean DEFAULT false, ADD role_ids jsonb DEFAULT '[]';
 CREATE TABLE sys_configs(config_key text PRIMARY KEY,config_value text);
 INSERT INTO sys_configs VALUES ('workflow.default_sla_hours','36');` + string(org) + `
 INSERT INTO sys_depts(id,ancestors_path,name,code,leader_id) VALUES ('d','/d','销售','d','chenzy');
 UPDATE sys_users SET manager_id='user:wusq' WHERE username='wanghy';
 UPDATE sys_users SET is_admin=true WHERE username='admin';
 UPDATE sys_users SET is_dept_lead=true WHERE username='lijh';
 UPDATE sys_users SET title='经理',role_ids='["r1"]' WHERE username IN ('lijh','chenzy');
 INSERT INTO sys_users(id,username,name,status,title,role_ids) VALUES('user:off','off','离职','resigned','经理','["r1"]');`).Error; err != nil {
		t.Fatal(err)
	}
	return db
}

func designerHTTP(t *testing.T, db *gorm.DB) func(string, string, string, string, int) json.RawMessage {
	t.Helper()
	engine := gin.New()
	NewModule(&shared.Deps{DB: db}).RegisterRoutes(engine.Group("/api/v1", func(c *gin.Context) {
		id := c.GetHeader("Actor")
		if id != "" {
			c.Set(shared.ContextUserKey, &shared.AuthUser{ID: canonicalUserID(id), Name: id, IsAdmin: id == "admin"})
		}
	}))
	return func(actor, method, path, body string, status int) json.RawMessage {
		t.Helper()
		r := httptest.NewRequest(method, "/api/v1/"+path, strings.NewReader(body))
		r.Header.Set("Actor", actor)
		w := httptest.NewRecorder()
		engine.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, status, w.Body)
		}
		var out struct{ Data json.RawMessage }
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out.Data
	}
}

const adminPath = "admin/workflows/templates"
const design = `{"code":"wf_design","name":"差旅","category":"办公","isBuiltin":true,"version":90,"slaHours":0,
 "formSchema":[{"key":"place","label":"目的地","type":"text","required":true}],
 "nodes":[{"type":"START","label":"开始"},{"type":"SUBMIT","label":"提交"},
 {"id":"lead","type":"APPROVE","label":"经理","assigneeType":"DIRECT_MANAGER","condition":{"field":"amount","operator":">=","value":500}},
 {"id":"team","type":"APPROVE","label":"复核","assigneeType":"ROLE","roleIds":["r1"],"signMode":"OR"},
 {"type":"CC","label":"抄送","assigneeType":"POST","postNames":["经理"],"condition":{"field":"urgent","operator":"==","value":true}},
 {"type":"APPROVE","label":"终审","assigneeType":"DEPT_LEAD","condition":{"field":"marginBelowRedline","operator":"==","value":"true"},"slaHours":2},
 {"type":"END","label":"完成"}]}`

func TestTemplateCRUD(t *testing.T) {
	db := designerDB(t)
	call := designerHTTP(t, db)
	const path = adminPath + "/wf_design"
	for _, r := range [][2]string{{"GET", adminPath}, {"POST", adminPath}, {"PUT", path}, {"DELETE", path}, {"POST", path + "/clone"}, {"POST", path + "/preview-route"}} {
		call("", r[0], r[1], "{}", 401)
		call("wanghy", r[0], r[1], "{}", 403)
	}
	call("admin", "DELETE", adminPath+"/wf_expense", "", 400)
	for _, bad := range []string{strings.Replace(design, "wf_design", "bad/code", 1), strings.Replace(design, "START", "END", 1), strings.ReplaceAll(design, "APPROVE", "CC"), strings.Replace(design, "SUBMIT", "CC", 1), strings.Replace(design, "END", "START", 1), strings.Replace(design, "amount", "other", 1), strings.Replace(design, "OR", "X", 1)} {
		call("admin", "POST", adminPath, bad, 400)
	}
	var tpl Template
	decode := func(raw json.RawMessage) Template {
		t.Helper()
		var x Template
		if err := json.Unmarshal(raw, &x); err != nil {
			t.Fatal(err)
		}
		return x
	}
	tpl = decode(call("admin", "POST", adminPath, design, 200))
	if tpl.IsBuiltin || tpl.Version != 1 || !tpl.Enabled || !tpl.AllowSelfSelectCC || tpl.UpdatedBy != "user:admin" || tpl.UpdatedAt.IsZero() || tpl.TimeoutAction != "remind" {
		t.Fatal(tpl)
	}
	call("admin", "POST", adminPath, design, 400)
	call("admin", "PUT", path, `{"nodes":[]}`, 400)
	call("admin", "PUT", path, `{"timeoutAction":"invalid"}`, 400)
	tpl = decode(call("admin", "PUT", path, `{"code":"other","name":"出差","sortOrder":31,"hidden":true,"allowSelfSelectCc":false,"timeoutAction":"none","version":100}`, 200))
	if tpl.Code != "wf_design" || tpl.Name != "出差" || tpl.Version != 2 || tpl.AllowSelfSelectCC || !tpl.Hidden || len(tpl.Nodes) != 7 || len(tpl.FormSchema) != 1 {
		t.Fatal(tpl)
	}
	verifyCatalog := func(visible bool) {
		t.Helper()
		var list []Template
		if err := json.Unmarshal(call("wanghy", "GET", "workflows/templates", "", 200), &list); err != nil {
			t.Fatal(err)
		}
		for _, x := range list {
			if x.Code == tpl.Code {
				if !visible || len(x.Nodes) != 7 || len(x.FormSchema) != 1 || x.Version != 4 || x.AllowSelfSelectCC || x.TimeoutAction != "none" {
					t.Fatal(x)
				}
				return
			}
		}
		if visible || len(list) != 33 {
			t.Fatalf("visible=%t len=%d", visible, len(list))
		}
	}
	verifyCatalog(false)
	call("admin", "PUT", path, `{"hidden":false,"enabled":false}`, 200)
	verifyCatalog(false)
	const start = `{"templateCode":"wf_design","title":"出差","formData":{"ccUserIds":["admin"]}}`
	call("wanghy", "POST", "workflows/instances", start, 403)
	call("admin", "PUT", path, `{"enabled":true}`, 200)
	verifyCatalog(true)
	clone := decode(call("admin", "POST", adminPath+"/wf_expense/clone", "{}", 200))
	if clone.Code == "" || clone.Code == "wf_expense" || clone.IsBuiltin || clone.Version != 1 || len(clone.Nodes) != 5 {
		t.Fatal(clone)
	}
	call("admin", "DELETE", adminPath+"/"+clone.Code, "", 200)
	var inst Instance
	if err := json.Unmarshal(call("wanghy", "POST", "workflows/instances", start, 200), &inst); err != nil {
		t.Fatal(err)
	}
	assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC'", 0, inst.ID)
	call("admin", "DELETE", path, "", 400)
	var list []WorkflowTemplateAdminDTO
	if err := json.Unmarshal(call("admin", "GET", adminPath, "", 200), &list); err != nil || len(list) != 34 {
		t.Fatal(err, len(list))
	}
	for _, x := range list {
		if x.Code == "wf_design" && (x.RunningCount != 1 || x.InstanceCount != 1 || x.Version != 4 || len(x.FormSchema) != 1 || len(x.Nodes) != 7) {
			t.Fatal(x)
		}
	}
	call("admin", "POST", "workflows/tasks/"+inst.ID+"/action", `{"action":"force_complete"}`, 200)
	call("admin", "DELETE", path, "", 200)
	call("admin", "DELETE", path, "", 404)
	assertCount(t, db, "wf_templates", "code='wf_design'", 0)
	assertCount(t, db, "wf_instances", "id=? AND template_code='wf_design' AND status='APPROVED'", 1, inst.ID)
	if !strings.Contains(string(call("wanghy", "GET", "workflows/tasks?mode=mine&templateCode=wf_design", "", 200)), inst.ID) {
		t.Fatal("history missing")
	}
	assertCount(t, db, "sys_audit_logs", "module='workflow' AND user_id='user:admin'", 7)
}

func TestDynamicPeople(t *testing.T) {
	db := designerDB(t)
	input := routeInput{InitiatorID: "user:wanghy", SelectedApprovers: json.RawMessage(`{"a":["wusq","user:wusq","off"]}`)}
	check := func(n Node, want string) {
		t.Helper()
		people, err := resolvePeople(db, n, 2, input)
		if err != nil {
			t.Fatal(err)
		}
		var ids []string
		for _, p := range people {
			ids = append(ids, bareUserID(p.ID))
		}
		if strings.Join(ids, ",") != want {
			t.Fatalf("%s: %+v want %s", n.AssigneeType, people, want)
		}
	}
	check(Node{Assignees: []Person{{"u", "U"}, {"user:u", "U"}}}, "u")
	role := Node{AssigneeType: "ROLE", RoleIDs: []string{"r1"}}
	check(role, "chenzy,lijh")
	check(Node{AssigneeType: "POST", PostNames: []string{"经理"}}, "chenzy,lijh")
	check(Node{AssigneeType: "DIRECT_MANAGER"}, "wusq")
	check(Node{AssigneeType: "DEPT_LEAD"}, "chenzy")
	check(Node{ID: "a", AssigneeType: "INITIATOR_SELECT"}, "wusq")
	input.SelectedApprovers = json.RawMessage(`[{"id":"lijh","name":"冒名"}]`)
	check(Node{AssigneeType: "INITIATOR_SELECT"}, "lijh")
	if err := db.Exec(`UPDATE sys_depts SET leader_id='user:off';
 CREATE TABLE sys_user_roles(user_id text,role_id text);
 INSERT INTO sys_user_roles VALUES('user:wusq','r1'),('user:off','r1');`).Error; err != nil {
		t.Fatal(err)
	}
	check(role, "wusq")
	check(Node{AssigneeType: "DEPT_LEAD"}, "lijh")
	check(Node{AssigneeType: "ROLE", RoleIDs: []string{"unknown"}, Assignees: []Person{{"lijh", "李"}}}, "lijh")
	check(Node{AssigneeType: "POST", PostNames: []string{"未知"}}, "admin")
}

func TestPreviewAndDispatch(t *testing.T) {
	db := designerDB(t)
	call := designerHTTP(t, db)
	call("admin", "POST", adminPath, design, 200)
	const path = adminPath + "/wf_design/preview-route"
	call("admin", "POST", path, "{}", 400)
	var route struct {
		MatchedNodes []struct {
			Index                       int
			Label, SignMode, SkipReason string
			Skipped                     bool
			ResolvedAssignees           []Person
		}
	}
	raw := call("admin", "POST", path, `{"initiatorId":"wanghy","amount":499.99,"urgent":false,"marginBelowRedline":true}`, 200)
	if err := json.Unmarshal(raw, &route); err != nil {
		t.Fatal(err)
	}
	ns := route.MatchedNodes
	if len(ns) != 7 || !ns[2].Skipped || ns[2].SkipReason == "" || ns[2].ResolvedAssignees == nil || !ns[4].Skipped || ns[3].SignMode != "OR" || len(ns[3].ResolvedAssignees) != 2 || ns[5].ResolvedAssignees[0].ID != "user:chenzy" {
		t.Fatal(string(raw))
	}
	assertCount(t, db, "wf_instances", "true", 20)
	assertCount(t, db, "wf_tasks", "true", 36)
	assertCount(t, db, "sys_audit_logs", "true", 1)
	var fromDrawer Instance
	if err := json.Unmarshal(call("wanghy", "POST", "workflows/instances", `{"templateCode":"wf_design","title":"抽屉发起","amount":500,"ccUserIds":["wusq","off"],"formData":{"urgency":"加急"}}`, 200), &fromDrawer); err != nil {
		t.Fatal(err)
	}
	assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC' AND assignee_id='user:wusq'", 1, fromDrawer.ID)
	assertCount(t, db, "wf_tasks", "instance_id=? AND node_index=2 AND task_type='APPROVE' AND assignee_id='user:wusq'", 1, fromDrawer.ID)
	if fromDrawer.Nodes[4].Status == "skipped" {
		t.Fatal("urgent CC skipped")
	}
	s := NewModule(&shared.Deps{DB: db}).service
	ctx := context.Background()
	start := StartRequest{TemplateCode: "wf_design", Title: "出差", Amount: "499.99", IdempotencyKey: "once", FormData: json.RawMessage(`{"marginBelowRedline":true,"ccUserIds":["admin","user:admin","off"]}`)}
	for range 2 {
		if _, err := s.start(ctx, &shared.AuthUser{ID: "wanghy"}, start); err != nil {
			t.Fatal(err)
		}
	}
	var i Instance
	if err := db.Take(&i, "template_code='wf_design' AND title='出差'").Error; err != nil {
		t.Fatal(err)
	}
	if i.CurrentNodeIndex != 3 || i.Nodes[2].Status != "skipped" || time.Until(i.SLADeadline).Round(time.Minute) != 36*time.Hour {
		t.Fatal(i)
	}
	assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC' AND assignee_id='user:admin'", 1, i.ID)
	assertCount(t, db, "wf_tasks", "instance_id=? AND node_index=2", 0, i.ID)
	var tasks []Task
	if err := db.Where("instance_id=? AND node_index=3", i.ID).Find(&tasks).Error; err != nil || len(tasks) != 2 {
		t.Fatal(tasks, err)
	}
	// 发起后改派部门负责人，下一节点使用新的负责人。
	if err := db.Exec("UPDATE sys_depts SET leader_id='user:wusq'").Error; err != nil {
		t.Fatal(err)
	}
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, task := range tasks {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results <- s.act(ctx, &shared.AuthUser{ID: task.AssigneeID}, []string{task.ID}, ActionRequest{Action: "approve"}, "")
		}()
	}
	wg.Wait()
	a, b := <-results, <-results
	if !(a == nil && errors.Is(b, errConflict) || b == nil && errors.Is(a, errConflict)) {
		t.Fatal(a, b)
	}
	assertCount(t, db, "wf_tasks", "instance_id=? AND node_index=3 AND state='CANCELLED'", 1, i.ID)
	assertCount(t, db, "wf_tasks", "instance_id=? AND node_index=4", 0, i.ID)
	assertCount(t, db, "wf_tasks", "instance_id=? AND node_index=5 AND state='PENDING' AND assignee_id='user:wusq'", 1, i.ID)
	assertCount(t, db, "wf_instances", "id=? AND current_node_index=5 AND sla_deadline BETWEEN now()+interval '119 minutes' AND now()+interval '121 minutes'", 1, i.ID)
}

func TestConditionBoundaries(t *testing.T) {
	for op, want := range map[string]bool{">=": true, ">": false, "<=": true, "<": false, "==": true} {
		cond := NodeCondition{Field: "amount", Operator: op, Value: json.RawMessage(`"9999999999999999.98"`)}
		if got, err := matches(&cond, routeInput{Amount: "9999999999999999.98"}); err != nil || got != want {
			t.Fatal(op, got, err)
		}
		if got, err := matches(&cond, routeInput{Amount: "9999999999999999.99"}); err != nil || got != (op == ">" || op == ">=") {
			t.Fatal(op, got, err)
		}
	}
}

func TestSkipAllAndAuditRollback(t *testing.T) {
	db := designerDB(t)
	call := designerHTTP(t, db)
	const path = adminPath + "/wf_expense"
	call("admin", "PUT", path, `{"nodes":[{"type":"START","label":"开始"},{"type":"SUBMIT","label":"提交"},
 {"type":"CC","label":"传阅","assigneeType":"INITIATOR_SELECT","id":"notify"},
 {"type":"APPROVE","label":"复核","condition":{"field":"urgent","operator":"==","value":true}},
 {"type":"END","label":"完成"}],"formSchema":[{"key":"reason","type":"textarea","label":"事由"}]}`, 200)
	if err := db.Exec(`CREATE TABLE syn_expense_accounts(id text PRIMARY KEY,owner_id text,amount numeric,status text);
 INSERT INTO syn_expense_accounts VALUES('e','wanghy',20,'审批中')`).Error; err != nil {
		t.Fatal(err)
	}
	body := `{"templateCode":"wf_expense","title":"费用","relatedBizType":"expense","relatedBizId":"e","amount":20,"formData":{"selectedApprovers":{"notify":["lijh","off"]}},"idempotencyKey":"skip-all"}`
	for range 2 {
		var inst Instance
		if err := json.Unmarshal(call("wanghy", "POST", "workflows/instances", body, 200), &inst); err != nil {
			t.Fatal(err)
		}
		if inst.Status != "APPROVED" || inst.CurrentNodeIndex != 4 || inst.Nodes[3].Status != "skipped" {
			t.Fatal(inst)
		}
		assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC' AND assignee_id='user:lijh'", 1, inst.ID)
		assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='APPROVE'", 0, inst.ID)
		assertCount(t, db, "wf_writeback_events", "instance_id=?", 1, inst.ID)
	}
	assertCount(t, db, "syn_expense_accounts", "id='e' AND status='已审批'", 1)
	if err := db.Exec("ALTER TABLE sys_audit_logs RENAME TO unavailable_audit").Error; err != nil {
		t.Fatal(err)
	}
	call("admin", "PUT", path, `{"enabled":false}`, 500)
	assertCount(t, db, "wf_templates", "code='wf_expense' AND enabled AND version=2 AND is_builtin", 1)
}

func TestSLA(t *testing.T) {
	db := designerDB(t)
	for _, value := range []string{"", "0", "-1", "invalid", "99999999999"} {
		if err := db.Exec("UPDATE sys_configs SET config_value=?", value).Error; err != nil {
			t.Fatal(err)
		}
		if h, err := templateHours(db, -1); err != nil || h != 24 {
			t.Fatal(h, err)
		}
	}
	if err := scanSLA(db); err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`CREATE TABLE sys_notifications(id text PRIMARY KEY,user_id text NOT NULL,category text,title text,content text,biz_type text,biz_id text,link_path text);
 UPDATE wf_instances SET sla_deadline=now()+interval '1 day';
 UPDATE wf_instances SET sla_deadline=now()-interval '1 hour' WHERE template_code IN ('wf_sales_contract','wf_expense');
 UPDATE wf_templates SET timeout_action='none' WHERE code='wf_expense';`).Error; err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := scanSLA(db); err != nil {
			t.Fatal(err)
		}
		assertCount(t, db, "sys_notifications", "true", 2)
		assertCount(t, db, "sys_notifications", "category='urge' AND biz_id='demo-XSHT-202612-0194' AND user_id IN ('user:admin','user:wusq')", 2)
	}
}
