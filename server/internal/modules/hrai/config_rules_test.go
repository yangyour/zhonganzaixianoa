package hrai

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"testing"
	"time"

	"zhonganoa-server/internal/shared"
)

func TestHRCalendarAndScores(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	if e := db.Exec(`CREATE TABLE sys_business_rule_sets(rule_key text,payload text);
 INSERT INTO sys_business_rule_sets VALUES ('hr','{"certExpiryWarnDays":10,"certExpiryCriticalDays":3,
 "nineBoxCutoffs":{"compHigh":80,"compMid":70,"perfHighGrades":["B"],"perfMidGrades":["C"]},
 "competencyWeights":[60,10,10,10,10]}');
 CREATE TABLE sys_work_calendar_days(work_date text PRIMARY KEY,day_type text);
 INSERT INTO sys_work_calendar_days VALUES('2026-12-01','HOLIDAY'),('2026-12-02','HOLIDAY'),('2026-12-05','WORKDAY');
 INSERT INTO hr_attendance_monthly(id,employee_id,month,days) VALUES('sample','a','2026-12-01',18.5)`).Error; e != nil {
		t.Fatal(e)
	}
	rules, e := loadHR(db)
	if e != nil || rules.composite([]float64{100, 50, 50, 50, 50}) != 80 || gridPosition("B", 80, rules.NineBoxCutoffs) != "high-high" {
		t.Fatal(e, rules)
	}
	now := time.Now()
	if _, warn := expiryWarning(now, now.AddDate(0, 0, 11), rules); warn || rules.CertExpiryCriticalDays != 3 {
		t.Fatal("warn days")
	}
	user := testAPI(t, &shared.Deps{DB: db, Features: featureFlags{"hr.core": true}}, &shared.AuthUser{ID: "a"})
	body := user("GET", "/hr/attendance/sample", "", 200)
	if !strings.Contains(body, `"shouldDays":22`) || !strings.Contains(body, `"days":18.5`) {
		t.Fatal(body)
	}
}

func TestPrivateModelPolicy(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	d := &shared.Deps{DB: db, Features: featureFlags{"synergy.portal": true}}
	admin := testAPI(t, d, &shared.AuthUser{ID: "a", IsAdmin: true})
	const path = "/ai/llm-config"
	admin("PUT", path, `{"endpointUrl":"http://192.168.1.2:8080/chat"}`, 400)
	b := admin("PUT", path, `{"mode":"custom_api","endpointUrl":"http://192.168.1.2:8080/chat","allowPrivateNetwork":true}`, 200)
	if !strings.Contains(b, `"allowPrivateNetwork":true`) {
		t.Fatal(b)
	}
	admin("PUT", path, `{"allowPrivateNetwork":false}`, 200)
	if !strings.Contains(admin("GET", path, "", 200), `"allowPrivateNetwork":false`) {
		t.Fatal("switch remained enabled")
	}
	for _, bad := range []string{"http://127.0.0.1", "http://169.254.169.254", "http://100.100.100.200", "http://[::1]", "http://user@model.lan"} {
		if allowedModelURL(bad, true) {
			t.Fatal(bad)
		}
	}
	for _, ip := range []string{"192.168.1.2", "1.1.1.1", "169.254.169.254", "127.0.0.1"} {
		called := false
		dial := checkedDialer(func(context.Context, string, string) ([]netip.Addr, error) {
			return []netip.Addr{netip.MustParseAddr(ip)}, nil
		}, func(_ context.Context, _, target string) (net.Conn, error) {
			called = true
			if target != "192.168.1.2:8080" {
				t.Fatal(target)
			}
			return nil, errModelAddress
		}, true, false)
		_, _ = dial(context.Background(), "tcp", "model.lan:8080")
		if called != (ip == "192.168.1.2") {
			t.Fatal(ip)
		}
	}
}

func TestLocalAgentAndDept(t *testing.T) {
	d := &shared.Deps{DB: newSQLiteHRAIDB(t), Features: featureFlags{"synergy.portal": true}}
	admin := testAPI(t, d, &shared.AuthUser{ID: "admin", IsAdmin: true, DeptID: "office"})
	user := testAPI(t, d, &shared.AuthUser{ID: "a", DeptID: "d"})
	other := testAPI(t, d, &shared.AuthUser{ID: "b", DeptID: "e"})
	admin("POST", "/ai/agents", `{"id":"agent-policy","name":"专员","deptId":"d","prompt":"仅根据知识库，一句话回答，注明来源"}`, 200)
	admin("PUT", "/ai/agents", `{"id":"agent-policy","deptId":"d"}`, 200)
	admin("POST", "/ai/knowledge", `{"id":"faq","agentId":"agent-policy","title":"出行规范","content":"先登记。再订票。","visibility":"private"}`, 200)
	admin("PUT", "/ai/knowledge", `{"id":"faq","visibility":"department"}`, 200)
	const q = `{"agentId":"agent-policy","message":"出行规范"}`
	other("POST", "/ai/chat", q, 403)
	var envelope struct{ Data struct{ Answer string } }
	raw := user("POST", "/ai/chat", q, 200)
	if json.Unmarshal([]byte(raw), &envelope) != nil || envelope.Data.Answer != "先登记。\n来源：出行规范" || strings.Contains(raw, "一句话回答") {
		t.Fatal(raw)
	}
	user("POST", "/ai/knowledge/reindex", "{}", 403)
}

func TestReindexAdvancesPastFailures(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	if e := db.Exec("ALTER TABLE ai_knowledge_entries ADD COLUMN embedding text").Error; e != nil {
		t.Fatal(e)
	}
	for i := 0; i < knowledgeBackfillLimit+2; i++ {
		if e := db.Exec("INSERT INTO ai_knowledge_entries(id,agent_id,owner_id,title,content) VALUES(?,'agent-personal','a','title','body')", fmt.Sprintf("%02d", i)).Error; e != nil {
			t.Fatal(e)
		}
	}
	calls := 0
	vector := make([]float64, 1024)
	vector[0] = 1
	client := &http.Client{Transport: embeddingTransport(func(*http.Request) (*http.Response, error) {
		calls++
		status := 503
		if calls > knowledgeBackfillLimit {
			status = 200
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(`{"data":[{"embedding":` + asJSON(vector) + `}]}`))}, nil
	})}
	stats, e := (module{&shared.Deps{DB: db}}).reindex(context.Background(), client)
	if e != nil || calls != 18 || stats.Processed != 2 || stats.Failed != 16 || stats.Remaining != 16 {
		t.Fatal(stats, calls, e)
	}
}
