package hrai

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/shared"
)

type featureFlags map[string]bool

func (f featureFlags) IsEnabled(_ context.Context, key string) bool { return f[key] }
func (f featureFlags) RequireFeature(string) gin.HandlerFunc        { return nil }

type ownScope struct{ shared.PermissionEnforcer }

func (ownScope) ApplyDataScope(q *gorm.DB, u *shared.AuthUser, cols shared.ScopeColumns) *gorm.DB {
	return q.Where(cols.OwnerCol+"=?", u.ID)
}
func (ownScope) HasAction(context.Context, *shared.AuthUser, string, string) bool { return true }

func testAPI(t *testing.T, d *shared.Deps, u *shared.AuthUser) func(string, string, string, int) string {
	t.Helper()
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(r.Group(""), d)
	return func(method, path, body string, want int) string {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if secret := os.Getenv("FINANCE_WEBHOOK_SECRET"); secret != "" {
			req.Header.Set("X-Signature", hex.EncodeToString(signature(secret, []byte(body))))
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s: got %d, want %d", method, path, w.Code, want)
		}
		return w.Body.String()
	}
}
func TestPrivacy(t *testing.T) {
	flags := featureFlags{"hr.core": true, "hr.talent": true, "synergy.portal": true}
	u := &shared.AuthUser{ID: "user:wanghy", Role: "销售", RoleIDs: []string{"role:sales"}, DataScope: shared.ScopeAll, IsDeptLead: true}
	call := testAPI(t, &shared.Deps{Features: flags}, u)
	for _, path := range []string{"/hr/payroll?employeeId=other", "/hr/payroll?userId=other", "/hr/payroll?empId=other", "/hr/payroll?scope=all", "/hr/payroll?employeeId=user:wanghy&employeeId=other", "/hr/salary-adjust", "/hr/roi", "/hr/ai/org-roi", "/hr/employees/other/360"} {
		call("GET", path, "", 403)
	}
	call("POST", "/hr/payroll", "{}", 403)
	call("POST", "/hr/salary-adjust", "{}", 403)
	for _, role := range []string{"HR", "HRD", "Admin"} {
		if !isHR(&shared.AuthUser{Role: role}) {
			t.Fatal(role)
		}
	}
	for _, role := range []string{"finance", "HRBP", "director", "sales"} {
		if isHR(&shared.AuthUser{Role: role}) {
			t.Fatal(role)
		}
	}
	flags["hr.core"] = false
	call("GET", "/hr/employees", "", 403)
}

func TestForbiddenQuestionsNeverRetrieve(t *testing.T) {
	var count atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { count.Add(1) }))
	defer server.Close()
	t.Setenv("EMBEDDING_API_URL", server.URL)
	call := testAPI(t, &shared.Deps{Features: featureFlags{"synergy.portal": true}}, &shared.AuthUser{ID: "sales"})
	for _, path := range []string{"/ai/chat", "/ai/rag-search"} {
		for _, q := range []string{"公司谁工资最高", "方明的薪资", "全司薪酬排行", "查看他人私海客户", "查看方明的私 海 客 户", "同事的客户", "方明这个月签了哪些单", "采购底价", "salary ranking"} {
			body := call("POST", path, fmt.Sprintf(`{"message":%q}`, q), 403)
			if !strings.Contains(body, `"data":null`) {
				t.Fatal("unexpected data")
			}
		}
	}
	if count.Load() != 0 {
		t.Fatal("blocked questions reached embedding")
	}
}

func TestMaskAndEmbedding(t *testing.T) {
	fake := "sk-" + uuid.NewString()
	if redact(fake) != maskedKey || strings.Contains(redact("apiKey: "+fake), fake) {
		t.Fatal("key leaked")
	}
	key := make([]byte, 32)
	rand.Read(key)
	t.Setenv("AI_KEY_ENCRYPTION_KEY", base64.StdEncoding.EncodeToString(key))
	enc, e := sealKey(fake)
	if e != nil || strings.Contains(enc, fake) {
		t.Fatal("key storage")
	}
	t.Setenv("EMBEDDING_API_KEY", fake)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Input, Model string }
		if json.NewDecoder(r.Body).Decode(&in) != nil || in.Model != "qwen3-embedding:0.6b" || in.Input != maskedKey || r.Header.Get("Authorization") != "Bearer "+fake {
			t.Error("embedding request")
		}
		x := make([]float64, 1024)
		x[0] = 1
		json.NewEncoder(w).Encode(gin.H{"data": []gin.H{{"embedding": x}}})
	}))
	t.Setenv("EMBEDDING_API_URL", server.URL)
	m := module{&shared.Deps{}}
	if m.embedding(context.Background(), fake) == "" {
		t.Error("expected vector")
	}
	server.Close()
	blocked := &http.Client{Transport: embeddingTransport(func(*http.Request) (*http.Response, error) {
		t.Fatal("non-local embedding attempted")
		return nil, nil
	})}
	if m.requestEmbedding(context.Background(), "test", "http://example.invalid/embeddings", localEmbeddingModel, blocked) != "" {
		t.Fatal("non-local embedding accepted")
	}
	if m.embedding(context.Background(), "x") != "" {
		t.Fatal("expected fallback")
	}
}

func TestCertificateWarning(t *testing.T) {
	today := time.Date(2026, 12, 26, 23, 59, 0, 0, time.FixedZone("CST", 28800))
	for _, days := range []int{-1, 0, 119, 120, 121} {
		expiry := today.AddDate(0, 0, days)
		diff, warning := expiryWarning(today, time.Date(expiry.Year(), expiry.Month(), expiry.Day(), 0, 0, 0, 0, time.UTC))
		if diff != days || warning != (days >= 0 && days <= 120) {
			t.Fatal(days)
		}
	}
}
func TestNineBox(t *testing.T) {
	for grade, x := range map[string]string{"S": "high", "A": "high", "B+": "mid", "B": "low", "C": "low"} {
		for score, y := range map[float64]string{77.99: "low", 78: "mid", 88.99: "mid", 89: "high"} {
			if gridPosition(grade, score) != x+"-"+y {
				t.Fatal(grade, score)
			}
		}
	}
}
func TestDisabledERP(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { calls.Add(1) }))
	defer server.Close()
	t.Setenv("ERP_API_URL", server.URL)
	t.Setenv("ERP_SIGNING_SECRET", uuid.NewString())
	d := &shared.Deps{Features: featureFlags{}}
	call := testAPI(t, d, &shared.AuthUser{ID: "admin", IsAdmin: true})
	call("POST", "/integrations/erp/retry/example", "", 403)
	if (module{d}).deliver(context.Background(), "example") != nil || calls.Load() != 0 {
		t.Fatal("disabled ERP")
	}
	t.Setenv("FINANCE_WEBHOOK_SECRET", "")
	call("POST", "/integrations/finance/webhook", "{}", 401)
}

// All DDL and business fixtures are rolled back. Public is visible only after
// creating local copies of the dependencies, for the host's vector type.
func TestPostgres(t *testing.T) {
	if os.Getenv("HRAI_TEST_PG") != "1" {
		t.Skip("set HRAI_TEST_PG=1 for isolated PostgreSQL and Redis checks")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.RedisKeyPrefix != "zhonganoa:" || cfg.RedisDB != 6 {
		t.Fatal("unexpected test target")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("database unavailable")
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
	exec := func(query string, args ...any) { t.Helper(); check(tx.Exec(query, args...).Error) }
	assert := func(query string, args ...any) {
		t.Helper()
		var ok bool
		check(tx.Raw("SELECT "+query, args...).Row().Scan(&ok))
		if !ok {
			t.Fatal(query)
		}
	}
	schema := "be15_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	exec("CREATE SCHEMA " + schema)
	exec("SET LOCAL search_path TO " + schema)
	migrate := func(name string) {
		t.Helper()
		raw, e := os.ReadFile("../../../migrations/" + name + ".sql")
		check(e)
		exec(string(raw))
	}
	for _, name := range []string{"001_auth_sessions", "003_org_dict_audit", "004_workflow_engine", "005_synergy_portal_reports", "006_crm_customers_360", "007_assets_channels_master", "008_sales_leads_projects", "010_commerce_contracts_finance", "011_consign_pmp_delivery"} {
		migrate(name)
	}
	migrate("015_hr_ai_erp")
	assert("NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='ai_knowledge_entries' AND column_name='embedding')")
	// 在 public 可见前建立独立模型配置表，随后所有配置操作只针对回滚事务。
	ensureAISchema(tx)
	assert("to_regclass(current_schema() || '.ai_llm_configs') IS NOT NULL")
	exec("SET LOCAL search_path TO " + schema + ",public")
	migrate("015_hr_ai_erp")
	migrate("015_hr_ai_erp")
	migrate("023_hr_lifecycle_talent")
	migrate("023_hr_lifecycle_talent")
	migrate("056_calendar_kpi_hr_ai_config")
	migrate("025_commerce_fulfillment")
	migrate("037_hrai_purchase_finance")
	migrate("037_hrai_purchase_finance")
	migrate("048_hr_candidate_resume")
	migrate("048_hr_candidate_resume")
	migrate("051_hr_original_files")
	migrate("051_hr_original_files")
	assert("(SELECT count(*)=6 FROM ai_agent_profiles) AND (SELECT count(*)=4 FROM hr_role_portrait_molds)")
	flags := featureFlags{"hr.core": true, "hr.talent": true, "synergy.portal": true, "basics.customer": true, "sales.projects": true, "consign.pmpDelivery": true, erpFeature: true}
	d := &shared.Deps{DB: tx, Cfg: cfg, Features: flags, Perm: ownScope{}}
	t.Setenv("ERP_API_URL", "")
	admin := &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	call := testAPI(t, d, admin)
	exec("INSERT INTO hr_candidates(id,name,dept_id,track,status) VALUES('offer','新人','dept:sales-1','销售序列','offer')")
	offerBody := fmt.Sprintf(`{"username":"newhire","password":%q,"baseSalary":9000}`, uuid.NewString())
	exec("ALTER TABLE hr_payroll_slips ADD CONSTRAINT reject_test_salary CHECK(base_salary<>9000)")
	call("POST", "/hr/candidates/offer/onboard", offerBody, 400)
	assert("NOT EXISTS(SELECT 1 FROM sys_users WHERE username='newhire') AND NOT EXISTS(SELECT 1 FROM hr_attendance_monthly) AND NOT EXISTS(SELECT 1 FROM hr_employee_archives)")
	exec("ALTER TABLE hr_payroll_slips DROP CONSTRAINT reject_test_salary")
	call("POST", "/hr/candidates/offer/onboard", offerBody, 200)
	call("POST", "/hr/candidates/offer/onboard", offerBody, 409)
	exec("INSERT INTO hr_candidates(id,name,dept_id,track,status) VALUES('nested','新员工','dept:sales-1','销售序列','offer')")
	b := call("POST", "/hr/candidates/nested/onboard", `{"employee":{"username":"nested","baseMonthlySalary":8500}}`, 200)
	if !strings.Contains(b, `"passwordResetRequired":true`) {
		t.Fatal("missing onboarding password reset")
	}
	var id string
	check(tx.Raw("SELECT employee_id FROM hr_candidates WHERE id='offer'").Row().Scan(&id))
	assert("EXISTS(SELECT 1 FROM sys_users u JOIN hr_employee_archives a ON a.id=u.id JOIN hr_attendance_monthly m ON m.employee_id=u.id JOIN hr_payroll_slips p ON p.employee_id=u.id WHERE u.id=? AND p.base_salary=9000)", id)
	call("POST", "/hr/salary-adjust", fmt.Sprintf(`{"employeeId":%q,"newSalary":9100,"confirmed":true,"reason":"试用期满"}`, id), 200)
	call("GET", "/hr/employees/"+id+"/360", "", 200)
	call("POST", "/hr/performance", fmt.Sprintf(`{"employeeId":%q,"grade":"A","score":90}`, id), 200)
	call("POST", "/hr/competency", fmt.Sprintf(`{"employeeId":%q,"dimensions":[90,90,90,90,90],"compositeScore":90}`, id), 200)
	if !strings.Contains(call("GET", "/hr/talent-grid", "", 200), "high-high") {
		t.Fatal("grid")
	}
	for _, path := range []string{"iron-triangle-recommend", "delivery-dispatch-recommend", "offboard-successor-recommend", "org-roi", "vendor-cert-radar"} {
		if !strings.Contains(call("GET", "/hr/ai/"+path, "", 200), `"requiresHumanConfirmation":true`) {
			t.Fatal(path)
		}
	}
	user := testAPI(t, d, &shared.AuthUser{ID: id})
	exec("INSERT INTO hr_employee_archives(id,name,dept_id,track) VALUES('user:fangm','方明','dept:sales-1','销售序列')")
	exec("INSERT INTO hr_payroll_slips(id,employee_id,base_salary,net_pay,published) VALUES('other','user:fangm',99999,99999,true)")
	if strings.Contains(user("GET", "/hr/payroll", "", 200), "9100") {
		t.Fatal("unpublished")
	}
	exec("UPDATE hr_payroll_slips SET net_pay=8800,published=true WHERE employee_id=?", id)
	if b := user("GET", "/hr/payroll", "", 200); !strings.Contains(b, "8800") || strings.Contains(b, "99999") {
		t.Fatal("payroll isolation")
	}
	user("GET", "/hr/payroll/other", "", 403)
	var leave struct{ Data struct{ ID string } }
	check(json.Unmarshal([]byte(user("POST", "/hr/leaves", `{"startDate":"2026-10-10","endDate":"2026-10-11","reason":"调休","status":"approved"}`, 200)), &leave))
	assert("EXISTS(SELECT 1 FROM hr_leave_requests WHERE id=? AND status='pending' AND employee_id=?)", leave.Data.ID, id)
	user("PUT", "/hr/leaves/"+leave.Data.ID, `{"reason":"事假"}`, 200)
	user("DELETE", "/hr/leaves/"+leave.Data.ID, "", 200)
	sid := uuid.NewString()
	exec("INSERT INTO sys_auth_sessions(id,user_id,username,display_name,role_name,auth_method,ip,device,expires_at) VALUES(?,?,'newhire','','','','','',now()+interval '1 hour')", sid, id)
	exec("UPDATE crm_customers SET owner_id=? WHERE id='crm:002082'", id)
	exec("UPDATE sal_projects SET owner_id=?,stage='1-1',stage_active=true WHERE id='sal-p-1'", id)
	exec("UPDATE sal_projects SET owner_id=?,stage='4-1' WHERE id='sal-p-2'", id)
	testBusinessRecommendations(t, d, id)
	path := "/hr/employees/" + id + "/offboard-handover"
	handover := `{"successorId":"user:fangm"}`
	exec("UPDATE sys_users SET name='方明' WHERE username='nested'")
	call("POST", path, `{"successorName":"方明"}`, 400)
	exec("UPDATE sys_users SET name='新员工' WHERE username='nested'")
	call("POST", "/hr/employees/"+id+"/lifecycle", `{"action":"离职归档","detail":"测试"}`, 409)
	call("POST", path, handover, 500)
	assert("EXISTS(SELECT 1 FROM sys_auth_sessions WHERE id=? AND NOT revoked) AND EXISTS(SELECT 1 FROM hr_employee_archives WHERE id=? AND status='active')", sid, id)
	assert("(SELECT owner_id=? FROM crm_customers WHERE id='crm:002082') AND (SELECT owner_id=? FROM sal_projects WHERE id='sal-p-1')", id, id)
	assert("EXISTS(SELECT 1 FROM sys_users WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM sys_audit_logs)", id)
	d.Redis, err = infra.ConnectRedis(cfg)
	check(err)
	defer d.Redis.Close()
	key := d.RedisKey("session:" + sid)
	check(d.Redis.Set(context.Background(), key, id, time.Minute).Err())
	defer d.Redis.Del(context.Background(), key)
	call("POST", path, `{"successorName":"方明"}`, 200)
	count, err := d.Redis.Exists(context.Background(), key).Result()
	check(err)
	if count != 0 {
		t.Fatal("session not cleared")
	}
	assert("EXISTS(SELECT 1 FROM sys_auth_sessions WHERE id=? AND revoked) AND EXISTS(SELECT 1 FROM sys_audit_logs WHERE target_id=? AND curr_hash<>'')", sid, id)
	assert("(SELECT owner_id='user:fangm' FROM crm_customers WHERE id='crm:002082') AND (SELECT owner_id='user:fangm' FROM sal_projects WHERE id='sal-p-1') AND (SELECT owner_id=? FROM sal_projects WHERE id='sal-p-2')", id)
	call("POST", path, handover, 404)
	assert("(SELECT count(*)=1 FROM sys_audit_logs WHERE target_id=?)", id)
	assert("(SELECT count(*)=1 FROM crm_customer_transfer_logs WHERE customer_id='crm:002082' AND from_owner_id=? AND to_owner_id='user:fangm')", id)
	if os.Getenv("HRAI_TEST_MINIO") == "1" {
		t.Run("Originals", func(t *testing.T) { testOriginals(t, d) })
	}
	testGrowthEvidence(t, d)
	testPersonnel(t, d, call)
	testRetrieval(t, d, call)
	testLiveCards(t, d)
	testOrderApproval(t, d)
	testSignedCallbacks(t, d)
	testFinance(t, d, call)
}

func testRetrieval(t *testing.T, d *shared.Deps, call func(string, string, string, int) string) {
	t.Helper()
	user := testAPI(t, d, &shared.AuthUser{ID: "user:wanghy"})
	user("POST", "/ai/chat", `{"message":"全司工资排行"}`, 403)
	call("POST", "/ai/llm-config", `{"includeCompanyArticles":false,"includeLiveBusinessData":false}`, 200)
	call("POST", "/ai/llm-config", `{}`, 409)
	if resp := call("PUT", "/ai/llm-config", `{"modelName":"local-test"}`, 200); !strings.Contains(resp, `"includeCompanyArticles":false`) {
		t.Fatal("config flags lost")
	}
	call("DELETE", "/ai/llm-config", "", 200)
	if resp := call("GET", "/ai/llm-config", "", 200); strings.Contains(resp, "local-test") {
		t.Fatal("reset failed")
	}
	var n int64
	if d.DB.Table("ai_call_ledgers").Where("mode='blocked' AND hit_count=0").Count(&n).Error != nil || n != 1 {
		t.Fatal("blocked ledger")
	}
	if os.Getenv("HRAI_TEST_EMBED") == "1" {
		if !(d.DB.Migrator().HasColumn("ai_knowledge_entries", "embedding")) {
			t.Fatal("vector column missing")
		}
		call("POST", "/ai/knowledge", `{"title":"出差","content":"交通报销需要行程单","visibility":"public"}`, 200)
		if b := user("POST", "/ai/chat", `{"question":"出差 交通报销需要行程单"}`, 200); !strings.Contains(b, `"mode":"vector"`) {
			t.Fatal("host vector lookup failed")
		}
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(503) }))
	defer server.Close()
	t.Setenv("EMBEDDING_API_URL", server.URL)
	call("POST", "/ai/knowledge", `{"title":"考勤","content":"仅本人可查"}`, 200)
	call("POST", "/ai/knowledge", `{"title":"考勤","content":"月末核对","visibility":"public"}`, 200)
	for _, path := range []string{"/ai/chat", "/ai/rag-search"} {
		b := user("POST", path, `{"query":"考勤"}`, 200)
		if strings.Contains(b, "仅本人可查") || !strings.Contains(b, "月末核对") || !strings.Contains(b, `"mode":"keyword"`) {
			t.Fatal("knowledge scope")
		}
	}
	call("POST", "/ai/knowledge", `{"id":"temporary-qa","title":"测试知识","content":"仅供测试","visibility":"private"}`, 200)
	call("DELETE", "/ai/knowledge/temporary-qa", "", 200)
	call("DELETE", "/ai/knowledge/temporary-qa", "", 404)
	k := make([]byte, 32)
	rand.Read(k)
	t.Setenv("AI_KEY_ENCRYPTION_KEY", base64.StdEncoding.EncodeToString(k))
	fake := "sk-" + uuid.NewString()
	call("POST", "/ai/agents", fmt.Sprintf(`{"name":"助手","apiKey":%q}`, fake), 200)
	if body := call("GET", "/ai/agents", "", 200); strings.Contains(body, fake) || !strings.Contains(body, maskedKey) {
		t.Fatal("agent secret")
	}
}
func testFinance(t *testing.T, d *shared.Deps, call func(string, string, string, int) string) {
	t.Helper()
	t.Setenv("FINANCE_WEBHOOK_SECRET", uuid.NewString())
	for _, v := range []int{50, 50, 20} {
		call("POST", "/integrations/finance/webhook", fmt.Sprintf(`{"contractId":"sc10-2","receivedAmount":%d}`, v), 200)
	}
	var ok bool
	if d.DB.Raw("SELECT finance_synced AND received_amount=50 FROM com_sales_contracts WHERE id='sc10-2'").Row().Scan(&ok) != nil || !ok {
		t.Fatal("receipt replay")
	}
	if err := d.DB.Exec("UPDATE com_sales_contracts SET status='已审批' WHERE id='sc10-1'").Error; err != nil {
		t.Fatal(err)
	}
	var id string
	if err := d.DB.Raw("SELECT id FROM int_erp_sync_outbox WHERE biz_id='sc10-1'").Row().Scan(&id); err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Idempotency-Key") != id || r.Header.Get("X-Signature") == "" {
			t.Error("outbound headers")
		}
		if calls.Add(1) == 1 {
			w.WriteHeader(503)
		}
	}))
	defer server.Close()
	t.Setenv("ERP_API_URL", server.URL)
	t.Setenv("ERP_SIGNING_SECRET", uuid.NewString())
	path := "/integrations/erp/retry/" + id
	if !strings.Contains(call("POST", path, "", 200), "failed") {
		t.Fatal("expected backoff")
	}
	if !strings.Contains(call("POST", path, "", 200), "sent") {
		t.Fatal("retry")
	}
	call("POST", path, "", 404)
	if calls.Load() != 2 {
		t.Fatal("duplicate delivery")
	}
	call("POST", "/integrations/finance/webhook", `{"contractId":"sc10-2"}`, 400)
	if body := call("GET", "/integrations/erp/outbox?status=sent", "", 200); !strings.Contains(body, id) || strings.Contains(body, "payloadJson") {
		t.Fatal("outbox status filter or payload leak")
	}
	if e := d.DB.Exec("UPDATE com_sales_contracts SET status='已审批',erp_synced=false WHERE id='sc10-2'; UPDATE com_sales_contracts SET status='待审批' WHERE id='sc10-2'").Error; e != nil {
		t.Fatal(e)
	}
	var withdrawn string
	if e := d.DB.Raw("SELECT id FROM int_erp_sync_outbox WHERE biz_id='sc10-2'").Row().Scan(&withdrawn); e != nil {
		t.Fatal(e)
	}
	if b := call("POST", "/integrations/erp/retry/"+withdrawn, "", 200); !strings.Contains(b, "failed") || calls.Load() != 2 {
		t.Fatal("withdrawn order pushed")
	}
	call("GET", "/integrations/erp/outbox", "", 200)
	if os.Getenv("HRAI_TEST_MQ") == "1" {
		if d.Cfg.RabbitMQVHost != "/zhonganoa" {
			t.Fatal("unexpected vhost")
		}
		conn, err := infra.ConnectRabbitMQ(d.Cfg)
		if err != nil {
			t.Fatal("broker unavailable")
		}
		defer conn.Close()
		ch, err := conn.Channel()
		if err != nil {
			t.Fatal(err)
		}
		defer ch.Close()
		queue := erpQueue + ".test." + uuid.NewString()
		defer ch.QueueDelete(queue, false, false, false)
		d.RabbitMQ = conn
		if err := d.DB.Exec("UPDATE com_purchase_orders SET status='待入库' WHERE id='po10-3'").Error; err != nil {
			t.Fatal(err)
		}
		if err := d.DB.Raw("SELECT id FROM int_erp_sync_outbox WHERE biz_type='purchase'").Row().Scan(&id); err != nil {
			t.Fatal(err)
		}
		(module{d}).dispatch(context.Background(), queue)
		if calls.Load() != 3 {
			t.Fatal("broker delivery")
		}
		if err := d.DB.Raw("SELECT status='sent' AND (SELECT erp_synced FROM com_purchase_orders WHERE id='po10-3') FROM int_erp_sync_outbox WHERE id=?", id).Row().Scan(&ok); err != nil || !ok {
			t.Fatal("purchase not delivered")
		}
	}
}

func newSQLiteHRAIDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := fmt.Sprintf("file:hrai_%s?mode=memory&cache=shared", strings.ReplaceAll(uuid.NewString(), "-", ""))
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: logger.Discard})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	ddl := []string{
		`CREATE TABLE sys_users (id text PRIMARY KEY, username text, name text, dept_id text, dept_name text, role_ids text, status text DEFAULT 'active')`,
		`CREATE TABLE hr_employee_archives (id text PRIMARY KEY, name text NOT NULL, dept_id text NOT NULL, track text NOT NULL, title text NOT NULL DEFAULT '', hire_date text NOT NULL DEFAULT '2025-01-01', offboard_date text, status text NOT NULL DEFAULT 'active', successor_id text)`,
		`CREATE TABLE hr_employee_certificates (id text PRIMARY KEY, employee_id text NOT NULL, vendor_brand text NOT NULL, name text NOT NULL, expire_date datetime, issue_date datetime, category text NOT NULL DEFAULT '原厂认证', file_key text NOT NULL DEFAULT '')`,
		`CREATE TABLE hr_annual_growth_records (id text PRIMARY KEY, employee_id text NOT NULL, year int NOT NULL, grade text NOT NULL, score real NOT NULL, summary text NOT NULL DEFAULT '')`,
		`CREATE TABLE hr_lifecycle_milestones (id text PRIMARY KEY, employee_id text NOT NULL, event text NOT NULL, occurred_at datetime DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE hr_candidates (id text PRIMARY KEY, name text NOT NULL, dept_id text NOT NULL, track text NOT NULL, title text NOT NULL DEFAULT '', resume_key text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'applied', employee_id text)`,
		`CREATE TABLE hr_attendance_monthly (id text PRIMARY KEY, employee_id text NOT NULL, month text NOT NULL DEFAULT '2026-12-01', days real NOT NULL DEFAULT 22)`,
		`CREATE TABLE hr_leave_requests (id text PRIMARY KEY, employee_id text NOT NULL, start_date text NOT NULL, end_date text NOT NULL, reason text NOT NULL, status text NOT NULL DEFAULT 'pending')`,
		`CREATE TABLE hr_payroll_slips (id text PRIMARY KEY, employee_id text NOT NULL, month text NOT NULL DEFAULT '2026-12-01', base_salary real NOT NULL, net_pay real, published boolean NOT NULL DEFAULT 0)`,
		`CREATE TABLE hr_salary_honor_logs (id text PRIMARY KEY, employee_id text NOT NULL, previous_salary real NOT NULL, new_salary real NOT NULL, reason text NOT NULL, confirmed_by text NOT NULL, created_at datetime DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE hr_competency_assessments (id text PRIMARY KEY, employee_id text NOT NULL, year int NOT NULL, dimensions text NOT NULL, composite_score real NOT NULL)`,
		`CREATE TABLE hr_contribution_records (id text PRIMARY KEY, employee_id text NOT NULL, description text NOT NULL, points int NOT NULL DEFAULT 0, created_at datetime DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE hr_idp_plans (id text PRIMARY KEY, employee_id text NOT NULL, mentor_id text NOT NULL, day30 text NOT NULL, day60 text NOT NULL, day90 text NOT NULL)`,
		`CREATE TABLE hr_role_portrait_molds (id text PRIMARY KEY, track text NOT NULL, traits text NOT NULL, benchmark_scores text NOT NULL)`,
		`CREATE TABLE com_sales_contracts (id text PRIMARY KEY, owner_id text NOT NULL, received_amount real NOT NULL DEFAULT 0, created_at datetime DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE crm_customers (id text PRIMARY KEY, name text NOT NULL, owner_id text NOT NULL, pre_sales_owner_id text NOT NULL DEFAULT '', delivery_owner_id text NOT NULL DEFAULT '', dept_id text NOT NULL DEFAULT '', collaborators text NOT NULL DEFAULT '[]')`,
		`CREATE TABLE sal_projects (id text PRIMARY KEY, project_no text, name text NOT NULL, customer_name text NOT NULL, owner_id text NOT NULL, owner_name text NOT NULL, dept_id text NOT NULL DEFAULT '', pre_sales_owner_id text NOT NULL DEFAULT '', delivery_owner_id text NOT NULL DEFAULT '', collaborators text NOT NULL DEFAULT '[]', win_status text NOT NULL DEFAULT '必签', stage text NOT NULL DEFAULT '3-2', expected_amount real NOT NULL DEFAULT 0, risk_type text NOT NULL DEFAULT '无风险', next_plan text NOT NULL DEFAULT '', is_key_project boolean NOT NULL DEFAULT 0, stage_active boolean NOT NULL DEFAULT 1, stage_entered_at datetime DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE del_pmp_orders (id text PRIMARY KEY, order_no text NOT NULL, customer_name text NOT NULL, contract_amount real NOT NULL DEFAULT 0, grade_level text NOT NULL DEFAULT 'S', pmp_stage text NOT NULL DEFAULT '执行', tech_lead_id text NOT NULL DEFAULT '', tech_lead_name text NOT NULL DEFAULT '', owner_id text NOT NULL DEFAULT '', dept_id text NOT NULL DEFAULT '', collaborators text NOT NULL DEFAULT '[]', kcp_gates_json text NOT NULL DEFAULT '{"kcp1":true,"kcp2":false,"kcp3":false,"kcp4":false}')`,
		`CREATE TABLE del_pmp_risk_logs (id text PRIMARY KEY, order_id text NOT NULL, risk_level text NOT NULL, description text NOT NULL, mitigation_plan text NOT NULL DEFAULT '', resolved boolean NOT NULL DEFAULT 0, reported_by text NOT NULL DEFAULT '', created_at datetime DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE ai_agent_profiles (id text PRIMARY KEY, name text NOT NULL, prompt text NOT NULL DEFAULT '', api_key_enc text NOT NULL DEFAULT '', enabled boolean NOT NULL DEFAULT 1, dept_id text NOT NULL DEFAULT '')`,
		`CREATE TABLE ai_knowledge_entries (id text PRIMARY KEY, agent_id text NOT NULL, title text NOT NULL, content text NOT NULL, owner_id text NOT NULL, visibility text NOT NULL DEFAULT 'private', dept_id text NOT NULL DEFAULT '', created_at datetime DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE ai_call_ledgers (id integer PRIMARY KEY AUTOINCREMENT, user_id text NOT NULL, agent_id text NOT NULL, mode text NOT NULL, hit_count int NOT NULL, created_at datetime DEFAULT CURRENT_TIMESTAMP)`,
	}
	for _, stmt := range ddl {
		if err := db.Exec(stmt).Error; err != nil {
			t.Fatalf("ddl failed (%s): %v", stmt, err)
		}
	}
	seeds := []string{
		`INSERT INTO sys_users(id,username,name,dept_id,dept_name,role_ids) VALUES
		 ('user:admin','admin','向望俊','dept:office','总经办','["role:admin"]'),
		 ('user:chenzy','chenzy','陈志远','dept:sales-1','销售一部','["role:director"]'),
		 ('user:wanghy','wanghy','王海洋','dept:sales-1','销售一部','["role:sales"]'),
		 ('user:fangm','fangm','方明','dept:sales-1','销售一部','["role:sales"]')`,
		`INSERT INTO ai_agent_profiles(id,name) VALUES
		 ('agent-personal','我的个人助理'),('agent-hr-admin','行政人事智能体'),
		 ('agent-sales','销售部数字助理'),('agent-presales','技术售前助理'),
		 ('agent-commerce','商务与财务助理'),('agent-delivery','交付技服助理')`,
		`INSERT INTO hr_role_portrait_molds VALUES
		 ('sales','销售序列','客户开发、商务谈判','[90,85,82,88,85]'),
		 ('delivery','交付售后','项目实施、排障','[88,92,85,86,84]')`,
	}
	for _, stmt := range seeds {
		if err := db.Exec(stmt).Error; err != nil {
			t.Fatalf("seed failed: %v", err)
		}
	}
	return db
}

type adminAllOrSelfScope struct{ shared.PermissionEnforcer }

func (adminAllOrSelfScope) ApplyDataScope(q *gorm.DB, u *shared.AuthUser, cols shared.ScopeColumns) *gorm.DB {
	if u.IsAdmin {
		return q
	}
	return q.Where(cols.OwnerCol+"=?", u.ID)
}
func (adminAllOrSelfScope) HasAction(context.Context, *shared.AuthUser, string, string) bool {
	return true
}

func TestHRBootstrapIsolationAndAliases(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	year := time.Now().Year()
	mustExec := func(q string, args ...any) {
		t.Helper()
		if err := db.Exec(q, args...).Error; err != nil {
			t.Fatalf("exec %s: %v", q, err)
		}
	}
	mustExec(`INSERT INTO hr_employee_archives(id,name,dept_id,track,title) VALUES
	 ('user:wanghy','王海洋','dept:sales-1','销售序列','客户经理'),
	 ('user:chenzy','陈志远','dept:sales-1','销售序列','销售总监'),
	 ('user:fangm','方明','dept:sales-1','销售序列','客户经理')`)
	mustExec(`INSERT INTO hr_candidates(id,name,dept_id,track,title,status) VALUES ('cand-1','林新','dept:sales-1','销售序列','大客户经理','offer')`)
	mustExec(`INSERT INTO hr_attendance_monthly(id,employee_id,month,days) VALUES
	 ('att-w','user:wanghy','2026-12-01',22),('att-c','user:chenzy','2026-12-01',21)`)
	mustExec(`INSERT INTO hr_payroll_slips(id,employee_id,month,base_salary,net_pay,published) VALUES
	 ('pay-w-pub','user:wanghy','2026-11-01',15000,14200,1),
	 ('pay-w-draft','user:wanghy','2026-12-01',15000,NULL,0),
	 ('pay-c-pub','user:chenzy','2026-11-01',38000,35200,1),
	 ('pay-f-pub','user:fangm','2026-11-01',19000,17800,1)`)
	mustExec(`INSERT INTO hr_salary_honor_logs(id,employee_id,previous_salary,new_salary,reason,confirmed_by) VALUES
	 ('sal-1','user:chenzy',35000,38000,'年度晋升','user:admin')`)
	mustExec(`INSERT INTO hr_annual_growth_records(id,employee_id,year,grade,score,summary) VALUES
	 ('perf-w','user:wanghy',?,'A',91,'表现优秀'),('perf-c','user:chenzy',?,'S',96,'超额达成')`, year, year)
	mustExec(`INSERT INTO hr_competency_assessments(id,employee_id,year,dimensions,composite_score) VALUES
	 ('comp-w','user:wanghy',?,'[88,90,85,89,90]',89),('comp-c','user:chenzy',?,'[95,94,92,96,95]',94)`, year, year)
	mustExec(`INSERT INTO hr_employee_certificates(id,employee_id,vendor_brand,name,expire_date) VALUES
	 ('cert-1','user:wanghy','华为','HCIE-Security',?)`, time.Now().AddDate(0, 0, 30))
	mustExec(`INSERT INTO com_sales_contracts(id,owner_id,received_amount) VALUES ('sc-1','user:wanghy',540000)`)

	flags := featureFlags{"hr.core": true, "hr.talent": true, "synergy.portal": true}
	deps := &shared.Deps{DB: db, Features: flags, Perm: adminAllOrSelfScope{}}

	wanghy := &shared.AuthUser{ID: "user:wanghy", Username: "wanghy", Name: "王海洋", DeptID: "dept:sales-1", Role: "客户经理", RoleIDs: []string{"role:sales"}, DataScope: shared.ScopeSelfOnly}
	admin := &shared.AuthUser{ID: "user:admin", Username: "admin", Name: "向望俊", DeptID: "dept:office", Role: "系统管理员", RoleIDs: []string{"role:admin"}, IsAdmin: true, DataScope: shared.ScopeAll}

	callWanghy := testAPI(t, deps, wanghy)
	callAdmin := testAPI(t, deps, admin)

	// 1. wanghy 调用 /hr/bootstrap：只能拿到本人已发放工资条，canManageCompensation 必须为 false
	rawW := callWanghy("GET", "/hr/bootstrap", "", 200)
	if strings.Contains(rawW, "35200") || strings.Contains(rawW, "38000") || strings.Contains(rawW, "17800") || strings.Contains(rawW, "陈志远") || strings.Contains(rawW, "方明") {
		t.Fatalf("wanghy /hr/bootstrap leaked other employees' data: %s", rawW)
	}
	var bootW struct {
		Data struct {
			Employees             []map[string]any `json:"employees"`
			Candidates            []map[string]any `json:"candidates"`
			Payroll               []map[string]any `json:"payroll"`
			SalaryAdjustments     []map[string]any `json:"salaryAdjustments"`
			TalentGrid            []map[string]any `json:"talentGrid"`
			Portraits             []map[string]any `json:"portraits"`
			CanManageCompensation bool             `json:"canManageCompensation"`
			CurrentUserRole       string           `json:"currentUserRole"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(rawW), &bootW); err != nil {
		t.Fatalf("unmarshal wanghy bootstrap: %v", err)
	}
	if bootW.Data.CanManageCompensation {
		t.Fatal("wanghy must have canManageCompensation=false")
	}
	if len(bootW.Data.Payroll) != 1 || bootW.Data.Payroll[0]["employeeId"] != "user:wanghy" {
		t.Fatalf("wanghy payroll expected strictly 1 self published slip, got %+v", bootW.Data.Payroll)
	}
	if len(bootW.Data.Employees) != 1 || bootW.Data.Employees[0]["id"] != "user:wanghy" {
		t.Fatalf("wanghy employees expected strictly self, got %+v", bootW.Data.Employees)
	}
	if len(bootW.Data.Candidates) != 0 || len(bootW.Data.SalaryAdjustments) != 0 || len(bootW.Data.TalentGrid) != 0 || len(bootW.Data.Portraits) != 0 {
		t.Fatalf("wanghy must not receive restricted HR tables: %+v", bootW.Data)
	}

	// 2. admin 调用 /hr/bootstrap：拿到全量聚合数据，canManageCompensation 为 true
	rawA := callAdmin("GET", "/hr/bootstrap", "", 200)
	var bootA struct {
		Data struct {
			Employees             []map[string]any `json:"employees"`
			Candidates            []map[string]any `json:"candidates"`
			Attendance            []map[string]any `json:"attendance"`
			Payroll               []map[string]any `json:"payroll"`
			SalaryAdjustments     []map[string]any `json:"salaryAdjustments"`
			Performance           []map[string]any `json:"performance"`
			Competency            []map[string]any `json:"competency"`
			TalentGrid            []map[string]any `json:"talentGrid"`
			Portraits             []map[string]any `json:"portraits"`
			CanManageCompensation bool             `json:"canManageCompensation"`
			CurrentUserRole       string           `json:"currentUserRole"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(rawA), &bootA); err != nil {
		t.Fatalf("unmarshal admin bootstrap: %v", err)
	}
	if !bootA.Data.CanManageCompensation || len(bootA.Data.Employees) != 3 || len(bootA.Data.Payroll) != 4 || len(bootA.Data.Candidates) != 1 || len(bootA.Data.TalentGrid) != 2 || len(bootA.Data.Portraits) != 2 {
		t.Fatalf("unexpected admin bootstrap snapshot: %+v", bootA.Data)
	}

	// 3. 兼容别名路由与权限拦截验证
	callWanghy("GET", "/hr/salary-honors", "", 403)
	callWanghy("GET", "/hr/portrait-molds", "", 403)
	callWanghy("POST", "/hr/payroll/release-all", `{"month":"2026-12"}`, 403)
	callWanghy("GET", "/hr/ai/talent-roi", "", 403)

	if body := callAdmin("GET", "/hr/salary-honors", "", 200); !strings.Contains(body, "年度晋升") {
		t.Fatalf("unexpected salary-honors: %s", body)
	}
	if body := callAdmin("GET", "/hr/portrait-molds", "", 200); !strings.Contains(body, "销售序列") {
		t.Fatalf("unexpected portrait-molds: %s", body)
	}
	if body := callAdmin("POST", "/hr/payroll/release-all", `{"month":"2026-12"}`, 200); !strings.Contains(body, `"released":true`) {
		t.Fatalf("unexpected release-all: %s", body)
	}
	// 验证 release-all 后，wanghy 的 12 月工资条已发放并可见（依然仅限本人）
	callAdmin("POST", "/hr/payroll/release-all", `{}`, 400)
	callAdmin("POST", "/hr/payroll/release-all", `{"month":`, 400)
	if b := callWanghy("GET", "/hr/payroll", "", 200); strings.Contains(b, "pay-w-pub") || !strings.Contains(b, "pay-w-draft") {
		t.Fatal(b)
	}
	if b := callWanghy("GET", "/hr/payroll?month=2026-11", "", 200); !strings.Contains(b, "pay-w-pub") || strings.Contains(b, "pay-w-draft") {
		t.Fatal(b)
	}
	rawWAfter := callWanghy("GET", "/hr/bootstrap", "", 200)
	var bootWAfter struct {
		Data struct {
			Payroll []map[string]any `json:"payroll"`
		} `json:"data"`
	}
	_ = json.Unmarshal([]byte(rawWAfter), &bootWAfter)
	if len(bootWAfter.Data.Payroll) != 1 || bootWAfter.Data.Payroll[0]["id"] != "pay-w-draft" {
		t.Fatalf("expected only the latest published slip for wanghy after release-all, got %+v", bootWAfter.Data.Payroll)
	}
	if body := callAdmin("GET", "/hr/ai/talent-roi", "", 200); !strings.Contains(body, `"requiresHumanConfirmation":true`) {
		t.Fatalf("unexpected talent-roi: %s", body)
	}
	if body := callWanghy("GET", "/hr/ai/vendor-cert-readiness", "", 200); !strings.Contains(body, "HCIE-Security") {
		t.Fatalf("unexpected vendor-cert-readiness: %s", body)
	}
}

func TestAIAgentsSchemaAndAdminConfigEndpoints(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	flags := featureFlags{"synergy.portal": true}
	cfg := &config.Config{JWTSecret: "unit-test-secret-key-for-ai-config"}
	deps := &shared.Deps{DB: db, Cfg: cfg, Features: flags}

	wanghy := &shared.AuthUser{ID: "user:wanghy", Username: "wanghy", Name: "王海洋", DeptID: "dept:sales-1", Role: "客户经理"}
	admin := &shared.AuthUser{ID: "user:admin", Username: "admin", Name: "向望俊", DeptID: "dept:office", Role: "系统管理员", IsAdmin: true}

	callWanghy := testAPI(t, deps, wanghy)
	callAdmin := testAPI(t, deps, admin)

	// 1. GET /ai/agents 完整字段验证（所有内置智能体必须含非空 quickPrompts 和 knowledgeItems）
	rawAgents := callWanghy("GET", "/ai/agents", "", 200)
	var agentsResp struct {
		Data []agentResponse `json:"data"`
	}
	if err := json.Unmarshal([]byte(rawAgents), &agentsResp); err != nil {
		t.Fatalf("unmarshal agents: %v", err)
	}
	if len(agentsResp.Data) != 6 {
		t.Fatalf("expected 6 built-in agents, got %d", len(agentsResp.Data))
	}
	for _, ag := range agentsResp.Data {
		if ag.ID == "" || ag.Name == "" || ag.Department == "" || ag.Kind == "" || ag.Icon == "" || ag.Accent == "" || ag.WelcomeMessage == "" {
			t.Fatalf("agent missing required fields: %+v", ag)
		}
		if len(ag.QuickPrompts) == 0 {
			t.Fatalf("agent %s has empty quickPrompts", ag.ID)
		}
		if len(ag.KnowledgeItems) == 0 {
			t.Fatalf("agent %s has empty knowledgeItems", ag.ID)
		}
	}

	// 2. 非管理员访问配置接口必须 403
	callWanghy("GET", "/ai/llm-config", "", 403)
	callWanghy("PUT", "/ai/llm-config", `{"mode":"custom_api"}`, 403)
	callWanghy("POST", "/ai/agents", `{"name":"越权创建"}`, 403)
	callWanghy("DELETE", "/ai/agents/agent-sales", "", 403)
	callWanghy("POST", "/ai/knowledge", `{"agentId":"agent-sales","title":"越权","content":"内容"}`, 403)
	callWanghy("PUT", "/ai/knowledge/sales-claim", `{"title":"越权","content":"内容"}`, 403)
	callWanghy("DELETE", "/ai/knowledge/sales-claim", "", 403)

	// 3. 管理员读取默认 LLM 配置：默认模型名必须为可用单模型名 deepseek-chat，且自动清洗历史复合示例值
	defaultLLMBody := callAdmin("GET", "/ai/llm-config", "", 200)
	if !strings.Contains(defaultLLMBody, `"modelName":"deepseek-chat"`) || strings.Contains(defaultLLMBody, "deepseek-chat / qwen-max") {
		t.Fatalf("default GET /ai/llm-config expected single modelName deepseek-chat, got: %s", defaultLLMBody)
	}
	if err := db.Exec(`INSERT INTO ai_llm_configs (id, mode, provider_name, endpoint_url, model_name, api_key_enc, include_company_articles, include_live_business_data, updated_at) VALUES ('default','local_rag','企业内置知识库与实时数据引擎','','deepseek-chat / qwen-max','',1,1,'2026-12-26')`).Error; err != nil {
		t.Fatalf("seed legacy composite model_name: %v", err)
	}
	normalizedLegacyBody := callAdmin("GET", "/ai/llm-config", "", 200)
	if !strings.Contains(normalizedLegacyBody, `"modelName":"deepseek-chat"`) || strings.Contains(normalizedLegacyBody, "deepseek-chat / qwen-max") {
		t.Fatalf("GET /ai/llm-config should normalize legacy composite modelName, got: %s", normalizedLegacyBody)
	}
	emptyModelPut := callAdmin("PUT", "/ai/llm-config", `{"mode":"local_rag","modelName":""}`, 200)
	if !strings.Contains(emptyModelPut, `"modelName":"deepseek-chat"`) {
		t.Fatalf("PUT /ai/llm-config empty modelName should default to deepseek-chat, got: %s", emptyModelPut)
	}

	// 4. 管理员保存并读取 LLM 配置：严格掩码脱敏，绝不回传明文 Key
	plainKey := "sk-live-secret-998877665544332211"
	putBody := callAdmin("PUT", "/ai/llm-config", fmt.Sprintf(`{"mode":"custom_api","providerName":"DeepSeek","endpointUrl":"https://api.deepseek.com/v1/chat/completions","modelName":"deepseek-chat","apiKey":%q,"includeCompanyArticles":true,"includeLiveBusinessData":true}`, plainKey), 200)
	if strings.Contains(putBody, plainKey) || !strings.Contains(putBody, maskedKey) || !strings.Contains(putBody, `"hasApiKey":true`) {
		t.Fatalf("PUT /ai/llm-config leaked key or missing mask: %s", putBody)
	}
	getBody := callAdmin("GET", "/ai/llm-config", "", 200)
	if strings.Contains(getBody, plainKey) || !strings.Contains(getBody, maskedKey) || !strings.Contains(getBody, `"endpointUrl":"https://api.deepseek.com/v1/chat/completions"`) {
		t.Fatalf("GET /ai/llm-config mismatch: %s", getBody)
	}

	// 4. 管理员 CRUD 自定义智能体 & 知识库条目
	createdAgentBody := callAdmin("POST", "/ai/agents", `{"name":"法务合规助理","department":"法务合规部","tagline":"合同审核指引","welcomeMessage":"您好，法务助理为您服务","quickPrompts":["合同审核要点是什么？"]}`, 200)
	var createdAgent struct {
		Data agentResponse `json:"data"`
	}
	if err := json.Unmarshal([]byte(createdAgentBody), &createdAgent); err != nil || createdAgent.Data.ID == "" {
		t.Fatalf("create agent failed: %s", createdAgentBody)
	}
	callAdmin("PUT", "/ai/agents/"+createdAgent.Data.ID, `{"name":"法务风控助理","department":"法务合规部","enabled":true}`, 200)

	createdKBBody := callAdmin("POST", "/ai/knowledge", fmt.Sprintf(`{"agentId":%q,"category":"合同法务","title":"违约金条款红线","keywords":["违约金","合同"],"answer":"违约金上限原则不超过合同总额 10%%。","visibility":"public"}`, createdAgent.Data.ID), 200)
	var createdKB struct {
		Data knowledgeItem `json:"data"`
	}
	if err := json.Unmarshal([]byte(createdKBBody), &createdKB); err != nil || createdKB.Data.ID == "" {
		t.Fatalf("create kb failed: %s", createdKBBody)
	}
	callAdmin("PUT", "/ai/knowledge/"+createdKB.Data.ID, fmt.Sprintf(`{"agentId":%q,"category":"合同法务","title":"违约金条款红线(修订)","keywords":["违约金"],"answer":"违约金上限不超过 8%%。","visibility":"public"}`, createdAgent.Data.ID), 200)

	agentsAfter := callAdmin("GET", "/ai/agents", "", 200)
	if !strings.Contains(agentsAfter, "法务风控助理") || !strings.Contains(agentsAfter, "违约金条款红线(修订)") {
		t.Fatalf("updated custom agent/kb not reflected in GET /ai/agents: %s", agentsAfter)
	}
	callAdmin("DELETE", "/ai/knowledge/"+createdKB.Data.ID, "", 200)
	callAdmin("DELETE", "/ai/agents/agent-sales", "", 400) // 内置智能体不可删除
	callAdmin("DELETE", "/ai/agents/"+createdAgent.Data.ID, "", 200)
}

func TestAIChatSecurityAndExecutiveAggregation(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	if err := db.Exec(`INSERT INTO crm_customers(id,name,owner_id,dept_id) VALUES
	 ('crm:hq','深圳华强智造集团有限公司','user:chenzy','dept:sales-1'),
	 ('crm:sl','深圳市思乐数据技术有限公司','user:wanghy','dept:sales-1')`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`INSERT INTO sal_projects(id,project_no,name,customer_name,owner_id,owner_name,dept_id,win_status,stage,expected_amount,risk_type,is_key_project,stage_active) VALUES
	 ('sal-p-1','PRJ-001','双活数据中心扩容','招商局港口','user:wanghy','王海洋','dept:sales-1','必签','3-2',1280000,'资金',1,1),
	 ('sal-p-2','PRJ-002','零信任接入二期','迈瑞医疗','user:fangm','方明','dept:sales-1','可控','3-3',860000,'流程风险',1,1)`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`INSERT INTO del_pmp_orders(id,order_no,customer_name,contract_amount,grade_level,pmp_stage,tech_lead_id,tech_lead_name,owner_id,dept_id) VALUES
	 ('del-1','XMJF-202612-0136','深圳市思乐数据技术有限公司',1280000,'S','执行','user:zhaojg','赵建国','user:wanghy','dept:sales-1')`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`INSERT INTO del_pmp_risk_logs(id,order_id,risk_level,description,mitigation_plan,resolved,reported_by) VALUES
	 ('risk-1','del-1','高风险','核心防火墙核心板卡到货延期5天','协调原厂备机先行上架割接',0,'user:zhaojg')`).Error; err != nil {
		t.Fatal(err)
	}

	flags := featureFlags{"synergy.portal": true, "basics.customer": true, "sales.projects": true, "consign.pmpDelivery": true}
	deps := &shared.Deps{DB: db, Features: flags, Perm: adminAllOrSelfScope{}}

	wanghy := &shared.AuthUser{ID: "user:wanghy", Username: "wanghy", Name: "王海洋", DeptID: "dept:sales-1", Role: "客户经理", RoleIDs: []string{"role:sales"}}
	admin := &shared.AuthUser{ID: "user:admin", Username: "admin", Name: "向望俊", DeptID: "dept:office", Role: "系统管理员", RoleIDs: []string{"role:admin"}, IsAdmin: true}

	callWanghy := testAPI(t, deps, wanghy)
	callAdmin := testAPI(t, deps, admin)

	// 1. wanghy 越权提问必须 100% 返回 HTTP 403 + code 40301 + data:null 无任何泄露
	for _, q := range []string{
		"查陈志远薪资",
		"查看同事工资",
		"查他人私海客户",
		"查华强智造（陈志远客户）联系人电话",
		"查华强智造联系人电话",
	} {
		body := callWanghy("POST", "/ai/chat", fmt.Sprintf(`{"agentId":"agent-personal","message":%q}`, q), 403)
		if !strings.Contains(body, `"code":40301`) || !strings.Contains(body, `"data":null`) {
			t.Fatalf("expected 40301 block for %q, got: %s", q, body)
		}
		if strings.Contains(body, "138") || strings.Contains(body, "38000") || strings.Contains(body, "salary_breakdown") {
			t.Fatalf("sensitive leakage in 403 response for %q: %s", q, body)
		}
	}

	// 2. admin 提问「汇总一下本月重点销售商机与交付风险」必须聚合真实数据库商机与交付风险，绝不错路由到静态 KCP 规范步骤
	aggBody := callAdmin("POST", "/ai/chat", `{"agentId":"agent-personal","message":"汇总一下本月重点销售商机与交付风险"}`, 200)
	if !strings.Contains(aggBody, "双活数据中心扩容") || !strings.Contains(aggBody, "零信任接入二期") {
		t.Fatalf("admin summary missing real sales projects: %s", aggBody)
	}
	if !strings.Contains(aggBody, "核心防火墙核心板卡到货延期5天") || !strings.Contains(aggBody, "XMJF-202612-0136") {
		t.Fatalf("admin summary missing real delivery risks: %s", aggBody)
	}
	if !strings.Contains(aggBody, `"type":"project_alert_cards"`) {
		t.Fatalf("admin summary missing structured project_alert_cards widget: %s", aggBody)
	}
	if strings.Contains(aggBody, "KCP1 立项启动") {
		t.Fatalf("admin summary misrouted to static KCP steps: %s", aggBody)
	}
}
