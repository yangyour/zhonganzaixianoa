package synergy

import (
	"context"
	"encoding/json"
	"math"
	"net/http/httptest"
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/workflow"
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
		{Owner: a, Day: 1, Total: 2, Reviewed: 2, Details: []DailyReport{{ID: "one", ReviewStatus: "已批复"}, {ID: "two", ReviewStatus: "已批复"}}},
		{Owner: a, Day: 2, Total: 3, Reviewed: 1, Following: 1, Details: []DailyReport{{}, {}, {}}},
		{Owner: a, Day: 3, Total: 1, Following: 1, Details: []DailyReport{{}}},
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

func (p *testPerm) HasAction(_ context.Context, u *shared.AuthUser, resource, action string) bool {
	return u.IsAdmin || (u.IsDeptLead && resource == "synergy" && action == "publish")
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
	for _, file := range []string{"004_workflow_engine.sql", "022_synergy_records.sql", "022_synergy_records.sql"} {
		raw, err := os.ReadFile("../../../migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		run(string(raw))
	}
	perm, audit := &testPerm{}, &testAudit{}
	deps := &shared.Deps{DB: tx, Perm: perm, Audit: audit}
	m := NewModule(deps)
	owner := &shared.AuthUser{ID: "wanghy", DeptID: "sales", Name: "王海洋", Department: "销售"}
	lead := &shared.AuthUser{ID: "chenzy", DeptID: "sales", Name: "陈志远", IsDeptLead: true}
	admin := &shared.AuthUser{ID: "admin", IsAdmin: true, Name: "向望俊"}
	user := owner
	router := gin.New()
	group := router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, user) })
	m.RegisterRoutes(group)
	workflow.NewModule(deps).RegisterRoutes(group)
	var replayKey string
	call := func(method, path, body string, status int) json.RawMessage {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1/synergy/"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", replayKey)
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
	firstRead := call("POST", "daily-reports/dr-1/read-receipt", "", 200)
	if string(firstRead) != string(call("POST", "daily-reports/dr-1/read-receipt", "", 200)) {
		t.Fatal("receipt timestamp changed")
	}
	call("DELETE", "daily-reports/dr-1", "", 403)
	call("PUT", "daily-reports/dr-1", `{"plan":"覆盖批复"}`, 403)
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
	if days, err := m.CountOnsiteDays(owner.ID, "2026-11"); days != 0 || err != nil {
		t.Fatal("open visit counted", days, err)
	}
	call("PATCH", "daily-reports/"+first+"/status", `{"status":"已完成"}`, 200)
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
	record := func(method, path, body string) map[string]any {
		t.Helper()
		var result map[string]any
		if err := json.Unmarshal(call(method, path, body, 200), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	report := record("POST", "daily-reports", `{"date":"2026-11-02","workType":"项目交付","workMode":"驻场实施","plan":"现场","status":"已闭环"}`)
	reportPath := "daily-reports/" + report["id"].(string)
	if get := record("GET", reportPath, ""); get["workMode"] != "驻场实施" || get["day"] != 2.0 {
		t.Fatal(get)
	}
	if days, err := m.CountOnsiteDays(owner.ID, "2026-11"); err != nil || days != 2 {
		t.Fatal(days, err)
	}
	if r := record("PUT", reportPath, `{"date":"2026-12-01","workMode":"远程会议","result":"完成"}`); r["workMode"] != "远程会议" || r["day"] != 1.0 {
		t.Fatal(r)
	}
	found := false
	for _, r := range matrix("").Reports {
		if r.ID == report["id"] && r.WorkMode == "远程会议" {
			found = true
		}
	}
	if !found {
		t.Fatal("reported mode lost")
	}
	user = lead
	call("DELETE", reportPath, "", 403)
	user = owner
	call("DELETE", reportPath, "", 200)
	call("GET", reportPath, "", 404)
	call("DELETE", "daily-reports/"+first, "", 403)
	for _, tc := range []struct{ resource, body, change, key, value string }{
		{"work-plans", `{"title":"回访","targetMonth":"2026-11"}`, `{"ownerId":"fake","progress":100}`, "status", "已完成"},
		{"trainings", `{"date":"2026-12-21","topic":"培训","type":"业务"}`, `{"id":"fake","topic":"跟进"}`, "topic", "跟进"},
	} {
		path := tc.resource + "/" + record("POST", tc.resource, tc.body)["id"].(string)
		user = lead
		call("PUT", path, tc.change, 403)
		user = owner
		record("PUT", path, tc.change)
		if row := record("GET", path, ""); row[tc.key] != tc.value || row["ownerId"] != owner.ID {
			t.Fatal(row)
		}
		call("DELETE", path, "", 200)
		call("GET", path, "", 404)
	}

	claim := record("POST", "expenses", `{"date":"2026-12-21","customer":"客户","items":[{"category":"交通","amount":10.10},{"category":"餐费","amount":11.02}]}`)
	path := "expenses/" + claim["id"].(string)
	original := claim["workflowId"].(string)
	assertStatus := func(id, status string) {
		t.Helper()
		var n int64
		if err := tx.Table("wf_instances").Where("id=? AND status=?", id, status).Count(&n).Error; err != nil || n != 1 {
			t.Fatalf("workflow %s: want %s, %v", id, status, err)
		}
	}
	assertStatus(original, "RUNNING")
	user = lead
	call("DELETE", path, "", 403)
	user = owner
	call("PUT", path, `{"amount":99}`, 400)
	assertStatus(original, "RUNNING")
	edited := record("PUT", path, `{"remark":"更新明细说明"}`)
	next := edited["workflowId"].(string)
	if len(edited["items"].([]any)) != 2 || edited["amount"] != 21.12 || next == original {
		t.Fatal(edited)
	}
	assertStatus(original, "WITHDRAWN")
	assertStatus(next, "RUNNING")
	if got := record("GET", path, ""); got["workflowId"] != next || got["status"] != "审批中" {
		t.Fatal(got)
	}
	call("DELETE", path, "", 200)
	assertStatus(next, "WITHDRAWN")
	call("GET", path, "", 404)
	var remaining int64
	if err := tx.Table("syn_expense_items").Where("account_id=?", claim["id"]).Count(&remaining).Error; err != nil || remaining != 0 {
		t.Fatal(remaining, err)
	}
	approved := record("POST", "expenses", `{"date":"2026-12-22","customer":"项目","category":"交通","amount":12.34}`)
	user = admin
	w := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/api/v1/workflows/tasks/"+approved["workflowId"].(string)+"/action", strings.NewReader(`{"action":"forceComplete"}`))
	router.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	user = owner
	approvedPath := "expenses/" + approved["id"].(string)
	if got := record("GET", approvedPath, ""); got["status"] != "已审批" {
		t.Fatal(got)
	}
	call("PUT", approvedPath, `{"amount":200}`, 403)
	call("DELETE", approvedPath, "", 403)
	article := `{"category":"知识库","title":"培训通知","content":"培训内容","author":"其他人"}`
	call("POST", "articles", article, 403)
	user = lead
	ap := "articles/" + record("POST", "articles", article)["id"].(string)
	if got := record("PUT", ap, `{"title":"改期","author":"其他人"}`); got["author"] != lead.Name || got["title"] != "改期" {
		t.Fatal(got)
	}
	user = owner
	call("DELETE", ap, "", 403)
	call("POST", ap+"/read", "", 200)
	user = admin
	call("PUT", ap, `{"targetAudience":"技术/财务"}`, 200)
	user = owner
	call("GET", ap, "", 404)
	call("POST", ap+"/read", "", 404)
	if strings.Contains(string(call("GET", "articles?keyword=改期", "", 200)), "改期") {
		t.Fatal("restricted article in list")
	}
	user = &shared.AuthUser{ID: "lijh", DeptID: "tech"}
	call("GET", ap, "", 200)
	run("CREATE TABLE sys_roles(id text PRIMARY KEY,name text); INSERT INTO sys_roles VALUES('finance','财务主管')")
	user = &shared.AuthUser{ID: "wanghy", RoleIDs: []string{"finance"}}
	call("GET", ap, "", 200)
	user = admin
	call("PUT", ap, `{"targetAudience":"管理层"}`, 200)
	user = owner
	call("GET", ap, "", 404)
	user = lead
	call("GET", ap, "", 200)
	call("DELETE", ap, "", 200)
	call("GET", ap, "", 404)
	user = owner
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
	run(`ALTER TABLE com_sales_contracts ADD COLUMN erp_synced boolean NOT NULL DEFAULT false,
        ADD COLUMN finance_synced boolean NOT NULL DEFAULT true, ADD COLUMN sealed boolean NOT NULL DEFAULT true;
        INSERT INTO com_sales_contracts(owner_id,date,amount,received_amount,brand,erp_synced) VALUES('fangm',current_date,700000,500000,'华为',true);
        CREATE TABLE crm_customers(id text PRIMARY KEY,owner_id text,name text);
        INSERT INTO crm_customers VALUES('mine','wanghy','本人'),('other','fangm','他人');
        CREATE TABLE srv_tickets_400(id text PRIMARY KEY,customer_id text,status text,created_at timestamptz);
        INSERT INTO srv_tickets_400 VALUES('a','mine','处理中',now()),('b','mine','待受理',now()),('c','other','待受理',now());
        CREATE TABLE srv_msp_synced_tickets(id text PRIMARY KEY,customer_id text,status text,synced_at timestamptz);
        INSERT INTO srv_msp_synced_tickets VALUES('x','mine','已闭环',now()),('y','other','待响应',now()),('z','mine','待响应',now()-interval '1 year');`)
	if stats := record("GET", "dashboards/business", "")["bizStats"].(map[string]any); stats["erpSyncPct"] != 0.0 || stats["salesTotal"] != 1.0 {
		t.Fatal(stats)
	}
	run("UPDATE com_sales_contracts SET erp_synced=true WHERE owner_id='wanghy'")
	if stats := record("GET", "dashboards/business", "")["bizStats"].(map[string]any); stats["erpSyncPct"] != 100.0 {
		t.Fatal(stats)
	}
	if got := record("GET", "dashboards/aftersales", ""); got["mspTotal"] != 1.0 || got["activeMsp"] != 0.0 || got["slaRate"] != 66.7 || got["active400"] != 2.0 {
		t.Fatal(got)
	}
	if got := record("GET", "dashboards/aftersales?owner=fangm", ""); got["mspTotal"] != 0.0 || got["active400"] != 0.0 {
		t.Fatal(got)
	}
	run(`ALTER TABLE srv_tickets_400 ADD COLUMN assignee_id text;
        UPDATE srv_tickets_400 SET assignee_id=CASE WHEN id='b' THEN 'wanghy' ELSE 'lijh' END;
        ALTER TABLE srv_msp_synced_tickets ADD COLUMN engineer_name text DEFAULT '李嘉豪';`)
	for _, filter := range []string{"lijh", "李嘉豪"} {
		got := record("GET", "dashboards/aftersales?owner="+filter, "")
		if got["active400"] != 1.0 || got["mspTotal"] != 1.0 || len(got["scopedCustomers"].([]any)) != 0 {
			t.Fatal("assigned tickets within customer scope", got)
		}
	}
	if got := record("GET", "dashboards/aftersales?owner=wanghy", ""); got["active400"] != 1.0 || got["mspTotal"] != 0.0 {
		t.Fatal("other engineers included", got)
	}
	if got := record("GET", "portal/overview", ""); got["salesRate"] != 50.0 {
		t.Fatal(got)
	}
	run(`ALTER TABLE com_sales_contracts ADD COLUMN id text, ADD COLUMN status text DEFAULT '履约中', ADD COLUMN contract_mode text DEFAULT '自产';
UPDATE com_sales_contracts SET id='c1' WHERE owner_id='wanghy' AND date=current_date;
INSERT INTO com_sales_contracts(id,owner_id,date,status,amount,sealed,contract_mode) VALUES('c2','wanghy',current_date,'审批中',800000,false,'过单');
UPDATE wf_instances SET related_biz_id='c1',related_biz_type='salesContract',status='APPROVED',sla_deadline=now()+interval '1 day',updated_at=now()
WHERE id='demo-XSHT-202612-0194';`)
	if got := record("GET", "portal/overview", ""); got["salesRate"] != 50.0 {
		t.Fatal("pending counted as signed")
	}
	if stats := record("GET", "dashboards/business", "")["bizStats"].(map[string]any); stats["selfOwnedTimelyRate"] != 100.0 || stats["selfOwnedAccuracyRate"] != 100.0 || stats["passThroughCount"] != 1.0 {
		t.Fatal(stats)
	}
	run(`ALTER TABLE com_sales_contracts ADD COLUMN due_date date;
    UPDATE com_sales_contracts SET due_date=current_date WHERE id='c1';
    UPDATE com_sales_contracts SET id='old' WHERE date<current_date;
    UPDATE com_sales_contracts SET id='peer' WHERE owner_id='fangm';
    CREATE TABLE com_purchase_orders(id text,contract_id text,created_at timestamptz,total_amount numeric,paid_amount numeric,status text);
    INSERT INTO com_purchase_orders VALUES ('a','c1',now(),20000,10000,'待入库'),('b','c1',now()-interval '1 year',10000,0,'待入库'),
    ('c','old',now(),10000,0,'待入库'),('d','peer',now(),10000,0,'待入库');`)
	if stats := record("GET", "dashboards/business?period=month", "")["bizStats"].(map[string]any); stats["purchaseTotal"] != 2.0 || stats["apDueSoonCnt"] != 0.0 || stats["apUndatedCnt"] != 2.0 {
		t.Fatal("purchase scope, period or due date", stats)
	}
	t.Run("AP balances and Shanghai date boundaries", func(t *testing.T) {
		run(`ALTER TABLE com_purchase_orders ADD COLUMN due_date date;
            UPDATE com_purchase_orders SET due_date=(now() AT TIME ZONE 'Asia/Shanghai')::date+
              CASE id WHEN 'a' THEN 0 WHEN 'b' THEN -1 WHEN 'd' THEN 1 END;
            INSERT INTO com_purchase_orders VALUES
                ('partial','old',now()-interval '1 year',427.33,27.32,'已出库',(now() AT TIME ZONE 'Asia/Shanghai')::date+7),
                ('later','c1',now(),100000,0,'待入库',(now() AT TIME ZONE 'Asia/Shanghai')::date+8),
                ('paid','c1',now(),100,100,'已出库',(now() AT TIME ZONE 'Asia/Shanghai')::date-7),
                ('pending','c1',now(),1050,0,'待审批',(now() AT TIME ZONE 'Asia/Shanghai')::date-7),
                ('cancel','c1',now(),1050,0,'已撤回',(now() AT TIME ZONE 'Asia/Shanghai')::date-7),
                ('reject','c1',now(),1050,0,'已驳回',(now() AT TIME ZONE 'Asia/Shanghai')::date-7);`)
		const path = "dashboards/business?period=month"
		if stats := record("GET", path, "")["bizStats"].(map[string]any); stats["apDueSoonCnt"] != 2.0 || stats["apOverdueCnt"] != 1.0 || stats["apDueSoonWan"] != nil || stats["apUndatedCnt"] != 1.0 {
			t.Fatal("restricted AP", stats)
		}
		user = admin
		defer func() { user = owner }()
		if stats := record("GET", path+"&owner=wanghy", "")["bizStats"].(map[string]any); stats["apDueSoonCnt"] != 2.0 || stats["apDueSoonWan"] != 1.040001 || stats["apOverdueWan"] != 1.0 || stats["apOverdueCnt"] != 1.0 || stats["apUndatedCnt"] != 1.0 {
			t.Fatal("owner AP", stats)
		}
		if stats := record("GET", path+"&owner=fangm", "")["bizStats"].(map[string]any); stats["apDueSoonCnt"] != 1.0 || stats["apDueSoonWan"] != 1.0 || stats["apOverdueCnt"] != 0.0 {
			t.Fatal("peer AP", stats)
		}
	})
	run(`UPDATE tgt_sales_targets SET year=year-1`)
	if got := record("GET", "portal/overview", ""); got["salesRate"] != 0.0 {
		t.Fatal("previous year's target reused")
	}
	run(`UPDATE tgt_sales_targets SET year=year+1;
ALTER TABLE sal_projects DROP COLUMN tech_approved,ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN pre_sales_owner_id text DEFAULT 'lijh';
CREATE TABLE sal_project_analyses(project_id text,elements_json jsonb);
CREATE TABLE sal_project_attachments(id text,project_id text,file_name text,uploaded_at timestamptz DEFAULT now());
INSERT INTO sal_project_attachments(id,project_id,file_name) VALUES('a','p1','合同.pdf'),('b','p2','方案.pdf');`)
	pre := func() map[string]any {
		return record("GET", "dashboards/presales", "")["preSalesStats"].(map[string]any)
	}
	if stats := pre(); stats["techOkCount"] != 0.0 || stats["proposalCount"] != 0.0 {
		t.Fatal("stage or unrelated attachment counted")
	}
	run(`INSERT INTO sal_project_analyses VALUES('p1','{"an-tech":{"achieved":true}}');
INSERT INTO sal_project_attachments(id,project_id,file_name) VALUES('c','p1','Proposal.pdf');`)
	if stats := pre(); stats["techOkCount"] != 1.0 || stats["proposalCount"] != 1.0 {
		t.Fatal("proposal or recognition missing")
	}
	if got := record("GET", "dashboards/sales", "")["newProjectRankings"].([]any); len(got) != 1 || got[0].(map[string]any)["id"] != "wanghy" {
		t.Fatal("ranking scope")
	}
	deps.Features = portalFeatures{renewal: true}
	reminders := func() []any { return record("GET", "portal/overview", "")["renewalReminders"].([]any) }
	user = admin
	if len(reminders()) != 0 {
		t.Fatal("missing renewal table")
	}
	run(`CREATE TABLE op_renewal_projects(id text,renewal_no text,owner_id text,customer_name text,vendor_brand text,stage text,service_end date,estimated_amount numeric);
INSERT INTO op_renewal_projects VALUES('a','1','admin','甲','品牌','待跟进',current_date+1,100),('b','2','admin','乙','品牌','待跟进',current_date,200),
('c','3','wanghy','丙','品牌','待跟进',current_date,300),('d','4','admin','丁','品牌','已签约',current_date,400);`)
	if rows := reminders(); len(rows) != 2 || len(rows[0].(map[string]any)) != 5 || rows[0].(map[string]any)["id"] != "b" {
		t.Fatal("renewal scope or fields")
	}
	deps.Features = portalFeatures{}
	if len(reminders()) != 0 {
		t.Fatal("disabled reminders")
	}
	user = owner
	deps.Features = portalFeatures{renewal: true}
	if len(reminders()) != 0 {
		t.Fatal("unauthorized reminders")
	}
	deps.Features = nil
	run(`CREATE TABLE del_pmp_orders(id text,owner_id text,order_type text,pmp_stage text,created_at timestamptz);
INSERT INTO del_pmp_orders VALUES('t','wanghy','POC_TEST','完成',now()),('d','wanghy','DELIVERY','执行',now());`)
	if r := record("GET", "dashboards/aftersales", ""); r["deliveryTotal"] != 1.0 || r["activeDeliveries"] != 1.0 {
		t.Fatal("POC included in delivery")
	}
	run("ALTER TABLE com_sales_contracts RENAME TO offline_sales")
	if s := string(call("GET", "portal/overview?period=year", "", 200)); !strings.Contains(s, `"salesRate":40`) || !strings.Contains(s, `"degradedFromProjects":true`) {
		t.Fatal("missing project fallback")
	}
	call("GET", "dashboards/invalid", "", 400)
	call("GET", "daily-reports/matrix?month=bad", "", 400)
	t.Run("expense retry and withdrawal", func(t *testing.T) {
		user = owner
		replayKey = "expense-retry"
		defer func() { replayKey = "" }()
		const body = `{"date":"2026-12-11","customer":"隔离客户","category":"交通费","amount":116.5,"remark":"往返"}`
		var a, b Expense
		if json.Unmarshal(call("POST", "expenses", body, 200), &a) != nil || json.Unmarshal(call("POST", "expenses", body, 200), &b) != nil || a.ID == "" || a.ID != b.ID || a.WorkflowID == "" || a.WorkflowID != b.WorkflowID {
			t.Fatal("expense replay")
		}
		call("POST", "expenses", strings.Replace(body, "116.5", "118.5", 1), 409)
		var n int64
		if err := tx.Table("syn_expense_accounts").Where("customer='隔离客户'").Count(&n).Error; err != nil || n != 1 {
			t.Fatal("duplicate expense", err, n)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("POST", "/api/v1/workflows/tasks/"+a.WorkflowID+"/action", strings.NewReader(`{"action":"withdraw"}`)))
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		if json.Unmarshal(call("POST", "expenses", body, 200), &b) != nil || b.Status != "已撤回" || b.WorkflowID != a.WorkflowID {
			t.Fatal("withdrawal replay", b)
		}
	})
	t.Run("plan and report scope", func(t *testing.T) {
		run(`UPDATE sys_depts SET ancestors_path='/0/sales/' WHERE id='sales';
            INSERT INTO sys_users(id,name,dept_id,manager_id) VALUES ('peerlead','同级主管','sales','admin');
            INSERT INTO syn_work_plans(id,owner_id,owner_name,dept_id,dept_name,title,date) VALUES
            ('peerplan','peerlead','同级主管','sales','销售','平级计划','2026-11-15'),
            ('teamplan','new','新员工','child','销售组','下级计划','2026-11-30');`)
		user = lead
		if len(matrix("&owner=peerlead").Groups) != 0 {
			t.Fatal("unrelated leader visible")
		}
		call("GET", "work-plans/peerplan", "", 404)
		call("GET", "work-plans/teamplan", "", 200)
		call("GET", "work-plans?month=invalid", "", 400)
		user = owner
		call("GET", "work-plans/teamplan", "", 404)
		if rows := string(call("GET", "work-plans?month=2026-11", "", 200)); strings.Contains(rows, "teamplan") || strings.Contains(rows, "peerplan") {
			t.Fatal("plan list leaked")
		}
		run(`INSERT INTO syn_daily_reports(id,owner_id,owner_name,dept_id,dept_name,report_date,report_month,work_type,work_mode,status,plan_content)
            SELECT 'visit'||d,'wanghy','王海洋','sales','销售',date '2027-01-01','2027-01','拜访','现场上门','已闭环','走访' FROM generate_series(1,2) d;`)
		if days, err := m.CountOnsiteDays(owner.ID, "2027-01"); days != 1 || err != nil {
			t.Fatal("day dedup", days, err)
		}
	})
	t.Run("50 members x 31 days", func(t *testing.T) {
		user = lead
		run(`INSERT INTO sys_depts VALUES('bench','矩阵组','sales','/sales/');
        INSERT INTO sys_users(id,name,dept_id,manager_id) SELECT 'member'||n,'成员'||n,'bench','chenzy' FROM generate_series(1,50) n;
        INSERT INTO syn_daily_reports(id,owner_id,owner_name,dept_id,dept_name,report_date,report_month,work_type,work_mode,status,plan_content)
        SELECT u.id||'-'||d,u.id,u.name,'bench','矩阵组',date '2026-12-01'+d,'2026-12','客户拜访','现场上门','已闭环','本日走访' FROM sys_users u CROSS JOIN generate_series(0,30) d WHERE u.dept_id='bench';`)
		if got := matrix("&dept=bench"); len(got.Groups) != 1 || len(got.Groups[0].Members) != 50 || got.Total != 1550 || len(got.Reports) != 1550 {
			t.Fatal("matrix shape", got.Total)
		}
		if os.Getenv("SYNERGY_MATRIX_TIMING") == "1" {
			times := make([]time.Duration, 100)
			for i := range times {
				req := httptest.NewRequest("GET", "/api/v1/synergy/daily-reports/matrix?month=2026-12&dept=bench", nil)
				w := httptest.NewRecorder()
				start := time.Now()
				router.ServeHTTP(w, req)
				times[i] = time.Since(start)
				if w.Code != 200 {
					t.Fatal("handler", w.Code)
				}
			}
			sort.Slice(times, func(i, j int) bool { return times[i] < times[j] })
			t.Logf("50x31 handler median=%v P99=%v", times[49], times[98])
		}
	})
	t.Run("live role scope and menu restrictions", func(t *testing.T) {
		seed, err := os.ReadFile("../../../migrations/002_edition_rbac.sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(seed))
		run(`CREATE VIEW sys_org_depts AS SELECT * FROM sys_depts;
            UPDATE sys_users SET name='王海洋' WHERE id='fangm';
            UPDATE sys_role_permissions SET denied_menu_keys='["workReportDashboard","salesPersonalPortal","lx_expense_account"]' WHERE role_id='role:presales';
            ALTER TABLE sal_projects ADD COLUMN collaborators jsonb DEFAULT '[]';
            UPDATE sal_projects SET pre_sales_owner_id='',collaborators='["lijh"]' WHERE id='p1';
            UPDATE sal_projects SET pre_sales_owner_id='' WHERE id='p2';`)
		if _, err := rbac.NewModule(deps); err != nil {
			t.Fatal(err)
		}
		router = gin.New()
		m.RegisterRoutes(router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, user) }))
		user = &shared.AuthUser{ID: "wanghy", RoleIDs: []string{"role:sales"}}
		if got := matrix(""); len(got.Groups) != 1 || len(got.Groups[0].Members) != 1 || got.Groups[0].Members[0].ID != "wanghy" {
			t.Fatal("peer with same name")
		}
		user = &shared.AuthUser{ID: "chenzy", DeptID: "sales", IsDeptLead: true, RoleIDs: []string{"role:director"}}
		if got := matrix("&owner=fangm"); len(got.Groups) != 1 || len(got.Groups[0].Members) != 1 || got.Groups[0].Members[0].ID != "fangm" {
			t.Fatal("direct report by ID")
		}
		if got := matrix("&owner=peerlead"); len(got.Groups) != 0 {
			t.Fatal("peer manager")
		}
		user = &shared.AuthUser{ID: "lijh", RoleIDs: []string{"role:presales"}}
		call("GET", "daily-reports/matrix?month=2026-12", "", 403)
		call("GET", "expenses", "", 403)
		call("POST", "expenses", "{}", 403)
		call("GET", "dashboards/sales", "", 403)
		if got := record("GET", "dashboards/presales", ""); got["projectCount"] != 1.0 {
			t.Fatal("presales related projects", got)
		}
		run(`UPDATE sys_edition_config SET enabled_features=jsonb_set(enabled_features,'{sales.projects}','false')`)
		if got := record("GET", "dashboards/presales", ""); got["projectCount"] != 0.0 {
			t.Fatal("disabled project", got)
		}
	})
}

type portalFeatures struct {
	shared.FeatureChecker
	renewal bool
}

func (g portalFeatures) IsEnabled(_ context.Context, key string) bool {
	return key != "operation.renewal" || g.renewal
}
