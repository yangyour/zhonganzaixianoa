package customer

import (
	"context"

	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/assetchannel"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/serviceticket"
	"zhonganoa-server/internal/shared"
)

func TestDirectoryProjection(t *testing.T) {
	b, err := json.Marshal(directoryEntry{})
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(b, &fields); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"id", "name", "industry", "tier", "ownerId", "ownerName", "deptName", "followStatus", "canRequestTransfer"} {
		if _, ok := fields[key]; !ok {
			t.Errorf("missing %s", key)
		}
		delete(fields, key)
	}
	if len(fields) > 0 {
		t.Fatalf("unexpected fields: %v", fields)
	}
}

func TestPhonePermission(t *testing.T) {
	for _, tc := range []struct {
		phone   string
		visible bool
		want    string
	}{
		{"13000001234", false, "130****1234"}, {"13000001234", true, "13000001234"}, {"123", false, "****"}, {"", false, ""},
	} {
		if got := maskPhone(tc.phone, tc.visible); got != tc.want {
			t.Errorf("maskPhone got %q, want %q", got, tc.want)
		}
	}
}

func TestCollisionKeys(t *testing.T) {
	if !uniqueError(&pgconn.PgError{Code: "23505"}) || uniqueError(&pgconn.PgError{Code: "23503"}) {
		t.Fatal("wrong conflict classification")
	}
	code := " aB １２３ "
	in := customerInput{Name: " ＡＢ（深圳） 有限公司 ", CreditCode: &code}
	fields, err := in.changes()
	if err != nil || fields["normalized_name"] != normalize("ab(深圳)有限公司") || fields["credit_code"] != "AB123" {
		t.Fatalf("bad keys: %v %v", fields, err)
	}
	bad := "一般客户"
	if _, err := (customerInput{Tier: &bad}).changes(); err == nil {
		t.Fatal("accepted a fifth tier")
	}
}

func TestSummary(t *testing.T) {
	for _, rows := range [][]customer{nil, {{Tier: "常规客户", AnnualTarget: "0", OutputY1: "25"}}} {
		s := aggregate(rows)
		if _, err := json.Marshal(s); err != nil || len(s.TierAchievement) != 4 || s.TargetProgress.ProgressPct != 0 || s.KACoverage.CoveragePct != 0 {
			t.Fatalf("unsafe summary: %+v, %v", s, err)
		}
	}
	s := aggregate([]customer{{Tier: tiers[0], AnnualTarget: "200", OutputY1: "100", IsIronTriangle: true}, {Tier: tiers[1], AnnualTarget: "300", OutputY1: "300"}})
	if s.TierAchievement[0].ProgressPct != 50 || s.TargetProgress.ProgressPct != 80 || s.TargetProgress.Achieved != 1 || s.KACoverage.CoveragePct != 50 {
		t.Fatalf("wrong summary: %+v", s)
	}
}

func TestUnauthenticated(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterRoutes(router.Group(""), &shared.Deps{})
	for _, path := range []string{"/customers/directory", "/customers/other/360", "/customers/claim-requests"} {
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 401 {
			t.Errorf("got %d", w.Code)
		}
	}
}

func TestPeerProfileForbiddenAndDuplicateWrites(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if err := db.Exec(`CREATE TABLE crm_customers (id TEXT PRIMARY KEY, code TEXT, name TEXT, normalized_name TEXT UNIQUE, credit_code TEXT UNIQUE,
  owner_id TEXT, owner_name TEXT, dept_id TEXT, dept_name TEXT, updated_at DATETIME);
 INSERT INTO crm_customers (id,owner_id,dept_id,owner_name,normalized_name,credit_code)
 VALUES ('other','user:fangm','dept:sales-1','方明','测试企业','AB123');`).Error; err != nil {
		t.Fatal(err)
	}
	gin.SetMode(gin.TestMode)
	r := gin.New()
	RegisterRoutes(r.Group("", func(c *gin.Context) {
		c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:wanghy", DeptID: "dept:sales-1", DataScope: shared.ScopeSelfOnly})
	}), &shared.Deps{DB: db})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("GET", "/customers/other/360", nil))
	if w.Code != 403 || !strings.Contains(w.Body.String(), `"code":40301`) {
		t.Fatalf("expected 403, got %d %s", w.Code, w.Body.String())
	}
	for _, body := range []string{`{"name":"测试 企业"}`, `{"name":"另一家企业","creditCode":"ab123"}`} {
		w = httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("POST", "/customers", strings.NewReader(body)))
		if w.Code != 409 || !strings.Contains(w.Body.String(), "方明") || !strings.Contains(w.Body.String(), "划转") {
			t.Fatalf("expected owner guidance, got %d %s", w.Code, w.Body.String())
		}
	}
}

// Use an isolated, rollback-only schema on the OA development host.
func TestCustomerPostgres(t *testing.T) {
	if os.Getenv("M05_TEST_POSTGRES") != "1" {
		t.Skip("set M05_TEST_POSTGRES=1 on the OA development host")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.RedisKeyPrefix != "zhonganoa:" || cfg.RedisDB != 6 {
		t.Fatal("expected dedicated OA resources")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)}).Begin()
	if tx.Error != nil {
		t.Fatal(tx.Error)
	}
	defer tx.Rollback()
	exec := func(q string, args ...any) {
		t.Helper()
		if err := tx.Exec(q, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := fmt.Sprintf("customer_test_%d", time.Now().UnixNano())
	exec("CREATE SCHEMA " + schema)
	exec("SET LOCAL search_path TO " + schema)
	for _, name := range []string{"001_auth_sessions.sql", "002_edition_rbac.sql", "003_org_dict_audit.sql", "006_crm_customers_360.sql", "006_crm_customers_360.sql", "007_assets_channels_master.sql", "008_sales_leads_projects.sql", "010_commerce_contracts_finance.sql", "005_synergy_portal_reports.sql", "011_consign_pmp_delivery.sql", "012_consign_tickets_wecom_msp.sql", "029_serviceticket_records.sql", "069_aiops_alert_dedup_and_runbooks.sql", "013_operation_renewal_brands.sql", "014_targets_analytics_kpi.sql", "021_operation_analytics.sql", "041_customer_follows.sql", "041_customer_follows.sql", "020_asset_details.sql", "024_customer_profile.sql", "024_customer_profile.sql"} {
		sql, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		exec(string(sql))
	}
	audit := org.NewAuditService(tx)
	// Do not share the live edition cache during the test.
	policy, err := rbac.NewModule(&shared.Deps{DB: tx})
	if err != nil {
		t.Fatal(err)
	}
	deps := &shared.Deps{Cfg: cfg, DB: tx, Perm: policy, Features: policy, Audit: audit}
	wang := &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}, Name: "王海洋", DeptID: "dept:sales-1", DataScope: shared.ScopeSelfOnly}
	lead := &shared.AuthUser{ID: "user:chenzy", RoleIDs: []string{"role:director"}, DeptID: wang.DeptID, DataScope: shared.ScopeDeptAndSub, IsDeptLead: true}
	actor := wang
	gin.SetMode(gin.TestMode)
	r := gin.New()
	RegisterRoutes(r.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) }), deps)
	call := func(t *testing.T, method, path, body string, want int) string {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(method, "/api/v1/customers"+path, strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w.Body.String()
	}
	idOf := func(t *testing.T, raw string) string {
		t.Helper()
		var res struct{ Data struct{ ID string } }
		if json.Unmarshal([]byte(raw), &res) != nil || res.Data.ID == "" {
			t.Fatalf("missing id: %s", raw)
		}
		return res.Data.ID
	}
	t.Run("ConfiguredSilenceAndWarranty", func(t *testing.T) {
		exec("SAVEPOINT silence")
		defer exec("ROLLBACK TO SAVEPOINT silence")
		exec(`CREATE TABLE sys_configs(config_key text PRIMARY KEY,config_value text);
 INSERT INTO sys_configs VALUES ('sales.pool.recycle_days','12'),('operation.renewal.notice_days','150');
 UPDATE crm_customers SET last_follow_at=now()-interval '15 days' WHERE id='crm:002082';
 UPDATE crm_customer_assets SET service_start=current_date-1,service_end=current_date+120 WHERE customer_id='crm:002082'`)
		raw := call(t, "GET", "/crm:002082/360", "", 200)
		if !strings.Contains(raw, `"isSilent":true`) || !strings.Contains(raw, "即将过保") {
			t.Fatal("客户预警未生效", raw)
		}
		exec(`CREATE TABLE sys_business_rule_sets(rule_key text PRIMARY KEY,payload jsonb);
 INSERT INTO sys_business_rule_sets VALUES ('crm','{"customerSilenceDays":20}');
 UPDATE sys_configs SET config_value='90' WHERE config_key='operation.renewal.notice_days'`)
		raw = call(t, "GET", "/crm:002082/360", "", 200)
		if !strings.Contains(raw, `"isSilent":false`) || strings.Contains(raw, "即将过保") {
			t.Fatal("客户预警未更新")
		}
	})
	t.Run("DirectoryAndPeer403", func(t *testing.T) {
		raw := call(t, "GET", "/directory", "", 200)
		if strings.Count(raw, "canRequestTransfer") != 10 || !strings.Contains(raw, "方明") {
			t.Fatal("bad directory")
		}
		for _, key := range []string{"contacts", "phone", "annualTarget", "outputY1", "creditCode", "lastFollowAt", "1300000"} {
			if strings.Contains(raw, key) {
				t.Fatalf("directory exposed %s", key)
			}
		}
		call(t, "GET", "/crm:002083/360", "", 403)
		call(t, "PUT", "/crm:002083", `{"name":"越权修改"}`, 403)
		call(t, "POST", "/crm:002083/contacts", `{"name":"越权修改"}`, 403)
		raw = call(t, "GET", "/crm:002082/360", "", 200)
		if !strings.Contains(raw, "130****2082") || strings.Contains(raw, "outputY1") {
			t.Fatal("fields not masked")
		}
		raw = call(t, "GET", "?ownerId=user:fangm", "", 200)
		if !strings.Contains(raw, `"items":[]`) || !strings.Contains(raw, `"total":0`) {
			t.Fatal("list or summary leaked")
		}
		actor = lead
		raw = call(t, "GET", "?deptId=dept:sales-1&ownerId=user:wanghy&tier=明星客户&period=year&keyword=思乐", "", 200)
		if !strings.Contains(raw, `"targetProgress":{"count":1,"achieved":0,"progressPct":0}`) || !strings.Contains(raw, `"coveragePct":100`) {
			t.Fatal(raw)
		}
		raw = call(t, "GET", "/crm:002082/360", "", 200)
		if !strings.Contains(raw, "13000002082") || !strings.Contains(raw, `"outputY1":0.00`) || strings.Contains(raw, "2680000") {
			t.Fatal("authorized fields missing")
		}
		actor = &shared.AuthUser{ID: "user:lijh", RoleIDs: []string{"role:presales"}, DataScope: shared.ScopeBusinessRelated}
		call(t, "GET", "/crm:002082/360", "", 200)
		call(t, "GET", "/crm:002083/360", "", 403)
		actor = wang
	})
	t.Run("ProfileLedgerAndTicketParity", func(t *testing.T) {
		defer func() { actor = wang }()
		api := r.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
		assetchannel.RegisterRoutes(api, deps)
		serviceticket.RegisterRoutes(api, deps)
		read := func(path string) string {
			t.Helper()
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/"+path, nil))
			if w.Code != 200 {
				t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
			}
			return w.Body.String()
		}
		type asset struct{ ID, SNCode, ContractCode, CustomerID string }
		for _, u := range []*shared.AuthUser{wang, lead, {ID: "user:admin", IsAdmin: true, DataScope: shared.ScopeAll}, {ID: "user:lijh", RoleIDs: []string{"role:presales"}, DataScope: shared.ScopeBusinessRelated}} {
			actor = u
			var profile struct{ Data struct{ Assets []asset } }
			var ledger struct {
				Data []struct {
					CustomerID string
					Items      []struct{ ID, SNCode, ContractNo string }
				}
			}
			if json.Unmarshal([]byte(read("customers/crm:002082/360")), &profile) != nil || json.Unmarshal([]byte(read("assets/grouped-by-customer")), &ledger) != nil {
				t.Fatal("invalid customer payload")
			}
			if len(profile.Data.Assets) != 3 {
				t.Fatalf("expected 3 scoped assets for %s", u.ID)
			}
			count := 0
			for _, group := range ledger.Data {
				if group.CustomerID != "crm:002082" {
					continue
				}
				for _, item := range group.Items {
					for _, a := range profile.Data.Assets {
						if a.ID == item.ID && a.CustomerID == group.CustomerID && a.SNCode == item.SNCode && a.ContractCode == item.ContractNo {
							count++
						}
					}
				}
			}
			if count != 3 {
				t.Fatalf("ledger mismatch: %s", u.ID)
			}
			ticket := read("service-tickets/400?customerId=crm:002082")
			for _, want := range []string{"400-SL-001", "400热线", "crm:002082"} {
				if !strings.Contains(ticket, want) {
					t.Fatalf("ticket mismatch: %s", u.ID)
				}
			}
			if !strings.Contains(read("service-tickets/inspections?customerId=crm:002082"), "inspection:sl-001") {
				t.Fatal("inspection mismatch")
			}
			if !strings.Contains(read("service-tickets/msp?customerId=crm:002082"), `"data":[]`) {
				t.Fatal("empty MSP mismatch")
			}
		}
		actor = &shared.AuthUser{ID: "user:fangm", RoleIDs: []string{"role:sales"}, DataScope: shared.ScopeSelfOnly}
		call(t, "GET", "/crm:002082/360", "", 403)
		if strings.Contains(read("assets/grouped-by-customer"), "SF-AF-26016") || strings.Contains(read("service-tickets/400?customerId=crm:002082"), "400-SL-001") {
			t.Fatal("cross-owner leak")
		}
	})
	t.Run("DatedBusinessAndVisibility", func(t *testing.T) {
		exec("SAVEPOINT dated")
		defer func() { actor = wang; exec("ROLLBACK TO SAVEPOINT dated") }()
		actor = wang
		call(t, "PUT", "/crm:002083/follow", `{"followed":true}`, 403)
		call(t, "PUT", "/crm:002082/follow", `{"followed":true}`, 200)
		if !strings.Contains(call(t, "GET", "/crm:002082/360", "", 200), `"followed":true`) {
			t.Fatal("follow lost")
		}
		if !strings.Contains(call(t, "GET", "/staff", "", 200), "王海洋") {
			t.Fatal("missing staff")
		}
		actor = lead
		exec(`UPDATE com_sales_contracts SET customer_id='crm:002082',status='履约中',total_amount=10000,
 sealed_at=(date_trunc('year',now() AT TIME ZONE 'Asia/Shanghai')+ (case id
 when 'sc10-1' then interval '-1 second' when 'sc10-2' then interval '0 seconds'
 when 'sc10-3' then interval '1 month' else interval '3 months' end)) AT TIME ZONE 'Asia/Shanghai'
 WHERE id in ('sc10-1','sc10-2','sc10-3','sc10-4')`)
		exec(`INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,stage,expected_sign_date,pre_sales_owner_id)
 SELECT x,x,x,case when x='unlinked' then '' else 'crm:002082' end,'深圳市思乐数据技术有限公司','user:wanghy','销售','dept:sales-1','部门',123,'无风险',case when x='closed' then '4-1' else '1-1' end,date_trunc('year',now() AT TIME ZONE 'Asia/Shanghai')::date,case when x='pre-visible' then 'user:lijh' else '' end
 FROM unnest(array['unlinked','pre-visible','closed']) x`)
		exec(`INSERT INTO tgt_quarter_ratios VALUES (extract(year FROM now() AT TIME ZONE 'Asia/Shanghai'),10,20,30,40) ON CONFLICT(year) DO UPDATE SET q1=10,q2=20,q3=30,q4=40`)
		raw := call(t, "GET", "/crm:002082/360", "", 200)
		var res struct{ Data struct{ Customer customer } }
		if err := json.Unmarshal([]byte(raw), &res); err != nil {
			t.Fatal(err)
		}
		row := res.Data.Customer
		if row.Followed || row.Performance == nil || strings.Contains(raw, "unlinked") {
			t.Fatal("customer scope or per-user follow mismatch")
		}
		p := row.Performance
		y := p.Month[:4]
		if p.at(y).Output != 30000 || p.at(y+"-Q1").Output != 20000 || p.at(y+"-02").Output != 10000 || p.at(y+"-04").Output != 10000 || p.at(y+"-01").Pipeline != 123 || p.at(y+"-Q1").Target != 300000 || p.at(y+"-01").Target != 100000 || row.OutputY2 != "10000.00" {
			t.Fatalf("wrong periods %s", raw)
		}
		if !strings.Contains(call(t, "GET", "?ownerId=user:wanghy&keyword=思乐&period=year", "", 200), `"targetProgress":{"count":1,"achieved":0,"progressPct":1}`) {
			t.Fatal("summary mismatch")
		}
		actor = &shared.AuthUser{ID: "user:lijh", RoleIDs: []string{"role:presales"}, DataScope: shared.ScopeBusinessRelated}
		raw = call(t, "GET", "/crm:002082/360", "", 200)
		if !strings.Contains(raw, "pre-visible") || strings.Contains(raw, "closed") || strings.Contains(raw, "performance") || strings.Contains(raw, "expectedAmount") {
			t.Fatal("presales visibility mismatch")
		}
	})
	t.Run("NameAndCreditConflicts", func(t *testing.T) {
		id := idOf(t, call(t, "POST", "", `{"name":"甲（深圳）公司","creditCode":"AB123","annualTarget":123.45,"ownerId":"user:fangm"}`, 200))
		for _, body := range []string{`{"name":"甲 (深圳) 公司"}`, `{"name":"乙公司","creditCode":"ab123"}`} {
			if !strings.Contains(call(t, "POST", "", body, 409), "王海洋") {
				t.Fatal("owner missing")
			}
		}
		if !strings.Contains(call(t, "PUT", "/"+id, `{"name":"华润微电子有限公司"}`, 409), "方明") {
			t.Fatal("update collision")
		}
		call(t, "PUT", "/"+id, `{"creditCode":"AB123","tier":"金牛客户"}`, 200)
	})
	t.Run("TreeAndTeam", func(t *testing.T) {
		path := "/crm:002082/contacts"
		call(t, "POST", path, `{"id":"crm:002082:director","name":"林总","parentId":"crm:002082:tech"}`, 400)
		call(t, "POST", path, `{"name":"跨客户","parentId":"crm:002083:tech"}`, 400)
		call(t, "DELETE", path+"/crm:002082:director", "", 409)
		cid := idOf(t, call(t, "POST", path, `{"name":"张工","parentId":"crm:002082:tech"}`, 200))
		call(t, "POST", path, fmt.Sprintf(`{"id":%q,"name":"张经理"}`, cid), 200)
		call(t, "DELETE", path+"/"+cid, "", 200)
		call(t, "POST", "/crm:002087/iron-triangle", `{"preSalesOwnerId":"user:lijh","deliveryOwnerId":"user:chenzy","annualTargetWan":10.25,"admissionNote":"重点项目"}`, 200)
		actor = lead
		raw := call(t, "GET", "/crm:002087/360", "", 200)
		if !strings.Contains(raw, "102500") || !strings.Contains(raw, "重点项目") {
			t.Fatal(raw)
		}
		actor = wang
	})
	t.Run("ClaimListScope", func(t *testing.T) {
		exec("SAVEPOINT claim_list")
		defer func() { actor = wang; exec("ROLLBACK TO SAVEPOINT claim_list") }()
		const path = "/claim-requests"
		list := func(user *shared.AuthUser, count int) []claimItem {
			t.Helper()
			actor = user
			raw := call(t, "GET", path+"?applicantId=user:wanghy&scope=all", "", 200)
			var res struct{ Data []claimItem }
			if err := json.Unmarshal([]byte(raw), &res); err != nil || res.Data == nil || len(res.Data) != count {
				t.Fatalf("unexpected claim count for %s: got %d want %d", user.ID, len(res.Data), count)
			}
			return res.Data
		}
		admin := &shared.AuthUser{ID: "user:admin", IsAdmin: true}
		owner := &shared.AuthUser{ID: "user:fangm", RoleIDs: []string{"role:sales"}}
		finance := &shared.AuthUser{ID: "user:sunxm", RoleIDs: []string{"role:finance"}, DataScope: shared.ScopeAll}
		outside := &shared.AuthUser{ID: "user:outside", RoleIDs: []string{"role:director"}, DeptID: "unrelated", DataScope: shared.ScopeDeptAndSub, IsDeptLead: true}
		actor = wang
		raw := call(t, "POST", path, `{"customerId":"crm:002083","reasonType":"已有关键人关系","relationDesc":"已预约拜访","applicantId":"user:admin"}`, 200)
		var created struct{ Data claimItem }
		if err := json.Unmarshal([]byte(raw), &created); err != nil || created.Data.ID == "" || created.Data.Code == "" {
			t.Fatal("missing claim identity")
		}
		own := list(wang, 1)[0]
		if own.ID != created.Data.ID || own.Code != created.Data.Code || own.CustomerName != "华润微电子有限公司" || own.CurrentOwner != "方明" || own.Applicant != wang.Name || own.ApplicantDept == "" || own.Approver == "" || own.Status != "待审批" || own.CanReview || own.RelationDesc != "已预约拜访" || own.HandledAt != nil {
			t.Fatal("applicant snapshot mismatch")
		}
		list(owner, 0)
		list(finance, 0)
		list(outside, 0)
		if !list(lead, 1)[0].CanReview || !list(admin, 1)[0].CanReview {
			t.Fatal("reviewer cannot see in-scope claim")
		}
		actor = lead
		target := idOf(t, call(t, "POST", path, `{"customerId":"crm:002084","reason":"主管本人申请"}`, 200))
		if list(lead, 2)[0].CanReview {
			t.Fatal("self-review allowed")
		}
		list(admin, 2)
		list(wang, 1)
		actor = lead
		call(t, "POST", path+"/"+own.ID+"/review", `{"action":"reject","comment":"请补充材料"}`, 200)
		reviewed := list(wang, 1)[0]
		if reviewed.Status != "已驳回" || reviewed.HandledAt == nil || reviewed.CanReview || reviewed.Approver == "" {
			t.Fatal("review result missing")
		}
		list(lead, 2)
		list(outside, 0)
		actor = wang
		call(t, "POST", path, `{"customerId":"crm:002084","reason":"本人申请"}`, 200)
		actor = lead
		call(t, "POST", path+"/"+target+"/review", `{"approved":true}`, 403)
		list(admin, 3)
		call(t, "POST", path+"/"+target+"/review", `{"action":"approve"}`, 200)
		if got := list(wang, 2)[0]; got.Status != "已失效" || got.CanReview {
			t.Fatal("superseded claim still actionable")
		}
		if got := list(lead, 2)[0]; got.Status != "已同意" || got.CurrentOwner != "方明" || got.HandledAt == nil {
			t.Fatal("approval history missing")
		}
		list(admin, 3)
	})
	t.Run("ApprovalAndAtomicTransfer", func(t *testing.T) {
		body := `{"customerId":"crm:002083","requestType":"transfer","reason":"区域调整"}`
		id := idOf(t, call(t, "POST", "/claim-requests", body, 200))
		call(t, "POST", "/claim-requests", body, 409)
		path := "/claim-requests/" + id + "/review"
		call(t, "POST", path, `{"approved":true}`, 403)
		actor = lead
		exec(`INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,stage)
        SELECT x,x,x,'crm:002083','客户','user:fangm','方明','d','部门',123,'无风险',case when x='closed' then '4-1' else '1-1' end
        FROM unnest(array['active','closed']) x`)
		exec(`UPDATE sys_edition_config SET enabled_features=jsonb_set(enabled_features,'{sales.projects}','false')`)
		call(t, "POST", path, `{"approved":true,"syncActiveProjects":true}`, 403)
		exec(`UPDATE sys_edition_config SET enabled_features=jsonb_set(enabled_features,'{sales.projects}','true')`)
		call(t, "POST", path, `{"approved":true,"syncActiveProjects":true}`, 200)
		var moved []string
		if err := tx.Table("sal_projects").Where("customer_id='crm:002083' AND owner_id='user:wanghy'").Pluck("id", &moved).Error; err != nil || len(moved) != 1 || moved[0] != "active" {
			t.Fatal(moved, err)
		}
		call(t, "POST", path, `{"approved":true}`, 409)
		actor = wang
		if !strings.Contains(call(t, "GET", "/crm:002083/360", "", 200), `"fromOwnerId":"user:fangm"`) {
			t.Fatal("missing transfer event")
		}
		actor = lead
		call(t, "POST", "/transfer", `{"customerIds":["crm:002082","crm:002084"],"toOwnerId":"user:fangm","reason":"调岗"}`, 409)
		auditCount := func() int64 {
			var n int64
			if err := tx.Table("sys_audit_logs").Where("module='customer' AND action='transfer'").Count(&n).Error; err != nil {
				t.Fatal(err)
			}
			return n
		}
		if auditCount() != 0 {
			t.Fatal("rolled back batch audited")
		}
		t.Log("Injecting an audit constraint failure to check rollback")
		exec("ALTER TABLE sys_audit_logs ADD CONSTRAINT fail_transfer CHECK (action <> 'transfer')")
		call(t, "POST", "/transfer", `{"customerIds":["crm:002082"],"toOwnerId":"user:fangm","reason":"调岗"}`, 500)
		exec("ALTER TABLE sys_audit_logs DROP CONSTRAINT fail_transfer")
		call(t, "POST", "/transfer", `{"customerIds":["crm:002082","crm:002083"],"fromOwnerId":"user:wanghy","toOwnerId":"user:fangm","reason":"调岗"}`, 200)
		var count int64
		if err := tx.Table("crm_customer_transfer_logs").Count(&count).Error; err != nil || count != 3 || auditCount() != 1 {
			t.Fatalf("logs=%d audits=%d err=%v", count, auditCount(), err)
		}
		actor = wang
		call(t, "GET", "/crm:002083/360", "", 403)
	})
	t.Run("ProfileAndOwnerTransfer", func(t *testing.T) {
		actor = wang
		raw := call(t, "POST", "", `{"name":"交接闭环企业","industry2":"云计算","address":"深圳","shortName":"交接闭环","creditCode":"AB1234567890123456","lastVisitAt":"2026-10-01"}`, 200)
		id := idOf(t, raw)
		if !strings.Contains(raw, `"code":"KH-`) {
			t.Fatal(raw)
		}
		call(t, "PUT", "/"+id, `{"tier":"潜力客户","workPlanSummary":"走访"}`, 200)
		call(t, "POST", "/"+id+"/contacts", `{"name":"林工","email":"lin@example.org","dept":"业务部","status":"在职"}`, 200)
		for _, query := range []string{"keyword=交接闭环企业&creditCode=DIFFERENT", "keyword=其他公司&creditCode=AB1234567890123456"} {
			if !strings.Contains(call(t, "GET", "/directory?"+query, "", 200), id) {
				t.Fatal(query)
			}
		}
		exec(`INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,stage)
        SELECT x,x,x,?,'交接闭环企业',case when x='foreign-prj' then 'user:fangm' else 'user:wanghy' end,'销售','d','部门',123,'无风险',case when x='signed-prj' then '4-1' else '1-1' end
        FROM unnest(array['mine-prj','foreign-prj','signed-prj']) x`, id)
		exec("UPDATE com_sales_contracts SET customer_id=? WHERE id IN ('sc10-1','sc10-2')", id)
		exec("UPDATE crm_customer_assets SET customer_id=? WHERE id='ast-001'", id)
		raw = call(t, "GET", "/"+id+"/360", "", 200)
		for _, s := range []string{"云计算", "深圳", "走访", "潜力客户", "lin@example.org", "业务部", "mine-prj", "sc10-1", "ast-001"} {
			if !strings.Contains(raw, s) {
				t.Fatalf("missing %s: %s", s, raw)
			}
		}
		for _, s := range []string{"foreign-prj", "sc10-2", "expectedAmount", "receivedAmount"} {
			if strings.Contains(raw, s) {
				t.Fatalf("exposed %s: %s", s, raw)
			}
		}
		call(t, "POST", "/transfer", fmt.Sprintf(`{"customerIds":[%q,"crm:002084"],"toOwnerId":"user:chenzy","reason":"调岗"}`, id), 403)
		call(t, "POST", "/transfer", fmt.Sprintf(`{"customerIds":[%q],"fromOwner":"王海洋","toOwnerId":"user:fangm","reason":"调岗","syncActiveProjects":true}`, id), 200)
		call(t, "GET", "/"+id+"/360", "", 403)
		var count int64
		if err := tx.Table("sal_projects").Where("customer_id=? AND owner_id='user:fangm' AND id IN ('mine-prj','signed-prj')", id).Count(&count).Error; err != nil || count != 1 {
			t.Fatal(count, err)
		}
		if !strings.Contains(call(t, "GET", "/transfers", "", 200), `"syncedProjectCount":1`) {
			t.Fatal("missing transfer receipt")
		}
		actor = &shared.AuthUser{ID: "user:outside", RoleIDs: []string{"role:sales"}, DataScope: shared.ScopeSelfOnly}
		if strings.Contains(call(t, "GET", "/transfers", "", 200), id) {
			t.Fatal("unrelated transfer receipt exposed")
		}
		actor = wang
	})
	t.Run("BasicEditionKeepsArchive", func(t *testing.T) {
		exec(`UPDATE sys_edition_config SET enabled_features='{"basics.customer":true}'`)
		defer exec(`UPDATE sys_edition_config SET enabled_features='{"basics.customer":true,"basics.customerOp":true,"sales.ironTriangle":true}'`)
		if strings.Contains(call(t, "GET", "", "", 200), "summary") {
			t.Fatal("operations enabled in basic edition")
		}
		call(t, "GET", "/crm:002086/360", "", 200)
		call(t, "POST", "/crm:002086/iron-triangle", "{}", 403)
	})
	t.Run("QixinOffline", func(t *testing.T) {
		closed := redis.NewClient(&redis.Options{})
		if err := closed.Close(); err != nil {
			t.Fatal(err)
		}
		deps.Redis = closed
		defer func() { deps.Redis = nil }()
		call(t, "GET", "/qixin-lookup?keyword=", "", 400)
		path := "/qixin-lookup?keyword=" + schema + "_offline"
		call(t, "GET", path, "", 404)
		exec(`INSERT INTO crm_qixin_cache(keyword,payload,expires_at) VALUES (?, '{"name":"测试档案","industry1":"信息","industry2":"软件","isListed":"否","scale":"小型","internal":"不应返回"}',clock_timestamp()+interval '5 minutes')`, schema+"_offline")
		raw := call(t, "GET", path, "", 200)
		if strings.Contains(raw, "internal") || !strings.Contains(raw, `"industry1":"信息"`) || !strings.Contains(raw, `"industry2":"软件"`) || !strings.Contains(raw, `"scale":"小型"`) || !strings.Contains(raw, `"isListed":"否"`) {
			t.Fatal("工商字段回填错误")
		}
		exec("UPDATE crm_qixin_cache SET expires_at=clock_timestamp()-interval '1 second' WHERE keyword=?", schema+"_offline")
		call(t, "GET", path, "", 404)
	})
	t.Run("QixinReadThrough", func(t *testing.T) {
		rdb, err := infra.ConnectRedis(cfg)
		if err != nil {
			t.Fatal(err)
		}
		deps.Redis = rdb
		defer rdb.Close()
		key := deps.RedisKey("qixin:" + schema)
		defer func() {
			if err := rdb.Del(context.Background(), key).Err(); err != nil {
				t.Error(err)
			}
		}()
		ctx := context.Background()
		if err := rdb.Set(ctx, key, `{"name":"   "}`, time.Minute).Err(); err != nil {
			t.Fatal(err)
		}
		exec(`INSERT INTO crm_qixin_cache SELECT ?,payload||'{"internal":"不应缓存"}'::jsonb,expires_at,updated_at FROM crm_qixin_cache WHERE keyword='思乐数据'`, schema)
		path := "/qixin-lookup?keyword=" + schema
		first := call(t, "GET", path, "", 200)
		cached, err := rdb.Get(ctx, key).Result()
		if err != nil || strings.Contains(cached, "internal") || !strings.Contains(cached, "思乐数据") {
			t.Fatal("缓存未按工商字段白名单回填", err)
		}
		if ttl, err := rdb.TTL(ctx, key).Result(); err != nil || ttl <= 0 || ttl > 24*time.Hour {
			t.Fatal("缓存有效期异常", ttl, err)
		}
		exec("DELETE FROM crm_qixin_cache WHERE keyword=?", schema)
		if !strings.Contains(first, "思乐数据") || call(t, "GET", path, "", 200) != first {
			t.Fatal("read through failed")
		}
	})
}
