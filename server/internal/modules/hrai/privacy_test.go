package hrai

import (
	"context"
	"strings"
	"testing"

	"zhonganoa-server/internal/shared"
)

type maskedScope struct{ adminAllOrSelfScope }

func (maskedScope) HasAction(_ context.Context, _ *shared.AuthUser, _ string, action string) bool {
	return action == "view"
}

func TestAIVisibilityAndMasking(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	flags := featureFlags{"synergy.portal": true, "sales.projects": true, "consign.pmpDelivery": true}
	deps := &shared.Deps{DB: db, Features: flags, Perm: maskedScope{}}
	user := testAPI(t, deps, &shared.AuthUser{ID: "user:wanghy", Name: "王海洋", DeptID: "dept:sales-1"})
	admin := testAPI(t, deps, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
	exec := func(sql string) {
		t.Helper()
		if err := db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO sal_projects(id,name,customer_name,owner_id,owner_name,expected_amount) VALUES('p1','甲方项目','甲','user:wanghy','王海洋',987000),('p2','私有项目','乙','user:other','其他',332000)`)
	raw := user("POST", "/ai/chat", `{"message":"汇总一下本月重点销售商机与交付风险"}`, 200)
	if !strings.Contains(raw, "甲方项目") || strings.Contains(raw, "私有项目") || strings.Contains(raw, "98.7") || strings.Contains(raw, "amountWan") || strings.Contains(raw, "¥") {
		t.Fatal(raw)
	}
	exec("UPDATE sal_projects SET risk_type='员工月薪 765432',name='薪资 321987' WHERE id='p1'")
	raw = user("POST", "/ai/chat", `{"message":"汇总一下本月重点销售商机与交付风险"}`, 200)
	if strings.Contains(raw, "765432") || strings.Contains(raw, "321987") || !strings.Contains(raw, "内容受限") {
		t.Fatal("sensitive card text")
	}
	exec("UPDATE sal_projects SET risk_type='无风险',name='甲方项目' WHERE id='p1'")
	admin("PUT", "/ai/llm-config", `{"includeLiveBusinessData":false}`, 200)
	if body := user("POST", "/ai/chat", `{"message":"汇总一下本月重点销售商机与交付风险"}`, 200); strings.Contains(body, "甲方项目") {
		t.Fatal(body)
	}
	admin("POST", "/ai/knowledge", `{"id":"restricted","title":"普通通知","content":"方明月收入 654321","visibility":"public"}`, 200)
	admin("POST", "/ai/knowledge", `{"id":"private","title":"私人笔记","content":"仅管理员"}`, 200)
	admin("PUT", "/ai/knowledge/private", `{"title":"私人笔记","content":"私密正文"}`, 200)
	admin("PUT", "/ai/knowledge/badid", `{"agentId":"agent-personal","title":"标题","content":"正文"}`, 404)
	for _, path := range []string{"/ai/knowledge", "/ai/agents"} {
		body := user("GET", path, "", 200)
		if strings.Contains(body, "654321") || strings.Contains(body, "私密正文") {
			t.Fatal(path)
		}
	}
	verify := func(visible bool) {
		t.Helper()
		for _, path := range []string{"/ai/chat", "/ai/rag-search"} {
			raw := user("POST", path, `{"query":"薪酬构成"}`, 200)
			if strings.Contains(raw, "hr-salary") != visible {
				t.Fatal(path, raw)
			}
		}
	}
	verify(true)
	exec("UPDATE ai_agent_profiles SET dept_id='other' WHERE id='agent-hr-admin'")
	verify(false)
	exec("UPDATE ai_agent_profiles SET dept_id='' WHERE id='agent-hr-admin'")
	admin("DELETE", "/ai/knowledge/hr-salary", "", 200)
	verify(false)
	admin("POST", "/ai/agents", `{"id":"agent-private","deptId":"private-team","enabled":false,"name":"内部范围测试"}`, 200)
	admin("PUT", "/ai/agents/agent-private", `{"name":"内部范围更新"}`, 200)
	var n int64
	if err := db.Table("ai_agent_profiles").Where("id='agent-private' AND dept_id='private-team' AND NOT enabled").Count(&n).Error; err != nil || n != 1 {
		t.Fatal("智能体局部更新改变了可见范围")
	}
	if strings.Contains(user("GET", "/ai/agents", "", 200), "内部范围更新") {
		t.Fatal("停用智能体泄露")
	}
	for _, path := range []string{"/ai/chat", "/ai/rag-search"} {
		user("POST", path, `{"message":"chenzy 的收入"}`, 403)
		user("POST", path, `{"query":"其他人的客户"}`, 403)
	}
	admin("GET", "/integrations/erp/outbox", "", 403)
}

func TestKnowledgeOverrideScope(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	deps := &shared.Deps{DB: db, Features: featureFlags{"synergy.portal": true}}
	editor := testAPI(t, deps, &shared.AuthUser{ID: "user:admin", IsAdmin: true, DeptID: "east"})
	other := testAPI(t, deps, &shared.AuthUser{ID: "user:other", IsAdmin: true, DeptID: "west"})
	member := testAPI(t, deps, &shared.AuthUser{ID: "user:wanghy", DeptID: "east"})
	outside := testAPI(t, deps, &shared.AuthUser{ID: "user:west", DeptID: "west"})
	editor("PUT", "/ai/knowledge/hr-salary", `{"title":"内部说明","content":"内部制度替换版本","visibility":"private"}`, 200)
	if raw := member("GET", "/ai/agents", "", 200); strings.Contains(raw, "hr-salary") || strings.Contains(raw, "内部制度替换版本") {
		t.Fatal("private override resurrected default")
	}
	other("DELETE", "/ai/knowledge/hr-salary", "", 404)
	other("PUT", "/ai/knowledge/hr-salary", `{"title":"内部说明","content":"变化","visibility":"public"}`, 403)
	editor("POST", "/ai/knowledge", `{"title":"条目","content":"无效","visibility":"unknown"}`, 400)
	editor("POST", "/ai/knowledge", `{"id":"team","title":"内勤规定","content":"部门甲内容","visibility":"public"}`, 200)
	other("PUT", "/ai/knowledge/team", `{"title":"内勤规定","content":"部门乙内容","visibility":"department"}`, 200)
	for _, route := range []string{"/ai/agents", "/ai/knowledge", "/ai/rag-search", "/ai/chat"} {
		method, body := "GET", ""
		if route == "/ai/rag-search" || route == "/ai/chat" {
			method, body = "POST", `{"query":"内勤规定"}`
		}
		if strings.Contains(member(method, route, body, 200), "部门乙内容") || !strings.Contains(outside(method, route, body, 200), "部门乙内容") {
			t.Fatal("wrong audience", route)
		}
	}
	editor("POST", "/ai/knowledge", `{"id":"tags","title":"通知","content":"非敏感正文","keywords":["方明月收入 654321"],"visibility":"public"}`, 200)
	if strings.Contains(member("GET", "/ai/agents", "", 200), "654321") {
		t.Fatal("restricted keywords")
	}
}

func testLiveCards(t *testing.T, d *shared.Deps) {
	t.Helper()
	flags := featureFlags{"synergy.portal": true, "hr.core": true, "hr.talent": true, "sales.priceApproval": true}
	deps := &shared.Deps{DB: d.DB, Features: flags, Perm: ownScope{}}
	admin := testAPI(t, deps, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
	ordinary := testAPI(t, deps, &shared.AuthUser{ID: "user:qa"})
	const query = `{"message":"组织人效 ROI"}`
	ordinary("POST", "/ai/chat", query, 403)
	if got := admin("POST", "/ai/chat", query, 200); !strings.Contains(got, "live_roi") || !strings.Contains(got, "totalAnnualCostWan") || strings.Contains(got, "empId") {
		t.Fatal("ROI summary")
	}
	flags["hr.talent"] = false
	if got := admin("POST", "/ai/chat", query, 200); strings.Contains(got, "totalAnnualCostWan") {
		t.Fatal("disabled talent returned ROI")
	}
	exec := func(q string) {
		t.Helper()
		if err := d.DB.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("SAVEPOINT cards")
	defer exec("ROLLBACK TO SAVEPOINT cards")
	exec(`INSERT INTO wf_delegations(id,delegator_id,delegator_name,delegatee_id,delegatee_name,delegation_type,start_date,end_date)
          VALUES('qa-only','user:admin','测试','user:qa','测试','all',current_date,current_date)`)
	verify := func(enabled bool) {
		t.Helper()
		raw := ordinary("POST", "/ai/chat", `{"message":"我有哪些待办"}`, 200)
		if !strings.Contains(raw, "todo_tasks_list") || strings.Contains(raw, `"items":[]`) == enabled || strings.Contains(raw, "formData") {
			t.Fatal("delegated inbox scope")
		}
	}
	verify(true)
	exec("UPDATE wf_delegations SET active=false WHERE id='qa-only'")
	verify(false)
	if got := ordinary("POST", "/ai/chat", `{"message":"我有哪些待办","includeLiveBusinessData":false}`, 200); strings.Contains(got, "todo_tasks_list") {
		t.Fatal("disabled live data")
	}
	testConfiguredModelPG(t, deps, admin)
}
