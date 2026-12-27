package hrai

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

type toolTestScope struct{ ownScope }

func (toolTestScope) MaskPhone(*shared.AuthUser, string) string { return "****" }
func (toolTestScope) MaskAmount(*shared.AuthUser, float64) any  { return "***" }
func (toolTestScope) HasAction(_ context.Context, _ *shared.AuthUser, resource, action string) bool {
	return resource != "field"
}

func toolFixture(t *testing.T) (*shared.Deps, *shared.AuthUser) {
	t.Helper()
	db := newSQLiteHRAIDB(t)
	for _, stmt := range []string{
		`ALTER TABLE ai_knowledge_entries ADD COLUMN tenant_id TEXT DEFAULT 'default'; ALTER TABLE ai_agent_profiles ADD COLUMN tenant_id TEXT DEFAULT 'default'`,
		`CREATE TABLE sys_tenants(id text primary key,daily_ai_token_limit integer); INSERT INTO sys_tenants VALUES ('default',0)`,
		`CREATE TABLE ai_tool_audit_logs(id text PRIMARY KEY,tenant_id text,user_id text,tool_name text,channel text,args_redacted_json text,row_count integer,duration_ms integer,is_error bool,created_at datetime,action_adopted bool DEFAULT false)`,
		`CREATE TABLE ai_token_usage_daily(tenant_id text,user_id text,usage_date text,total_tokens integer DEFAULT 0,prompt_tokens integer DEFAULT 0,completion_tokens integer DEFAULT 0,call_count int DEFAULT 0,blocked_count int DEFAULT 0,updated_at datetime,PRIMARY KEY(tenant_id,usage_date,user_id))`,
		`DROP TABLE com_sales_contracts; CREATE TABLE com_sales_contracts(id text,owner_id text,tenant_id text,customer_name text,contract_no text);
 INSERT INTO com_sales_contracts VALUES ('a','user:wanghy','default','可见客户13800138000','A'),('b','user:fangm','default','方明客户','B'),('c','user:wanghy','other','跨企业客户','C')`,
		`CREATE TABLE com_contract_payment_milestones(id text,contract_id text,stage_name text,due_date text,status text,planned_amount numeric,verified_amount numeric,tenant_id text);
 INSERT INTO com_contract_payment_milestones SELECT id,id,'尾款','2024-01-01','overdue',85877,0,tenant_id FROM com_sales_contracts`,
		`CREATE TABLE syn_work_plans(id text)`,
		`CREATE TABLE crm_customer_assets(id text,tenant_id text,owner_id text,customer_name text,product_name text,vendor_brand text,contract_no text,service_start text,service_end text)`,
		`INSERT INTO ai_knowledge_entries(id,agent_id,title,content,owner_id,visibility) VALUES('kb','agent-personal','测试资料','本地答复','user:wanghy','public')`,
	} {
		if err := db.Exec(stmt).Error; err != nil {
			t.Fatal(err)
		}
	}
	flags := featureFlags{"synergy.portal": true, "synergy.dailyReport": true, "commerce.salesContract": true, "basics.asset": true}
	return &shared.Deps{DB: db, Features: flags, Perm: toolTestScope{}}, &shared.AuthUser{ID: "user:wanghy", TenantID: "default", Name: "王海洋"}
}

func TestMCPAndStream(t *testing.T) {
	d, u := toolFixture(t)
	call := testAPI(t, d, u)
	const rpc = `{"jsonrpc":"2.0","id":37,"method":"tools/call","params":{"name":"overdue_receivables","arguments":{}}}`
	s := call("POST", "/ai/mcp", rpc, 200)
	if !strings.Contains(s, "可见客户****") || !strings.Contains(s, "***") || strings.Contains(s, "85877") || strings.Contains(s, "13800138000") || strings.Contains(s, "方明") || strings.Contains(s, "跨企业") || !strings.Contains(s, `"id":37`) {
		t.Fatal(s)
	}
	for _, method := range []string{"initialize", "tools/list", "server/discover"} {
		if s = call("POST", "/ai/mcp", fmt.Sprintf(`{"jsonrpc":"2.0","id":"one","method":%q}`, method), 200); !strings.Contains(s, `"result"`) {
			t.Fatal(s)
		}
	}
	d.Features.(featureFlags)["commerce.salesContract"] = false
	s = call("POST", "/ai/mcp", rpc, 200)
	if !strings.Contains(s, `"isError":true`) || !strings.Contains(s, errToolDenied.Error()) {
		t.Fatal(s)
	}
	if s = call("POST", "/ai/mcp", strings.Replace(rpc, "overdue_receivables", "delete_contract", 1), 200); !strings.Contains(s, `"isError":true`) {
		t.Fatal(s)
	}
	stream := call("POST", "/ai/chat/stream", `{"message":"创建明天跟进临期维保的工作计划"}`, 200)
	for _, ev := range []string{"status", "delta", "widget", "action_confirm", "done"} {
		if !strings.Contains(stream, "event: "+ev+"\ndata: ") {
			t.Fatal(stream)
		}
	}
	// 工作计划接口把 targetMonth 解释为月初，按日确认时只能发送 date。
	if strings.Contains(stream, "targetMonth") || !strings.Contains(stream, "\"date\":") {
		t.Fatal(stream)
	}
	match := regexp.MustCompile(`"auditId":"([^"]+)"`).FindStringSubmatch(stream)
	if len(match) != 2 {
		t.Fatal(stream)
	}
	var n int64
	if err := d.DB.Table("syn_work_plans").Count(&n).Error; err != nil || n != 0 {
		t.Fatal("unexpected write", n, err)
	}
	path := "/ai/tool-audit/" + match[1] + "/adopt"
	u.ID = "user:fangm"
	call("POST", path, "", 404)
	u.ID = "user:wanghy"
	call("POST", path, "", 200)
	call("POST", path, "", 200)
	if s = call("GET", "/ai/usage-summary", "", 200); !strings.Contains(s, `"adoptedCount":1`) {
		t.Fatal(s)
	}
}
func TestModelQuotaFallbackAndAccounting(t *testing.T) {
	d, u := toolFixture(t)
	db := d.DB
	ensureAISchema(db)
	if err := db.Exec(`INSERT INTO ai_llm_configs(id,mode,endpoint_url,model_name,allow_private_network) VALUES('default','custom_api','http://model.internal/v1/chat','test',true)`).Error; err != nil {
		t.Fatal(err)
	}
	count := 0
	tr := embeddingTransport(func(*http.Request) (*http.Response, error) {
		count++
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"usage":{"prompt_tokens":13,"completion_tokens":9,"total_tokens":22},"choices":[{"message":{"content":"已核对资料"}}]}`))}, nil
	})
	m := module{d}
	ask := func() string {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Set(shared.ContextUserKey, u)
		c.Request = httptest.NewRequest("POST", "/ai/chat", strings.NewReader(`{"message":"测试资料"}`))
		m.chatWithModel(c, tr)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	if s := ask(); count != 0 || !strings.Contains(s, "本地答复") {
		t.Fatal(count, s)
	}
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Set(shared.ContextUserKey, u)
	c.Request = httptest.NewRequest("POST", "/ai/chat/stream", strings.NewReader(`{"message":"测试资料"}`))
	m.stream(c)
	if w.Code != 200 || !w.Flushed || w.Header().Get("X-Accel-Buffering") != "no" || !strings.Contains(w.Body.String(), "本地答复") || !strings.Contains(w.Body.String(), `"quotaRemaining":0`) {
		t.Fatal(w.Body.String())
	}
	if err := db.Exec("UPDATE sys_tenants SET daily_ai_token_limit=50000").Error; err != nil {
		t.Fatal(err)
	}
	if s := ask(); count != 1 || !strings.Contains(s, "已核对资料") {
		t.Fatal(count, s)
	}
	var total, blocked int
	if err := db.Raw("SELECT total_tokens,blocked_count FROM ai_token_usage_daily").Row().Scan(&total, &blocked); err != nil || total != 22 || blocked != 2 {
		t.Fatal(total, blocked, err)
	}
}

func TestToolPG(t *testing.T) {
	if os.Getenv("NB1_TEST_POSTGRES") != "1" {
		t.Skip("requires OA development database")
	}
	cfg := config.Load()
	if cfg.PGUser != "zhonganoa_app" || cfg.PGDatabase != "zhonganoa" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	defer tx.Rollback()
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	schema := fmt.Sprintf("nb1_tools_%d", time.Now().UnixNano())
	check(tx.Exec("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema).Error)
	for _, table := range strings.Fields("sys_users sys_upstream_vendors wf_tasks wf_instances wf_delegations com_sales_contracts com_contract_payment_milestones com_sales_contract_items crm_customers sal_projects sal_project_weekly_snapshots crm_customer_assets hr_employee_archives hr_employee_certificates syn_daily_reports ai_knowledge_chunks srv_tickets_400") {
		check(tx.Exec("CREATE TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)").Error)
	}
	for _, name := range []string{"061_multi_tenant_foundation_and_quotas", "062_ai_token_metering_and_tool_audit"} {
		raw, e := os.ReadFile("../../../migrations/" + name + ".sql")
		check(e)
		check(tx.Exec(string(raw)).Error)
	}
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	u := &shared.AuthUser{ID: "user:wanghy", TenantID: "default"}
	c.Set(shared.ContextUserKey, u)
	c.Request = httptest.NewRequest("POST", "/", nil)
	flags := featureFlags{"basics.customer": true, "consign.ticket400": true}
	m := module{&shared.Deps{DB: tx, Features: flags, Perm: toolTestScope{}}}
	for _, s := range aiTools {
		flags[s.feature] = true
		if _, e := m.runTool(c, "mcp", s.name, toolArgs{Query: "网关", Model: "M100"}, false); e != nil {
			t.Fatalf("%s: %v", s.name, e)
		}
	}
	_, err = m.runTool(c, "mcp", "case_search", toolArgs{Query: "排障"}, false)
	check(err)
	ok, e := reserveTokens(tx, u, quotaDay(), 100)
	check(e)
	if !ok {
		t.Fatal("unexpected denial")
	}
	check(settleTokens(tx, u, quotaDay(), 100, modelUsage{10, 25, 35}))
	used, _, e := tenantTokens(tx, "default", quotaDay(), false)
	check(e)
	if used != 35 {
		t.Fatal(used)
	}
}

func TestMCPMetadataAndOrigin(t *testing.T) {
	d, u := toolFixture(t)
	for _, tc := range []struct {
		method, origin string
		code           int
	}{
		{"tools/list", "", 200}, {"tools/call", "", 400}, {"tools/list", "https://elsewhere.invalid", 403},
	} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Set(shared.ContextUserKey, u)
		c.Request = httptest.NewRequest("POST", "/ai/mcp", strings.NewReader(`{"id":9007199254740993,"jsonrpc":"2.0","method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}`))
		c.Request.Header.Set("MCP-Protocol-Version", mcpVersion)
		c.Request.Header.Set("Mcp-Method", tc.method)
		c.Request.Header.Set("Origin", tc.origin)
		(module{d}).mcp(c)
		if c.Writer.Status() != tc.code || tc.code == 200 && (!strings.Contains(w.Body.String(), "9007199254740993") || !strings.Contains(w.Body.String(), `"resultType":"complete"`)) {
			t.Fatal(tc, c.Writer.Status(), w.Body.String())
		}
	}
}
