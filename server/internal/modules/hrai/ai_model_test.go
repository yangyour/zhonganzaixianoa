package hrai

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"zhonganoa-server/internal/shared"
)

func TestModelDestination(t *testing.T) {
	const endpoint = "https://api.example.invalid/v1/chat/completions"
	if !validModelURL(endpoint) || modelTransport.Proxy != nil || modelTransport.DialContext == nil || modelTransport.TLSClientConfig != nil {
		t.Fatal("unexpected transport")
	}
	for _, s := range []string{"http://api.example.invalid/", "https://127.0.0.1", "https://[::1]/", "https://localhost", "https://model.local", "https://a.internal", "https://api.example.invalid:8080", "https://user@api.example.invalid", endpoint + "?key=secret", endpoint + "#fragment", endpoint + "/../foo", "https://api.example.invalid/%2e"} {
		if validModelURL(s) {
			t.Fatal("unexpectedly accepted unsafe address")
		}
	}
	good := netip.MustParseAddr("1.1.1.1")
	for _, addr := range []string{"0.0.0.0", "10.0.0.1", "172.17.0.1", "192.168.0.1", "127.0.0.1", "100.100.100.200", "169.254.169.254", "168.63.129.16", "192.0.2.1", "198.18.0.1", "224.0.0.1", "240.0.0.1", "::", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "64:ff9b::7f00:1", "2002:7f00:1::1", "2001:db8::1"} {
		dial := modelDialer(func(context.Context, string, string) ([]netip.Addr, error) {
			return []netip.Addr{good, netip.MustParseAddr(addr)}, nil
		},
			func(context.Context, string, string) (net.Conn, error) {
				t.Fatal("dialed mixed DNS result", addr)
				return nil, nil
			})
		if _, err := dial(context.Background(), "tcp", "api.example.invalid:443"); err == nil {
			t.Fatal("untrusted destination")
		}
	}
	resolved, dialed := 0, 0
	dial := modelDialer(func(_ context.Context, _, host string) ([]netip.Addr, error) {
		resolved++
		if host != "api.example.invalid." {
			t.Fatal("DNS search suffix")
		}
		return []netip.Addr{good}, nil
	}, func(_ context.Context, network, target string) (net.Conn, error) {
		dialed++
		if target != "1.1.1.1:443" || network != "tcp" {
			t.Fatal("did not pin DNS answer")
		}
		return nil, errModelAddress
	})
	_, _ = dial(context.Background(), "tcp", "api.example.invalid:443")
	if resolved != 1 || dialed != 1 {
		t.Fatal("missing validation")
	}
}

func TestCustomModelChat(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	deps := &shared.Deps{DB: db, Features: featureFlags{"synergy.portal": true, "sales.projects": true}, Perm: maskedScope{}}
	admin := testAPI(t, deps, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
	u := &shared.AuthUser{ID: "user:wanghy", DeptID: "dept:sales-1"}
	const endpoint = "https://api.example.invalid/v1/chat/completions"
	const intro = "请先整理行程凭证，再核对附件是否完整。"
	const question = `{"message":"出差报销","history":["隐私记录"],"apiKey":"ignored","endpointUrl":"https://wrong.invalid"}`
	const path = "/ai/llm-config"
	raw := make([]byte, 32)
	if _, e := rand.Read(raw); e != nil {
		t.Fatal(e)
	}
	t.Setenv("AI_KEY_ENCRYPTION_KEY", base64.StdEncoding.EncodeToString(raw))
	key := uuid.NewString()
	save := fmt.Sprintf(`{"mode":"custom_api","modelName":"qa-model","endpointUrl":%q,"apiKey":%q}`, endpoint, key)
	admin("POST", "/ai/knowledge", `{"title":"出差报销","content":"内部测试正文","visibility":"public"}`, 200)
	if err := db.Exec(`INSERT INTO sal_projects(id,name,owner_id,owner_name,customer_name,expected_amount) VALUES('p','测试项目','user:wanghy','测试负责人','测试甲方',987654)`).Error; err != nil {
		t.Fatal(err)
	}
	status := 200
	reply := func(tip string) string { return fmt.Sprintf(`{"choices":[{"message":{"content":%q}}]}`, tip) }
	data := reply(intro)
	const prompt = "按差旅专员的口吻回答"
	admin("PUT", "/ai/agents/agent-personal", `{"name":"差旅助手","systemPrompt":"按差旅专员的口吻回答"}`, 200)
	expected := "出差报销"
	calls := 0
	transport := embeddingTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.String() != endpoint || r.Method != "POST" || r.Header.Get("Authorization") != "Bearer "+key {
			t.Fatal("wrong destination or token")
		}
		var in struct {
			Model    string
			Messages []struct{ Role, Content string }
		}
		body, err := io.ReadAll(r.Body)
		if err != nil || json.Unmarshal(body, &in) != nil || len(in.Messages) != 2 || in.Model != "qa-model" || in.Messages[0].Role != "system" || !strings.Contains(in.Messages[0].Content, prompt) || in.Messages[1].Role != "user" || !strings.Contains(in.Messages[1].Content, expected) {
			t.Fatal("missing agent instructions or question")
		}
		if expected == "出差报销" && !strings.Contains(in.Messages[1].Content, "内部测试正文") {
			t.Fatal("missing authorized knowledge")
		}
		for _, s := range []string{key, "隐私记录", "13800138000", "测试甲方", "测试项目", "987654", "user:", "wrong.invalid", "ignored"} {
			if strings.Contains(string(body), s) {
				t.Fatal("payload leaked private material")
			}
		}
		if deadline, ok := r.Context().Deadline(); !ok || time.Until(deadline) > 30*time.Second {
			t.Fatal("timeout missing")
		}
		if status == 0 {
			return nil, context.DeadlineExceeded
		}
		h := http.Header{"Location": []string{"https://other.invalid/"}}
		return &http.Response{StatusCode: status, Header: h, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	router := gin.New()
	router.POST("/chat", func(c *gin.Context) { c.Set(shared.ContextUserKey, u); (module{deps}).chatWithModel(c, transport) })
	chat := func(payload string, code, delta int) string {
		t.Helper()
		before := calls
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("POST", "/chat", strings.NewReader(payload)))
		if w.Code != code || calls-before != delta || strings.Contains(w.Body.String(), key) {
			t.Fatalf("chat code %d requests %d", w.Code, calls-before)
		}
		return w.Body.String()
	}
	chat(question, 200, 0)
	testAPI(t, deps, u)("PUT", path, save, 403)
	admin("PUT", path, save, 200)
	got := chat(question, 200, 1)
	if !strings.Contains(got, intro) || !strings.Contains(got, "内部测试正文") || !strings.Contains(got, `"mode":"custom_api"`) {
		t.Fatal("missing suggestion or original source")
	}
	expected = "汇总交付风险"
	got = chat(`{"message":"汇总交付风险"}`, 200, 1)
	if !strings.Contains(got, "project_alert_cards") || !strings.Contains(got, "live_aggregate") {
		t.Fatal("lost local project card")
	}
	chat(`{"message":"出差报销 测试甲方"}`, 200, 0)
	expected = "如何整理行程说明"
	chat(`{"message":"如何整理行程说明 13800138000"}`, 200, 1)
	expected = "出差报销"
	chat(`{"message":"他人薪资"}`, 403, 0)
	chat(`{"message":"其他人的客户"}`, 403, 0)
	chat(`{"agentId":"unknown","message":"出差报销"}`, 403, 0)

	for _, tc := range []struct {
		status int
		body   string
	}{
		{0, ""}, {307, reply(intro)}, {503, key}, {200, "{"}, {200, reply("")}, {200, reply(key)},
		{200, reply("请上传您的登录密码。")}, {200, reply(intro) + strings.Repeat(" ", 17000)},
	} {
		status, data = tc.status, tc.body
		got = chat(question, 200, 1)
		if !strings.Contains(got, "内部测试正文") || !strings.Contains(got, `"mode":"keyword"`) || strings.Contains(got, "参考建议") {
			t.Fatal("local fallback failed")
		}
	}
	var count int64
	if e := db.Table("ai_call_ledgers").Where("mode='custom_fallback'").Count(&count).Error; e != nil || count != 8 {
		t.Fatal("fallback ledger")
	}
	if e := db.Table("ai_call_ledgers").Where("mode='custom_api'").Count(&count).Error; e != nil || count != 3 {
		t.Fatal("success ledger")
	}
	admin("PUT", path, `{"mode":"local_rag"}`, 200)
	chat(question, 200, 0)
	admin("PUT", path, `{"mode":"custom_api","endpointUrl":"https://other.invalid/v1/chat/completions","apiKey":"sk-****"}`, 200)
	if strings.Contains(admin("GET", path, "", 200), `"hasApiKey":true`) {
		t.Fatal("old key followed new endpoint")
	}
	chat(question, 200, 0)
	admin("PUT", path, save, 200)
	if err := db.Exec("UPDATE ai_llm_configs SET api_key_enc='bad'").Error; err != nil {
		t.Fatal(err)
	}
	chat(question, 200, 0)
	admin("PUT", path, save, 200)
	t.Setenv("AI_KEY_ENCRYPTION_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	chat(question, 200, 0)
}

func TestModelKeyUnavailable(t *testing.T) {
	t.Setenv("AI_KEY_ENCRYPTION_KEY", "")
	t.Setenv("JWT_SECRET", "weak")
	v, err := sealKey("test")
	if err != nil {
		t.Fatal(err)
	}
	m := module{&shared.Deps{}}
	if m.modelKey(v) != "" {
		t.Fatal("weak storage accepted")
	}
	t.Setenv("JWT_SECRET", uuid.NewString())
	v, err = sealKey("test")
	if err != nil || m.modelKey(v) != "test" {
		t.Fatal("legacy encryption unavailable")
	}
	t.Setenv("AI_KEY_ENCRYPTION_KEY", "broken")
	if m.modelKey(v) != "" {
		t.Fatal("invalid dedicated key fell through to fallback")
	}
}

// 仅在 TestPostgres 的独立 schema 和回滚事务内执行，模型请求全部由内存传输处理。
func testConfiguredModelPG(t *testing.T, d *shared.Deps, admin func(string, string, string, int) string) {
	t.Helper()
	const path = "/ai/llm-config"
	const endpoint = "https://api.example.invalid/v1/chat/completions"
	key := uuid.NewString()
	admin("PUT", path, fmt.Sprintf(`{"mode":"custom_api","endpointUrl":%q,"modelName":"qa-only","apiKey":%q}`, endpoint, key), 200)
	if b := admin("PUT", path, fmt.Sprintf(`{"endpointUrl":%q,"apiKey":"sk-****"}`, endpoint), 200); !strings.Contains(b, `"hasApiKey":true`) {
		t.Fatal("same endpoint key lost")
	}
	calls := 0
	fake := embeddingTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		var req struct{ Messages []struct{ Content string } }
		if r.URL.String() != endpoint || r.Header.Get("Authorization") != "Bearer "+key ||
			json.NewDecoder(r.Body).Decode(&req) != nil || len(req.Messages) != 2 || req.Messages[1].Content != "我的待办" {
			t.Fatal("unexpected model request")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"可按紧急程度安排处理顺序。"}}]}`))}, nil
	})
	r := gin.New()
	r.POST("/chat", func(c *gin.Context) {
		c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
		(module{d}).chatWithModel(c, fake)
	})
	ask := func(body string) string {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("POST", "/chat", strings.NewReader(body)))
		if w.Code != 200 || strings.Contains(w.Body.String(), key) {
			t.Fatal("bad chat response")
		}
		return w.Body.String()
	}
	const todo = `{"message":"我的待办"}`
	b := ask(todo)
	if !strings.Contains(b, "todo_tasks_list") || !strings.Contains(b, "live_todo") || !strings.Contains(b, "custom_api") {
		t.Fatal("missing task card")
	}
	d.Features.(featureFlags)["hr.talent"] = true
	if !strings.Contains(ask(`{"message":"组织人效 ROI"}`), "live_roi") {
		t.Fatal("missing ROI")
	}
	if b := admin("PUT", path, `{"endpointUrl":"https://other.example.invalid/v1/chat/completions"}`, 200); !strings.Contains(b, `"hasApiKey":false`) {
		t.Fatal("old credential retained")
	}
	ask(todo)
	var ok bool
	err := d.DB.Raw(`SELECT count(*) FILTER(WHERE mode='custom_api')=1 AND count(*) FILTER(WHERE mode='custom_fallback')=1
        AND bool_and(strpos(row_to_json(l)::text,?)=0) FROM ai_call_ledgers l`, key).Row().Scan(&ok)
	if err != nil || !ok || calls != 1 {
		t.Fatal("unexpected ledger or call count")
	}
}
