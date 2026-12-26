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
	for _, name := range []string{"001_auth_sessions", "003_org_dict_audit", "006_crm_customers_360", "008_sales_leads_projects", "010_commerce_contracts_finance", "011_consign_pmp_delivery"} {
		migrate(name)
	}
	migrate("015_hr_ai_erp")
	assert("NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='ai_knowledge_entries' AND column_name='embedding')")
	exec("SET LOCAL search_path TO " + schema + ",public")
	migrate("015_hr_ai_erp")
	migrate("015_hr_ai_erp")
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
	path := "/hr/employees/" + id + "/offboard-handover"
	handover := `{"successorId":"user:fangm"}`
	exec("UPDATE sys_users SET name='方明' WHERE username='nested'")
	call("POST", path, `{"successorName":"方明"}`, 400)
	exec("UPDATE sys_users SET name='新员工' WHERE username='nested'")
	call("POST", path, handover, 500)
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
	testRetrieval(t, d, call)
	testFinance(t, d, call)
}

func testRetrieval(t *testing.T, d *shared.Deps, call func(string, string, string, int) string) {
	t.Helper()
	user := testAPI(t, d, &shared.AuthUser{ID: "user:wanghy"})
	user("POST", "/ai/chat", `{"message":"全司工资排行"}`, 403)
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
		if err := d.DB.Raw("SELECT status='sent' FROM int_erp_sync_outbox WHERE id=?", id).Row().Scan(&ok); err != nil || !ok {
			t.Fatal("purchase not delivered")
		}
	}
}
