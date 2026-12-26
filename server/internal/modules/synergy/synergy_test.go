package synergy

import (
	"context"
	"encoding/json"
	"math"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

var december = time.Date(2026, 12, 1, 0, 0, 0, 0, china)

func TestRatesAndRankings(t *testing.T) {
	for _, d := range []float64{0, -1, -.01} {
		if got := rate(3, d); got != 0 {
			t.Fatalf("denominator %v gave %v", d, got)
		}
	}
	if rate(1, 3) != 33.3 || rate(2, 1) != 200 {
		t.Fatal("rate precision or clipping")
	}
	for _, key := range []string{"salesRate", "strategicRate", "collectRate", "personalMean", "teamMean"} {
		if portalStats(dataSet{}, "year", december)[key] != 0.0 {
			t.Fatal(key)
		}
	}
	data := dataSet{
		"tgt_sales_targets":   {{"owner": "王", "dept": "一部", "productTargetWan": 100.0, "strategicTargetWan": 50.0}, {"owner": "方", "dept": "一部", "renewTargetWan": 50.0}},
		"com_sales_contracts": {{"owner": "王", "brand": "华为", "amount": 500000.0, "receivedAmount": 100000.0}},
	}
	out := portalStats(data, "year", december)
	if out["salesRate"] != 33.3 || out["strategicRate"] != 100.0 || out["collectRate"] != 20.0 || out["personalMean"] != 25.0 || out["teamMean"] != 33.3 || out["personalRankings"].([]rank)[0].Name != "王" {
		t.Fatal(out)
	}
	data["tgt_quarter_ratios"] = []fact{{"q4": 0.0}}
	if portalStats(data, "quarter", december)["salesRate"] != 0.0 {
		t.Fatal("zero quarterly goal")
	}
}

func TestMatrixFiveStates(t *testing.T) {
	a := Owner{OwnerID: "1", DeptID: "a"}
	b := Owner{OwnerID: "2", DeptID: "a"}
	rows := []dayRow{
		{Owner: a, Day: 1, Total: 2, Reviewed: 2, Details: `[{"id":"one","reviewStatus":"已批复"},{"id":"two","reviewStatus":"已批复"}]`},
		{Owner: a, Day: 2, Total: 3, Reviewed: 1, Following: 1, Details: `[{},{},{}]`},
		{Owner: a, Day: 3, Total: 1, Following: 1, Details: `[{}]`},
		{Owner: b},
	}
	out, err := assemble(december, december.AddDate(0, 1, 0), rows)
	if err != nil || len(out.Days) != 31 || len(out.Groups) != 1 || len(out.Groups[0].Members) != 2 {
		t.Fatal(err, out)
	}
	g := out.Groups[0]
	m := g.Members[0]
	if len(m.Cells) != 31 || g.Counts != (Counts{6, 3, 3}) || m.Counts != g.Counts || out.Counts != g.Counts || len(out.Reports) != 6 || !out.Reports[0].Reviewed {
		t.Fatal(g)
	}
	for i, state := range []string{"reviewed", "unreviewed", "following", "missing", "offday"} {
		if m.Cells[i].State != state {
			t.Errorf("day %d got %q", i+1, m.Cells[i].State)
		}
	}
	if g.Members[1].Cells[0].State != "missing" {
		t.Fatal("shared cells")
	}
	feb, _ := assemble(time.Date(2028, 2, 1, 0, 0, 0, 0, china), december, []dayRow{{Owner: a}})
	if len(feb.Days) != 29 || !feb.Days[0].Future || feb.Groups[0].Members[0].Cells[0].State == "missing" {
		t.Fatal("future leap month")
	}
}

func TestReviewAndReceipt(t *testing.T) {
	owner := &shared.AuthUser{ID: "a", IsAdmin: true}
	lead := &shared.AuthUser{ID: "b", IsDeptLead: true}
	peer := &shared.AuthUser{ID: "c"}
	r := &reviewRecord{OwnerID: owner.ID}
	if canReview(owner, "a") || canReview(peer, "a") || !canReview(lead, "a") {
		t.Fatal("review permissions")
	}
	if receipt(owner, r) != errPending || r.ReadByOwner {
		t.Fatal("unreviewed receipt")
	}
	r.ReviewStatus = "已批复"
	r.ReviewerID = "a"
	if receipt(owner, r) != errDenied {
		t.Fatal("self review")
	}
	r.ReviewerID = "b"
	if receipt(lead, r) != errDenied || receipt(peer, r) != errDenied || r.ReadByOwner {
		t.Fatal("foreign receipt")
	}
	if receipt(owner, r) != nil || !r.ReadByOwner || receipt(owner, r) != nil {
		t.Fatal("receipt not idempotent")
	}
}

func TestRoleBoundaries(t *testing.T) {
	data := dataSet{"sal_projects": {{"stageStayDays": 2.0}, {"stageStayDays": 3.0, "techApproved": true}, {"stageStayDays": 5.0}, {"stageStayDays": 6.0}}}
	p := presales(data, december)["preSalesStats"].(gin.H)
	if p["techOkRate"] != 25.0 || p["lt3Cnt"] != 1 || p["d3to5Cnt"] != 2 || p["gt5Cnt"] != 1 || p["slaPassRate"] != 75.0 {
		t.Fatal(p)
	}
	data["com_sales_contracts"] = []fact{
		{"dueDate": "2026-11-30", "amount": 50000.0, "receivedAmount": 20000.0, "accurate": true, "timely": false},
		{"dueDate": "2026-12-01", "amount": 20000.0, "businessType": "过单", "accurate": false, "timely": true},
		{"dueDate": "2026-12-08", "amount": 30000.0}, {"dueDate": "2026-12-09", "amount": 60000.0},
		{"dueDate": "2026-11-30", "amount": 80000.0, "status": "已完成"},
	}
	data["com_purchase_orders"] = []fact{{"dueDate": "2026-11-30", "amount": 10000.0}, {"dueDate": "2026-12-07", "amount": 40000.0, "paidAmount": 30000.0}}
	b := business(data, december)["bizStats"].(gin.H)
	if b["arOverdueCnt"] != 1 || b["arOverdueWan"] != 3.0 || b["arDueSoonCnt"] != 2 || b["arDueSoonWan"] != 5.0 || b["apDueSoonWan"] != 1.0 || b["apOverdueCnt"] != 1 || b["selfOwnedAccuracyRate"] != 100.0 || b["passThroughTimelyRate"] != 100.0 {
		t.Fatal(b)
	}
	for _, v := range []any{salesStats(nil), presales(nil, december), aftersales(nil), business(nil, december)} {
		if _, err := json.Marshal(v); err != nil {
			t.Fatal(err)
		}
	}
}

func TestExpenseTotals(t *testing.T) {
	a := Expense{Customer: "客户", Date: "2026-12-01", Amount: 999, Items: []ExpenseItem{{Category: "住宿", Amount: 10.1}, {Category: "交通", Amount: 1.02}}}
	if prepareExpense(&a, &shared.AuthUser{ID: "x"}) != nil || math.Abs(a.Amount-11.12) > 1e-8 || a.Items[1].AccountID != a.ID {
		t.Fatal(a)
	}
	a.Items[0].Amount = 0.001
	if prepareExpense(&a, &shared.AuthUser{}) == nil {
		t.Fatal("fractional cent")
	}
}

type testPerm struct {
	shared.PermissionEnforcer
	calls int
}

func (p *testPerm) ApplyDataScope(q *gorm.DB, u *shared.AuthUser, cols shared.ScopeColumns) *gorm.DB {
	p.calls++
	if u.IsAdmin {
		return q
	}
	if u.IsDeptLead {
		return q.Where(cols.OwnerCol+" IN (SELECT id FROM sys_users WHERE dept_id=? OR manager_id=?)", u.DeptID, u.ID)
	}
	return q.Where(cols.OwnerCol+"=?", u.ID)
}

type testAudit struct{ events int }

func (a *testAudit) Record(_ context.Context, _ *shared.AuthUser, module, action, id string, _ map[string]any, _ string) {
	if module == "synergy" && action == "daily-report.review" && id == "dr-1" {
		a.events++
	}
}

// 显式启用后，仅在专用库的事务内建隔离 schema，测试结束全部回滚。
func TestPostgresRoutes(t *testing.T) {
	if os.Getenv("SYNERGY_TEST_POSTGRES") != "1" {
		t.Skip("set SYNERGY_TEST_POSTGRES=1 for PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	tx := db.Begin()
	defer tx.Rollback()
	run := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := "be5_" + strings.TrimPrefix(newID("test"), "test-")
	run("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema)
	run(`CREATE TABLE sys_users(id text PRIMARY KEY, username text,name text,dept_id text,dept_name text,manager_id text,title text,status text DEFAULT 'active');
 CREATE TABLE sys_depts(id text PRIMARY KEY,name text,parent_id text,ancestors_path text);
 INSERT INTO sys_depts VALUES('sales','销售',NULL,'/'),('child','销售组','sales','/sales/'),('tech','技术',NULL,'/');
 INSERT INTO sys_users(id,username,name,dept_id,manager_id) VALUES
 ('wanghy','wanghy','王海洋','sales','chenzy'),('fangm','fangm','方明','sales','chenzy'),('chenzy','chenzy','陈志远','sales','admin'),
 ('new','new','新员工','child','chenzy'),('lijh','lijh','李嘉豪','tech','admin');`)
	sql, err := os.ReadFile("../../../migrations/005_synergy_portal_reports.sql")
	if err != nil {
		t.Fatal(err)
	}
	run(string(sql))
	run(string(sql))
	perm, audit := &testPerm{}, &testAudit{}
	m := NewModule(&shared.Deps{DB: tx, Perm: perm, Audit: audit})
	owner := &shared.AuthUser{ID: "wanghy", DeptID: "sales", Name: "王海洋", Department: "销售"}
	lead := &shared.AuthUser{ID: "chenzy", DeptID: "sales", Name: "陈志远", IsDeptLead: true}
	admin := &shared.AuthUser{ID: "admin", IsAdmin: true, Name: "向望俊"}
	user := owner
	router := gin.New()
	m.RegisterRoutes(router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, user) }))
	call := func(method, path, body string, status int) json.RawMessage {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1/synergy/"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		var result struct{ Data json.RawMessage }
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result.Data
	}
	matrix := func(filter string) Matrix {
		t.Helper()
		var out Matrix
		if err := json.Unmarshal(call("GET", "daily-reports/matrix?month=2026-12"+filter, "", 200), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	out := matrix("")
	if perm.calls != 1 || len(out.Groups) != 1 || len(out.Groups[0].Members) != 1 || out.Groups[0].Members[0].Cells[22].Total != 2 {
		t.Fatal("self scope", out.Counts)
	}
	if len(matrix("&owner=fangm").Groups) != 0 {
		t.Fatal("peer visible")
	}
	call("POST", "daily-reports/dr-1/review", `{"comment":"ok"}`, 403)
	call("POST", "daily-reports/dr-1/read-receipt", "", 400)
	call("PATCH", "daily-reports/dr-2/status", `{"status":"已闭环"}`, 403)
	user = lead
	out = matrix("")
	if len(out.Groups) != 2 || out.Groups[1].Members[0].ID != "new" {
		t.Fatal("team", out.Counts)
	}
	call("POST", "daily-reports/dr-4/review", `{"comment":"ok"}`, 403)
	call("POST", "daily-reports/dr-5b/review", `{"comment":"ok"}`, 403)
	for range 2 {
		call("POST", "daily-reports/dr-1/review", `{"comment":"ok"}`, 200)
	}
	if audit.events != 1 {
		t.Fatal("audit count", audit.events)
	}
	call("POST", "daily-reports/dr-1/read-receipt", "", 403)
	user = owner
	read := func() bool {
		for _, r := range matrix("").Reports {
			if r.ID == "dr-1" && r.Reviewed && r.ReviewerID == "chenzy" {
				return r.ReadByOwner
			}
		}
		t.Fatal("missing review")
		return false
	}
	if read() {
		t.Fatal("already read")
	}
	call("POST", "daily-reports/dr-1/read-receipt", "", 200)
	if !read() {
		t.Fatal("not read")
	}
	call("PATCH", "daily-reports/dr-1/status", `{"status":"已闭环"}`, 200)
	call("POST", "daily-reports", `{"date":"2026-11-01","workType":"客户拜访","workMode":"现场上门","plan":"走访"}`, 200)
	in := ReportInput{Date: "2026-11-01", Plan: "拜访", WorkMode: "现场上门"}
	first, err := m.UpsertFromProjectPlan(context.Background(), owner, "project", in)
	if err != nil {
		t.Fatal(err)
	}
	in.Plan = "走访新厂"
	if id, err := m.UpsertFromProjectPlan(context.Background(), owner, "project", in); err != nil || id != first {
		t.Fatal(id, err)
	}
	if days, err := m.CountOnsiteDays(owner.ID, "2026-11"); days != 1 || err != nil {
		t.Fatal(days, err)
	}
	for path, body := range map[string]string{"expenses": `{"date":"2026-12-01","customer":"华强","category":"交通","amount":1.2}`, "work-plans": `{"title":"年度回访","targetMonth":"2026-12","createdAt":"2026-12-01"}`, "trainings": `{"date":"2026-12-03","topic":"培训","type":"业务","attendees":"15人"}`} {
		call("POST", path, body, 200)
		got := call("GET", path, "", 200)
		if !strings.Contains(string(got), "wanghy") || path == "expenses" && !strings.Contains(string(got), `"items":[{`) {
			t.Fatalf("%s %s", path, got)
		}
	}
	call("POST", "articles/art-01/read", "", 200)
	call("POST", "articles/art-01/read", "", 200)
	articles := func() []Article {
		var a []Article
		if err := json.Unmarshal(call("GET", "articles", "", 200), &a); err != nil {
			t.Fatal(err)
		}
		return a
	}
	if a := articles()[0]; a.Unread || a.Views != 287 {
		t.Fatal(a)
	}
	user = admin
	if !articles()[0].Unread {
		t.Fatal("receipt leak")
	}
	call("POST", "articles", `{"category":"知识库","title":"培训","content":"流程"}`, 200)
	if all := matrix(""); all.Total != 81 || all.Reviewed != 49 || all.Pending != 32 || len(all.Groups) < 5 {
		t.Fatal("admin", all.Counts)
	}
	run(`CREATE TABLE tgt_sales_targets(owner_id text,owner_name text,dept_name text,year int,product_target_wan numeric);
 INSERT INTO tgt_sales_targets VALUES('wanghy','王海洋','销售',extract(year from current_date),100);
 CREATE TABLE com_sales_contracts(owner_id text,date date,amount numeric,received_amount numeric,brand text);
 INSERT INTO com_sales_contracts VALUES('wanghy',current_date,500000,250000,'华为'),('wanghy',current_date-interval '1 year',1000000,0,'华为');`)
	if res := string(call("GET", "portal/overview?period=year", "", 200)); !strings.Contains(res, `"salesRate":50`) || !strings.Contains(res, `"collectRate":50`) {
		t.Fatal("portal metrics", res[:min(len(res), 150)])
	}
	for _, role := range []string{"sales", "presales", "business", "aftersales"} {
		call("GET", "dashboards/"+role, "", 200)
	}
	user = owner
	run(`CREATE TABLE sal_projects(id text,owner_id text,stage text,stage_stay_days int,tech_approved boolean,expected_amount numeric,expected_sign_date date);
 INSERT INTO sal_projects VALUES('p1','wanghy','合同签约',2,true,400000,current_date),('p2','fangm','合同签约',9,false,800000,current_date);`)
	if s := string(call("GET", "dashboards/presales", "", 200)); !strings.Contains(s, `"lt3Cnt":1`) || !strings.Contains(s, `"gt5Cnt":0`) || !strings.Contains(s, `"techOkRate":100`) {
		t.Fatal(s)
	}
	run("ALTER TABLE com_sales_contracts RENAME TO offline_sales")
	if s := string(call("GET", "portal/overview?period=year", "", 200)); !strings.Contains(s, `"salesRate":120`) || !strings.Contains(s, `"degradedFromProjects":true`) {
		t.Fatal("missing project fallback")
	}
	call("GET", "dashboards/invalid", "", 400)
	call("GET", "daily-reports/matrix?month=bad", "", 400)
}
