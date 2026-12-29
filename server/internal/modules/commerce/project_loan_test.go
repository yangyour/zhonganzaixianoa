package commerce

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"zhonganoa-server/internal/shared"
)

func TestLoanLedgerGuards(t *testing.T) {
	l := projectLoan{loanInput: loanInput{DepositRequired: 1200}, Stage: "退还阶段", Items: []loanItem{
		{loanItemInput: loanItemInput{SNCode: "A"}, WarehouseStatus: "已出库"},
		{loanItemInput: loanItemInput{SNCode: "B"}, WarehouseStatus: "已出库"},
	}}
	add := func(kind string, amount money, serials ...string) error {
		return l.addLedger(loanLedger{LedgerType: kind, Amount: amount, SNCodes: serials}, "测试", time.Now())
	}
	if add("押金收款核销", 1201) == nil || add("押金收款核销", 1200) != nil || add("押金退还核销", 1201) == nil {
		t.Fatal("押金限额错误")
	}
	if add("借测退还", 0, "A", "A") == nil || add("借测退还", 0, "C") == nil || add("借测退还", 0, "A") != nil || l.IsReturned || l.Items[1].WarehouseStatus != "已出库" {
		t.Fatal("部分归还错误")
	}
	if add("借测退还", 0, "B") != nil || !l.IsReturned || l.Stage == "完成" || add("押金退还核销", 1200) != nil || l.Stage != "完成" {
		t.Fatal("归还与核销联动错误")
	}
}

func testLoanAndReviewPostgres(t *testing.T, actor *shared.AuthUser, f testFeatures, exec, apply func(string), check func(string, string), call func(string, string, string, int) string) {
	t.Helper()
	apply("001_auth_sessions")
	apply("053_runtime_config_bridge")
	apply("061_multi_tenant_foundation_and_quotas")
	for range 2 {
		apply("073_commerce_loans_and_reviews")
	}
	exec(`
    INSERT INTO wf_templates(code,name,category,description,sla_hours,nodes_json,is_hot,sort_order,feature_key)
    SELECT 'wf_project_loan',name,category,description,sla_hours,nodes_json,is_hot,sort_order,feature_key FROM wf_templates WHERE code='wf_sales_loan'`)
	actor.ID, actor.Name, actor.IsAdmin = "user:wanghy", "测试", true
	f["commerce.loan"], f["consign.pmpDelivery"], f["basics.channel"] = true, true, true
	const loans = "/commerce/loans"
	const tests = "/delivery/test-workorders"
	const sales = "/commerce/sales-contracts"
	unpack := func(raw string) string {
		var env struct{ Data struct{ ID string } }
		if err := json.Unmarshal([]byte(raw), &env); err != nil || env.Data.ID == "" {
			t.Fatal(raw)
		}
		return env.Data.ID
	}
	contains := func(raw, want string) {
		t.Helper()
		if !strings.Contains(raw, want) {
			t.Fatalf("missing %s in %.1000s", want, raw)
		}
	}
	loanID := unpack(call("POST", loans, `{"loanType":"渠道借测","projectName":"样机项目","customerName":"客户","channelName":"渠道","ownerName":"测试","expectedReturnDate":"2099-01-01","depositRequired":20.30,"items":[{"productName":"设备","quantity":1,"unitDeposit":20.30}]}`, 200))
	path := loans + "/" + loanID
	contains(call("GET", "/commerce/loan-items?keyword=样机项目", "", 200), loanID)
	call("POST", path+"/seal", "", 400)
	call("POST", path+"/submit-approval", "", 200)
	call("POST", path+"/submit-approval", "", 400)
	call("POST", path+"/advance-stage", "{}", 400)
	contains(call("POST", path+"/review-approval", `{"decision":"APPROVED"}`, 200), "审批中")
	contains(call("POST", path+"/review-approval", `{"decision":"APPROVED"}`, 200), "已通过")
	call("POST", path+"/seal", "", 200)
	call("POST", path+"/urge", "{}", 200)
	check("SELECT count(*) FROM sys_notifications WHERE biz_type='projectLoan'", "1")
	call("POST", path+"/ledgers", `{"ledgerType":"押金收款核销","amount":20.30,"operatorName":"冒名"}`, 200)
	call("POST", path+"/ledgers", `{"ledgerType":"押金退还核销","amount":20.31}`, 400)
	call("POST", path+"/ledgers", `{"ledgerType":"入库单","snCodes":["X"]}`, 200)
	call("POST", path+"/ledgers", `{"ledgerType":"出库单","snCodes":["X"]}`, 200)
	call("POST", path+"/advance-stage", `{"nextStage":"完成"}`, 400)
	call("POST", path+"/advance-stage", `{"nextStage":"到货确认"}`, 200)
	orderBody := `{"loanId":"` + loanID + `","projectName":"样机项目","customerName":"客户","planStartDate":"2025-01-01","planEndDate":"2025-01-03","plannedManDays":2}`
	id := unpack(call("POST", tests, orderBody, 200))
	contains(call("GET", tests+"?loanId="+loanID, "", 200), id)
	contains(call("GET", path, "", 200), "测试中")
	call("PUT", tests+"/"+id+"/stage", `{"nextStage":"完成"}`, 400)
	call("PUT", tests+"/"+id+"/stage", `{"nextStage":"完成","testResult":"测试成功","actualManDays":2.5,"reportSummary":"符合要求"}`, 200)
	contains(call("GET", path, "", 200), "测试成功")
	f["commerce.loan"] = false
	call("GET", loans, "", 403)
	call("POST", tests, orderBody, 403)
	contains(call("GET", tests, "", 200), `"data":[]`)
	call("POST", tests, strings.Replace(orderBody, loanID, "", 1), 200)
	f["commerce.loan"] = true
	exec(`INSERT INTO chn_partners(id,code,name,level,region,owner_id,dept_id) VALUES('d08','d08','渠道公司','认证伙伴','华南','user:wanghy','dept')`)
	saleID := unpack(call("POST", sales, `{"title":"渠道合同","channelId":"d08","customerId":"crm:002082","overallDiscountPct":62.5,"amount":200,"trainingFee":12.34,"serviceStartDate":"2026-10-01","items":[{"productName":"测试设备","quantity":2,"unitPrice":100,"productLine":"专线","serviceMode":"自营"}]}`, 200))
	call("PUT", sales+"/"+saleID+"/address", `{"address":"深圳市南山区"}`, 200)
	contains(call("GET", sales+"/"+saleID+"/fulfillment", "", 200), `"deliveryAddress":"深圳市南山区"`)
	contains(call("GET", sales+"?channelId=d08&isAbnormal=1", "", 200), saleID)
	contains(call("GET", sales+"?tab=items&keyword=专线", "", 200), "测试设备")
	call("POST", sales+"/"+saleID+"/review-decision", `{"decision":"reject"}`, 400)
	contains(call("POST", sales+"/"+saleID+"/review-decision", `{"decision":"reject","majorCategory":"厂家原因","detailReason":"服务时间","reviewerName":"冒名"}`, 200), `"reviewerName":"测试"`)
	contains(call("GET", "/commerce/analytics-board?granularity=CUSTOM&channelId=d08", "", 200), `"reason":"服务时间"`)
	exec(`UPDATE com_sales_contract_items SET product_name='可退设备' WHERE contract_id='sc10-2'`)
	returns := sales + "/sc10-2/returns"
	payload := `{"productName":"可退设备","reason":"退货","quantity":1,"refundAmount":10,"snCodes":["A-01"]}`
	call("POST", returns, payload, 200)
	call("POST", returns, payload, 400)
	contains(call("GET", returns, "", 200), "A-01")
	actor.IsAdmin = false
	actor.ID = "user:unrelated"
	call("GET", path, "", 403)
	contains(call("GET", "/commerce/analytics-board?granularity=CUSTOM", "", 200), `"salesContractCount":0`)
}
