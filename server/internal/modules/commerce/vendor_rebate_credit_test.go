package commerce

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
	"zhonganoa-server/internal/shared"
)

func testNextGenCommerce(t *testing.T, deps *shared.Deps, exec, apply func(string), check func(string, string)) {
	db := deps.DB
	apply("011_consign_pmp_delivery")
	for range 2 {
		apply("064_contract_ai_redline_reviews")
		apply("065_labor_cost_rates_and_true_margin")
		apply("066_vendor_rebates_and_distributor_credit")
	}
	exec(`ALTER TABLE sys_upstream_vendors ADD COLUMN aliases_json jsonb DEFAULT '[]',ADD COLUMN display_name text;
 INSERT INTO sys_upstream_vendors(vendor_code,display_name,aliases_json) VALUES ('ipguard','IP-guard','["IPG"]');
 INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,contract_mode,total_amount,status,fulfillment_mode,contract_template_mode)
 VALUES ('pure','p1','安全服务','project','customer','甲方','sales','销售','dept','自产',106000,'履约中','pure_service','party_a_custom'),
 ('sale','p2','设备','p2','customer2','甲方','sales','销售','dept','自产',1000,'履约中','warehouse','standard');
 INSERT INTO com_sales_contract_items(id,contract_id,product_name,quantity,unit_price,tax_rate) VALUES ('line','pure','服务',1,106000,6);
 CREATE TABLE sal_projects(id text,owner_id text);
 INSERT INTO sal_projects VALUES ('project','sales');
 CREATE TABLE syn_daily_reports(source_project_id text,work_mode text,owner_id text);
 INSERT INTO syn_daily_reports VALUES ('project','现场上门','pre'),('project','公司坐班','pre');
 CREATE TABLE syn_expense_accounts(project_id text,amount numeric(18,2),status text);
 INSERT INTO syn_expense_accounts VALUES ('project',5000,'已审批'),('project',1000,'审批中');
 CREATE TABLE srv_tickets_400(customer_id text,assignee_id text,created_at timestamptz,work_hours numeric(8,2));
 INSERT INTO srv_tickets_400 VALUES ('customer','srv',now(),8),('customer','srv',now()-interval '1 month',8);
 CREATE TABLE hr_employee_archives(id text,title text,track text);
 INSERT INTO hr_employee_archives VALUES ('pre','高级工程师','售前序列');
 INSERT INTO del_pmp_orders(id,order_no,order_type,contract_id,project_id,customer_id,customer_name,grade_level,owner_id,dept_id,service_provider_type,checklist_json,actual_man_days)
 VALUES('job','job','DELIVERY','pure','project','customer','甲方','S','pm','dept','我司服务','{}',18);
 INSERT INTO bas_suppliers(id,code,name,owner_id,dept_id,credit_limit) VALUES ('dist','dist','总代','sales','dept',1000);
 INSERT INTO com_purchase_orders(id,order_no,contract_id,title,supplier_id,supplier_name,brand,total_amount,due_date)
 VALUES ('oa','oa','sc10-2','购货','dist','总代','IPG',100,current_date+3),('ob','ob','sale','购货','dist','总代','IP-guard',100,current_date+9);
 INSERT INTO fin_vendor_rebate_vouchers(id,vendor_code,vendor_name,voucher_no,period_label,granted_amount,created_by)
 VALUES ('coupon','ipguard','IP-guard','vc','2026-Annual',100,'manager')`)
	f := deps.Features.(testFeatures)
	f["sales.projects"] = true

	actor := &shared.AuthUser{ID: "manager", IsAdmin: true}
	router := gin.New()
	router.Use(func(c *gin.Context) {
		c.Set(shared.ContextUserKey, actor)
		c.Next()
		if len(c.Errors) > 0 {
			t.Log(c.Errors.String())
		}
	})
	RegisterRoutes(router.Group(""), deps)
	request := func(method, path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		return w
	}
	call := func(method, path, body string, want int) string {
		t.Helper()
		w := request(method, path, body)
		if w.Code != want {
			t.Fatalf("%s %d %s", path, w.Code, w.Body)
		}
		return w.Body.String()
	}
	const sale = "/commerce/sales-contracts/pure"
	call("GET", sale+"/redline-reviews/latest", "", 200)
	call("GET", "/rules/legal_redlines", "", 200)
	cfg := seedRules(t)
	cfg.RequireReviewBeforeCustomSeal = true
	raw, _ := json.Marshal(cfg)
	call("PUT", "/rules/legal_redlines", string(raw), 200)
	if requireAcknowledgment(db, actor, "pure") == nil {
		t.Fatal("missing review accepted")
	}
	call("POST", sale+"/redline-review", `{"rawText":"待收到最终业主款项后支付100元。\n签署终验报告后支付。"}`, 200)
	if os.Getenv("COMMERCE_TEST_MINIO") == "1" {
		var key string
		if err := db.Raw("SELECT draft_file_key FROM com_sales_contracts WHERE id='pure'").Row().Scan(&key); err != nil || !strings.HasPrefix(key, "commerce/drafts/pure/") {
			t.Fatal("初稿路径错误", err)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		defer func() {
			if err := deps.MinIO.RemoveObject(ctx, archiveBucket, key, minio.RemoveObjectOptions{}); err != nil {
				t.Error(err)
			}
		}()
		if stat, err := deps.MinIO.StatObject(ctx, archiveBucket, key, minio.StatObjectOptions{}); err != nil || stat.Size <= 0 {
			t.Fatal("未找到初稿", err)
		}
	}
	var latest struct{ Data review }
	if err := json.Unmarshal([]byte(call("GET", sale+"/redline-reviews/latest", "", 200)), &latest); err != nil || latest.Data.HighRiskCount != 2 {
		t.Fatal(latest, err)
	}
	if requireAcknowledgment(db, actor, "pure") == nil {
		t.Fatal("unacknowledged review accepted")
	}
	call("POST", sale+"/redline-reviews/"+latest.Data.ID+"/ack", `{"ackNote":"已协商修订","syncChecklist":true}`, 200)
	if err := requireAcknowledgment(db, actor, "pure"); err != nil {
		t.Fatal(err)
	}
	check("SELECT legal_checklist_json->>'paymentTerms' FROM com_sales_contracts WHERE id='pure'", "false")
	actor.ID, actor.IsAdmin = "peer", false
	call("GET", sale+"/redline-reviews/latest", "", 404)
	call("GET", sale+"/true-profitability", "", 404)
	actor.ID = "sales"
	if body := call("GET", sale+"/redline-reviews/latest", "", 200); strings.Contains(body, "100元") {
		t.Fatal(body)
	}
	if body := call("GET", sale+"/true-profitability", "", 200); !strings.Contains(body, `"totalLaborCost":null`) || !strings.Contains(body, `"masked":true`) {
		t.Fatal(body)
	}
	actor.ID, actor.IsAdmin = "manager", true
	f["commerce.purchase"] = false
	if body := call("GET", sale+"/true-profitability", "", 200); !strings.Contains(body, `"trueOperatingProfit":94000.00`) {
		t.Fatal(body)
	}
	f["commerce.purchase"], f["consign.pmpDelivery"], f["consign.ticket400"] = true, true, true
	for _, path := range []string{sale, "/sales/projects/project"} {
		body := call("GET", path+"/true-profitability", "", 200)
		if !strings.Contains(body, `"trueOperatingProfit":75000.00`) || !strings.Contains(body, `"totalManDays":20`) {
			t.Fatal(body)
		}
	}
	f["hr.core"] = true
	if body := call("GET", sale+"/true-profitability", "", 200); !strings.Contains(body, `"totalLaborCost":20600.00`) {
		t.Fatal(body)
	}
	call("PUT", "/rules/labor-cost-rates", `{"items":[{"roleTrack":"交付序列","gradeLevel":"标准","dailyCostYuan":1100}]}`, 200)
	check("SELECT hourly_cost_yuan FROM sys_labor_cost_rates WHERE id='lcr-del-std'", "137.50")
	if body := call("GET", "/commerce/suppliers/credit-waterline", "", 200); !strings.Contains(body, `"expiringIn7DaysAmount":100.00`) {
		t.Fatal(body)
	}

	// 不同品牌、过期和跨租户均不能使用。失败后不消耗抵扣请求标识。
	const invalidPath = "/commerce/purchase-orders/oa/apply-rebate"
	const invalidBody = `{"voucherId":"coupon","deductAmount":2,"idempotencyKey":"invalid"}`
	exec("UPDATE fin_vendor_rebate_vouchers SET vendor_code='huawei' WHERE id='coupon'")
	call("POST", invalidPath, invalidBody, 400)
	exec("UPDATE fin_vendor_rebate_vouchers SET vendor_code='ipguard',expire_date=current_date-2 WHERE id='coupon'")
	call("POST", invalidPath, invalidBody, 400)
	exec("UPDATE fin_vendor_rebate_vouchers SET expire_date=NULL,tenant_id='other' WHERE id='coupon'")
	call("POST", invalidPath, invalidBody, 404)
	exec("UPDATE fin_vendor_rebate_vouchers SET tenant_id='default' WHERE id='coupon'")
	check("SELECT count(*) FROM fin_rebate_deductions", "0")
	// 两个连接锁定不同合同与采购单，唯一争用的是同一张券。
	type result struct {
		id string
		w  *httptest.ResponseRecorder
	}
	results := make(chan result, 2)
	start := make(chan struct{})
	path := func(id string) string { return "/commerce/purchase-orders/" + id + "/apply-rebate" }
	body := func(id string, amount int) string {
		return fmt.Sprintf(`{"voucherId":"coupon","deductAmount":%d,"idempotencyKey":"%s"}`, amount, id)
	}
	for _, id := range []string{"oa", "ob"} {
		go func() { <-start; results <- result{id, request("POST", path(id), body(id, 80))} }()
	}
	close(start)
	a, b := <-results, <-results
	if a.w.Code != 200 {
		a, b = b, a
	}
	if a.w.Code != 200 || b.w.Code != 400 {
		t.Fatal(a.w.Body, b.w.Body)
	}
	call("POST", path(a.id), body(a.id, 80), 200)
	call("POST", path(a.id), body(a.id, 79), 409)
	check("SELECT used_amount FROM fin_vendor_rebate_vouchers WHERE id='coupon'", "80.00")
	check("SELECT sum(paid_amount) FROM com_purchase_orders WHERE id IN ('oa','ob')", "80.00")
	check("SELECT count(*) FROM fin_rebate_deductions", "1")
	call("POST", path(a.id), body("settle", 20), 200)
	check("SELECT status FROM fin_vendor_rebate_vouchers WHERE id='coupon'", "exhausted")
}
