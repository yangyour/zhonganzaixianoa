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
