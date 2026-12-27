package synergy

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func TestMemoAndExpenseLines(t *testing.T) {
	d := draftMemo("电话联系张总，沟通报价，明天提交合同。", december)
	if d.Daily.WorkMode != "电话沟通" || d.Daily.WorkType != "商务谈判" || d.Follow.ContactName != "张总" || d.Follow.NextFollowDate != "2026-12-02" || d.Daily.Status != "存在未闭环" {
		t.Fatal(d)
	}
	for _, body := range []string{
		`{"reportIds":["a","a"],"items":[{"reportId":"a"}]}`,
		`{"reportIds":["a"],"items":[{"reportId":"b"}]}`,
		`{"reportIds":["a","b"],"items":[{"reportId":"b"}]}`,
	} {
		var in reportExpense
		if json.Unmarshal([]byte(body), &in) != nil {
			t.Fatal(body)
		}
		if _, err := in.lines(); err != errInvalid {
			t.Fatal(body)
		}
	}
}

type p3Access struct {
	testPerm
	disabled string
}

func (p *p3Access) HasAction(_ context.Context, _ *shared.AuthUser, key, action string) bool {
	return key == "sales.projects" && action == "view"
}
func (p *p3Access) IsEnabled(_ context.Context, key string) bool { return key != p.disabled }
func (p *p3Access) RequireFeature(key string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if key == p.disabled {
			c.AbortWithStatus(403)
		}
	}
}

// Only the dedicated OA account may create this rollback-only schema.
func TestSynergyUpgradePostgres(t *testing.T) {
	if os.Getenv("P3_TEST_POSTGRES") != "1" {
		t.Skip("set P3_TEST_POSTGRES=1 on the OA host")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	tx := db.Begin()
	defer tx.Rollback()
	run := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := strings.ReplaceAll(newID("p3"), "-", "")
	run("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema)
	for _, file := range []string{"001_auth_sessions", "002_edition_rbac", "003_org_dict_audit", "004_workflow_engine", "005_synergy_portal_reports", "006_crm_customers_360", "007_assets_channels_master", "008_sales_leads_projects", "009_sales_methodology_pricing", "010_commerce_contracts_finance", "012_consign_tickets_wecom_msp", "022_synergy_records", "024_customer_profile", "041_customer_follows", "042_project_records", "049_price_vouchers", "058_pricing_anchor_expense_bidding", "059_synergy_customer_upgrades", "059_synergy_customer_upgrades"} {
		sql, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(sql))
	}
	run(`INSERT INTO crm_customers(id,code,name,normalized_name,short_name,owner_id) VALUES
 ('p3c','p3c','星河测试有限公司','星河测试','星河','user:wanghy'),('p3x','p3x','星河秘密','星河秘密','星河','user:fangm');
 INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type)
 VALUES ('p3p','p3p','星河云网升级','p3c','星河','user:wanghy','王海洋','sales','销售',1000,'常规');
 INSERT INTO srv_tickets_400(id,ticket_no,customer_id,customer_name,title,source) VALUES
 ('p3t','p3t','p3c','星河','星河工单','人工建单'),('p3xt','p3xt','p3x','星河秘密','星河保密工单','人工建单');`)
	access := &p3Access{}
	u := &shared.AuthUser{ID: "user:wanghy", Name: "王海洋", DeptID: "dept:sales-1", Department: "销售"}
	m := NewModule(&shared.Deps{DB: tx, Features: access, Perm: access, Audit: &testAudit{}})
	router := gin.New()
	m.RegisterRoutes(router.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) }))
	call := func(method, path, body string, status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("%s %d: %s", path, w.Code, w.Body.String())
		}
		var out struct{ Data json.RawMessage }
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return string(out.Data)
	}
	find := func() string { return call("GET", "/search/palette?q=星河&limit=5", "", 200) }
	if s := find(); !strings.Contains(s, "星河工单") || strings.Contains(s, "秘密") || !strings.Contains(s, `"expectedAmount":0`) {
		t.Fatal(s)
	}
	access.disabled = "consign.ticket400"
	if s := find(); strings.Contains(s, "星河工单") {
		t.Fatal(s)
	}
	access.disabled = ""
	views := "/user-preferences/saved-views"
	saved := call("POST", views, `{"viewName":"本月","pageCode":"sales","filters":{"a":1},"isDefault":true}`, 200)
	var v savedView
	if json.Unmarshal([]byte(saved), &v) != nil || v.ID == "" {
		t.Fatal(saved)
	}
	call("POST", views, `{"viewName":"上月","pageCode":"sales","filters":{},"isDefault":true}`, 200)
	if data := call("GET", views+"?pageCode=sales", "", 200); strings.Count(data, `"isDefault":true`) != 1 || !strings.Contains(data, `"a":1`) {
		t.Fatal(data)
	}
	u.ID = "user:fangm"
	if data := call("GET", views+"?pageCode=sales", "", 200); data != "[]" {
		t.Fatal(data)
	}
	call("DELETE", views+"/"+v.ID, "", 404)
	u.ID = "user:wanghy"
	call("DELETE", views+"/"+v.ID, "", 200)
	run(`CREATE TABLE sys_upstream_vendors(display_name text, vendor_code text, aliases_json jsonb, is_strategic bool, enabled bool);
 INSERT INTO sys_upstream_vendors VALUES ('新战略厂商','new','["NEWCO"]',true,true),('华为','huawei','[]',false,true);
 CREATE TABLE tgt_sales_product_lines(target_id text, brand text,is_strategic bool);
 INSERT INTO tgt_sales_product_lines VALUES ('target','新战略厂商',false),('target','新产品',true);`)
	schemaCols := map[string]map[string]bool{"sys_upstream_vendors": {"is_strategic": true, "enabled": true}, "tgt_sales_product_lines": {"is_strategic": true}}
	contracts := []fact{{"ownerId": "a", "brand": "NEWCO"}, {"ownerId": "b", "brand": "NEWCO"}, {"ownerId": "a", "brand": "新产品"}, {"ownerId": "b", "brand": "华为"}}
	facts := dataSet{"tgt_sales_targets": {{"id": "target", "ownerId": "a"}}, "com_sales_contracts": contracts}
	if err := markStrategic(tx, schemaCols, facts); err != nil {
		t.Fatal(err)
	}
	for i, want := range []bool{false, true, true, false} {
		if isStrategicBrand(contracts[i]) != want {
			t.Fatal(contracts)
		}
	}
	direct := `{"date":"2026-01-02","customerId":"p3c","workType":"客户拜访","workMode":"现场上门","plan":"确认方案"}`
	call("POST", "/synergy/daily-reports", strings.Replace(direct, "p3c", "p3x", 1), 403)
	saved = call("POST", "/synergy/daily-reports", direct, 200)
	var report struct{ ID, CustomerID string }
	if json.Unmarshal([]byte(saved), &report) != nil || report.CustomerID != "p3c" {
		t.Fatal(saved)
	}
	reportPath := "/synergy/daily-reports/" + report.ID
	call("PUT", reportPath, `{"result":"已确认"}`, 200)
	call("PUT", reportPath, `{"date":"2026-01-03"}`, 200)
	var visits int
	if err := tx.Raw("SELECT visit_count FROM crm_customers WHERE id='p3c' AND (last_visit_at AT TIME ZONE 'Asia/Shanghai')::date='2026-01-03'").Row().Scan(&visits); err != nil || visits != 1 {
		t.Fatal(err, visits)
	}
	call("DELETE", reportPath, "", 200)
	access.disabled = "basics.customer"
	call("POST", "/synergy/daily-reports", direct, 200)
	access.disabled = ""
	draft := call("POST", "/synergy/field-memo/extract", `{"rawText":"上门拜访星河张总，交流星河云网升级方案，下周一演示。"}`, 200)
	if !strings.Contains(draft, `"projectId":"p3p"`) || !strings.Contains(draft, `"customerId":"p3c"`) {
		t.Fatal(draft)
	}
	call("POST", "/synergy/field-memo/commit", strings.ReplaceAll(draft, "p3c", "p3x"), 400)
	run("ALTER TABLE sal_project_follow_logs ADD CONSTRAINT reject_p3 CHECK (project_id<>'p3p')")
	call("POST", "/synergy/field-memo/commit", draft, 500)
	run("ALTER TABLE sal_project_follow_logs DROP CONSTRAINT reject_p3")
	result := call("POST", "/synergy/field-memo/commit", draft, 200)
	var res struct{ DailyReportID string }
	if json.Unmarshal([]byte(result), &res) != nil || res.DailyReportID == "" {
		t.Fatal(result)
	}
	call("POST", "/synergy/field-memo/commit", draft, 409)
	var n int64
	check := func(sql string, want int64) {
		t.Helper()
		if err := tx.Raw(sql).Row().Scan(&n); err != nil || n != want {
			t.Fatal(sql, n, err)
		}
	}
	check("SELECT visit_count FROM crm_customers WHERE id='p3c'", 1)
	check("SELECT count(*) FROM crm_customer_follows WHERE customer_id='p3c'", 1)
	check("SELECT count(*) FROM sal_project_follow_logs WHERE project_id='p3p' AND content::jsonb->>'plan'='下周一演示'", 1)
	if list := call("GET", "/synergy/daily-reports/reimbursable", "", 200); !strings.Contains(list, res.DailyReportID) {
		t.Fatal(list)
	}
	expense := fmt.Sprintf(`{"reportIds":[%q],"projectId":"p3p","items":[{"reportId":%q,"category":"交通","amount":18.65}]}`, res.DailyReportID, res.DailyReportID)
	path := "/synergy/expenses/from-daily-reports"
	u.ID = "user:fangm"
	call("POST", path, expense, 409)
	u.ID = "user:wanghy"
	call("POST", path, strings.Replace(expense, "18.65", "0.001", 1), 400)
	if out := call("POST", path, expense, 200); !strings.Contains(out, `"totalAmount":18.65`) {
		t.Fatal(out)
	}
	call("POST", path, expense, 409)
	check("SELECT count(*) FROM syn_expense_accounts WHERE project_id='p3p' AND customer_id='p3c' AND jsonb_array_length(source_report_ids)=1", 1)
	check("SELECT count(*) FROM wf_instances WHERE related_biz_id=(SELECT expense_claimed_id FROM syn_daily_reports WHERE source_project_id='p3p') AND status='RUNNING'", 1)
}
