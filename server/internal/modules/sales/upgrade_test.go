package sales

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func TestUpgradeWeeklyChanges(t *testing.T) {
	if !validWeek("2020-W53") || validWeek("2021-W53") || validWeek("2026-W00") || weekKey(time.Date(2021, 1, 1, 0, 0, 0, 0, businessZone)) != "2020-W53" {
		t.Fatal("invalid ISO week")
	}
	items := []weeklyItem{
		{CurrentStage: "1-1"},
		{CurrentStage: "3-2", PreviousStage: "2-2", ExpectedSignDate: "2027-01-01", PreviousSignDate: "2026-12-30", ExpectedAmount: 101, PreviousAmount: 102},
		{CurrentStage: "4-1", PreviousStage: "3-3"}, {CurrentStage: "lost", PreviousStage: "1-1"},
		{CurrentStage: "lost", PreviousStage: "lost"}, {CurrentStage: "4-1"}, {CurrentStage: "1-1", PreviousStage: "2-2"},
	}
	changes := weeklyChanges(items, true)
	for k, v := range changes {
		if len(v) != 1 {
			t.Fatal(k, v)
		}
	}
	if changes["shrunkAmounts"][0].AmountDelta != "-0.01" || changes["slippedSignDates"][0].SlipDays != 2 {
		t.Fatal(changes)
	}
	masked := weeklyChanges(items, false)
	if len(masked["shrunkAmounts"]) != 0 || masked["stageAdvanced"][0].PreviousAmount != 0 || masked["stageAdvanced"][0].AmountDelta != "" {
		t.Fatal(masked)
	}
}

func TestUpgradeCollision(t *testing.T) {
	root := companyRoot("广东省深圳市中安（集团）股份有限公司")
	if root != "中安" || collisionReason(root, "", "中安科技有限公司", "") != "companyName" || collisionReason(root, "914401", "不同企业", "914401abc") != "creditCode" || collisionReason("", "", "集团", "") != "" {
		t.Fatal(root)
	}
}

func TestUpgradeDepositStatus(t *testing.T) {
	d := bidDeposit{Amount: 123, ExpectedRefundDate: "2026-12-25"}
	if d.statusAt("2026-12-25") != "已缴纳" || d.statusAt("2026-12-26") != "overdue_refund" {
		t.Fatal(d)
	}
	d.RefundedAmount = 1
	if d.statusAt("2026-12-25") != "部分退还" || d.statusAt("2026-12-26") != "overdue_refund" {
		t.Fatal(d)
	}
	d.RefundedAmount = d.Amount
	if d.statusAt("2026-12-26") != "已全额退还" {
		t.Fatal(d)
	}
}

func TestUpgradeSalesPostgres(t *testing.T) {
	db := salesDB(t)
	run := func(q string) {
		t.Helper()
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, file := range []string{"005_synergy_portal_reports", "058_pricing_anchor_expense_bidding", "058_pricing_anchor_expense_bidding"} {
		data, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(data))
	}
	deps := &shared.Deps{DB: db}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}
	u := &shared.AuthUser{ID: "owner", IsAdmin: true, DataScope: shared.ScopeSelfOnly}
	r := gin.New()
	RegisterRoutes(r.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) }), deps)
	call := func(method, path, body string, code int, want ...string) string {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		if w.Code != code {
			t.Fatal(path, w.Code, w.Body.String())
		}
		for _, part := range want {
			if !strings.Contains(w.Body.String(), part) {
				t.Fatal(path, part, w.Body.String())
			}
		}
		return w.Body.String()
	}
	run(`INSERT INTO crm_customers(id,code,name,normalized_name,credit_code,owner_id) VALUES('p2','p2','深圳市中安股份有限公司','中安','914401XXXXXXXXXXXX','owner');
 INSERT INTO sal_leads(id,lead_no,title,customer_id,customer_name,source) VALUES('p2','p2','线索','p2','中安集团','渠道');
 INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,expected_sign_date,risk_type)
 VALUES('p2','p2','项目','p2','中安集团','owner','销售','d','部门',100.01,current_date,'无')`)
	call("POST", "/sales/leads/collision-check", `{"companyName":"中安有限公司"}`, 200, `"type":"lead"`, `"type":"customer"`, `"type":"project"`)
	call("GET", "/sales/projects/p2/bidding", "", 200, `"authLetters":[]`)
	call("PUT", "/sales/projects/p2/bidding", `{"tenderNo":"T2","signupDeadline":"2026-11-01","bidOpenAt":"2026-11-02","authLetters":[{"brand":"A"}]}`, 200, `"brand":"A"`)
	call("GET", "/sales/projects/p2/bidding", "", 200, `"tenderNo":"T2"`, "2026-11-02")
	const deposits = "/finance/bid-deposits"
	body := call("POST", deposits, `{"projectId":"p2","depositType":"现金保证金","payeeAgency":"代理","amount":1.01,"paidDate":"2020-01-01","expectedRefundDate":"2020-01-02"}`, 200, "overdue_refund")
	var result struct{ Data bidDeposit }
	if err := json.Unmarshal([]byte(body), &result); err != nil || result.Data.ID == "" {
		t.Fatal(err, body)
	}
	refund := deposits + "/" + result.Data.ID + "/refund"
	call("POST", refund, `{"refundedAmount":1}`, 200, "overdue_refund")
	call("POST", refund, `{"refundedAmount":0.02}`, 400)
	call("POST", refund, `{"refundedAmount":0.01}`, 200, "已全额退还")
	call("GET", deposits+"?projectId=p2", "", 200, `"refundedAmount":1.01`)
	// 两笔并发申请都超过余额的一半，只能记账一笔。
	run("UPDATE fin_bid_deposits SET refunded_amount=0,status='已缴纳' WHERE project_id='p2'")
	call("GET", deposits+"?projectId=p2&status=overdue_refund", "", 200, "overdue_refund")
	codes := make(chan int, 2)
	for range 2 {
		go func() {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("POST", refund, strings.NewReader(`{"refundedAmount":0.60}`)))
			codes <- w.Code
		}()
	}
	a, b := <-codes, <-codes
	if !(a == 200 && b == 400 || a == 400 && b == 200) {
		t.Fatal(a, b)
	}
	call("GET", deposits+"?projectId=p2", "", 200, `"refundedAmount":0.60`)
	const weekly = "/sales/projects/weekly-delta"
	call("GET", weekly, "", 200, `"newProjects":[]`)
	run("UPDATE sal_projects SET stage='2-1',expected_amount=100,expected_sign_date=current_date+3 WHERE id='p2'")
	call("GET", weekly, "", 200, `"stageAdvanced":[{`, `"amountDelta":-0.01`, `"slipDays":3`)
	run(`INSERT INTO sal_projects(id,project_no,name,customer_name,owner_id,owner_name,dept_id,dept_name,stage,expected_amount,risk_type)
 VALUES ('quick','quick','当周签约','客户','owner','销售','d','部门','4-1',1,'无')`)
	call("GET", weekly, "", 200, `"wonDeals":[{`, "当周签约")
	run("UPDATE sal_projects SET stage='lost',stage_active=false WHERE id='p2'")
	call("GET", weekly, "", 200, `"lostDeals":[{`, `"shrunkAmounts":[]`)
	u.IsAdmin = false
	call("GET", deposits, "", 403)
}
