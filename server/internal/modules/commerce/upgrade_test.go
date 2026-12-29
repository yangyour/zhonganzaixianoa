package commerce

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
	"zhonganoa-server/internal/infra"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/shared"
)

func TestPureServiceAndLicense(t *testing.T) {
	f := features{purchase: true, delivery: true, finance: true}
	s := contract{Status: "已审批", TotalAmount: 100}
	s.advanceMode(f, "pure_service")
	if s.FulfillmentNode != "待交付" {
		t.Fatal(s)
	}
	f.delivery = false
	s.advanceMode(f, "pure_service")
	if s.FulfillmentNode != "待核销" {
		t.Fatal(s)
	}
	s.ReceivedAmount = 100
	s.advanceMode(f, "pure_service")
	if s.ProgressPct != 100 || s.Status != "已完成" {
		t.Fatal(s)
	}
	in := deliveryInput{Brand: "授权厂商", ProductName: "办公软件", LicenseKey: "test", DongleNo: "dog-01", SeatCount: 25, ServiceStart: "2024-02-29", WarrantyYears: 1}
	row, err := licenseAsset(s, in)
	if err != nil || row["dongle_no"] != "dog-01" || row["seat_count"] != 25 || row["service_end"] != "2025-02-28" || row["sn_code"] != nil {
		t.Fatal(row, err)
	}
	in.SeatCount = 0
	if _, err := licenseAsset(s, in); err == nil {
		t.Fatal("accepted no seats")
	}
}
func TestSplitTwoSuppliers(t *testing.T) {
	lines := map[string]*saleLine{"x": {ProductName: "产品", Quantity: 3}}
	for i, qty := range []int{1, 2, 1} {
		po, err := planPurchase(splitGroup{SupplierID: fmt.Sprint(i), Items: []splitLine{{"x", qty, 123}}}, lines)
		if i < 2 && (err != nil || po.Amount != money(123*qty)) || i == 2 && err == nil {
			t.Fatal(po, err)
		}
	}
}
func plan3421() []planItem {
	return []planItem{{1, 1, "签约", "on_sign", 30, 3000}, {2, 2, "到货", "on_full_outbound", 40, 4000}, {3, 3, "终验", "on_pmp_final", 20, 2000}, {4, 4, "质保", "on_warranty_end", 10, 1000}}
}
func TestMilestoneCentsAndAllocation(t *testing.T) {
	plan := plan3421()
	if err := validatePlan(plan, 10000); err != nil {
		t.Fatal(err)
	}
	if validatePlan(plan, 10001) == nil {
		t.Fatal("accepted one cent difference")
	}
	a := []allocation{{"z", 3400, ""}, {"a", 6600, ""}}
	if sum, err := prepareAllocations(a, 10000); err != nil || sum != 10000 || a[0].ContractID != "a" {
		t.Fatal(sum, err, a)
	}
	if _, err := prepareAllocations(a, 9999); err == nil {
		t.Fatal("accepted over-allocation")
	}
}
func TestInvoiceFormatsAndCSV(t *testing.T) {
	xml := []byte(`<EInvoice><EIid>12345678901234567890</EIid><IssueTime>2026-12-27</IssueTime><BuyerName>甲方</BuyerName><BuyerIdNum>914403001234567890</BuyerIdNum><SellerName>乙方</SellerName><TaxRate>0.13</TaxRate><TotalAm>100.00</TotalAm><TotalTaxAm>13.00</TotalTaxAm><TotalTax-includedAmount>113.00</TotalTax-includedAmount></EInvoice>`)
	var pdf bytes.Buffer
	pdf.WriteString("%PDF-1.4\n<< /Filter /FlateDecode >>\nstream\n")
	z := zlib.NewWriter(&pdf)
	fmt.Fprint(z, "BT (发票号码：12345678901234567890 开票日期 2026年12月27日 购买方名称 甲方 税号 914403001234567890 销售方名称 乙方 13% 合计 ￥100.00 ￥13.00) Tj ET")
	z.Close()
	pdf.WriteString("\nendstream\n%%EOF")
	for ext, data := range map[string][]byte{".xml": xml, ".pdf": pdf.Bytes()} {
		inv, err := parseInvoice(ext, data)
		if err != nil || inv.BuyerTaxNo != "914403001234567890" || inv.InvoiceNo != "12345678901234567890" || inv.TotalAmount != 11300 || inv.TaxAmount != 1300 || inv.TaxRate != 13 || inv.IssueDate != "2026-12-27" {
			t.Fatal(ext, inv, err)
		}
	}
	if _, err := parseInvoice(".xml", bytes.Replace(xml, []byte("113.00"), []byte("112.99"), 1)); err == nil {
		t.Fatal("unbalanced invoice")
	}
	for _, v := range []string{"=1", " -1", "@x", "+1", "\tcmd", "\r=1"} {
		if !strings.HasPrefix(csvSafe(v), "'") {
			t.Fatal(v)
		}
	}
}

func TestUpgradePostgres(t *testing.T) {
	if os.Getenv("COMMERCE_TEST_PG") != "1" {
		t.Skip("设置 COMMERCE_TEST_PG=1 启用独立 schema 验证")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("数据库配置不符")
	}
	schema := "p1_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	dsn := url.URL{Scheme: "postgres", User: url.UserPassword(cfg.PGUser, cfg.PGPassword), Host: cfg.PGHost + ":" + cfg.PGPort, Path: "/" + cfg.PGDatabase, RawQuery: "sslmode=" + cfg.PGSSLMode + "&search_path=" + schema}
	db, err := gorm.Open(postgres.Open(dsn.String()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal("连接测试库失败")
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	exec := func(sql string) {
		t.Helper()
		if err := db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("CREATE SCHEMA " + schema)
	defer exec("DROP SCHEMA " + schema + " CASCADE")
	apply := func(name string) {
		t.Helper()
		raw, err := os.ReadFile("../../../migrations/" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		exec(string(raw))
	}
	for _, name := range []string{"004_workflow_engine", "007_assets_channels_master", "010_commerce_contracts_finance", "020_asset_details", "025_commerce_fulfillment", "036_commerce_finance_replay", "050_purchase_payment_due_date"} {
		apply(name)
	}
	exec(`CREATE TABLE sys_margin_redlines(product_line text,vendor_brand text,redline_rate numeric(8,4));
 CREATE TABLE sys_upstream_vendors(vendor_code text PRIMARY KEY);
 CREATE TABLE crm_customers AS SELECT DISTINCT customer_id AS id,customer_name AS name,owner_id FROM com_sales_contracts`)
	apply("054_business_rules_center")
	for range 2 {
		apply("057_contract_fulfillment_and_milestones")
	}
	f := testFeatures{"commerce.salesContract": true, "commerce.purchase": true, "commerce.finance": true}
	deps := &shared.Deps{DB: db, Perm: testPerm{}, Features: f}
	deps.MinIO, err = minio.New("localhost:9000", &minio.Options{Region: "us-east-1", Transport: &pdfTransport{}})
	if err != nil {
		t.Fatal(err)
	}
	if os.Getenv("COMMERCE_TEST_MINIO") == "1" {
		if cfg.MinioBucket != archiveBucket {
			t.Fatal("测试桶配置错误")
		}
		deps.MinIO, err = infra.ConnectMinIO(cfg)
		if err != nil {
			t.Fatal("MinIO 不可用")
		}
		defer func() {
			var key string
			if e := db.Raw("SELECT coalesce(countersigned_pdf_key,'') FROM com_sales_contracts WHERE id='sc10-1'").Row().Scan(&key); e != nil {
				t.Error(e)
				return
			}
			if strings.HasPrefix(key, "commerce/seals/custom/") {
				ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				defer cancel()
				if e := deps.MinIO.RemoveObject(ctx, archiveBucket, key, minio.RemoveObjectOptions{}); e != nil {
					t.Error("测试归档清理失败", key)
				}
			}
		}()
	}
	actor := &shared.AuthUser{ID: "user:wanghy", Name: "测试", IsAdmin: true}
	router := gin.New()
	router.Use(func(c *gin.Context) {
		c.Set(shared.ContextUserKey, actor)
		c.Next()
		if len(c.Errors) > 0 {
			t.Log(c.Errors.String())
		}
	})
	RegisterRoutes(router.Group(""), deps)
	call := func(method, path, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
		return w.Body.String()
	}
	check := func(query, want string) {
		t.Helper()
		var got string
		if err := db.Raw(query).Row().Scan(&got); err != nil || got != want {
			t.Fatalf("%s: got %q want %q (%v)", query, got, want, err)
		}
	}
	const sales = "/commerce/sales-contracts/"
	exec(`UPDATE com_sales_contracts SET total_amount=100,owner_id='user:wanghy',status='履约中',fulfillment_node='待采购',
 fulfillment_mode=CASE id WHEN 'sc10-1' THEN 'pure_service' WHEN 'sc10-3' THEN 'direct_ship' WHEN 'sc10-4' THEN 'software_license' ELSE 'warehouse' END
 WHERE id IN ('sc10-1','sc10-2','sc10-3','sc10-4');
 UPDATE com_sales_contract_items SET quantity=2,unit_price=50 WHERE contract_id='sc10-2';
 UPDATE com_sales_contracts SET collection_owner_id='collector',contract_template_mode='party_a_custom' WHERE id='sc10-1'`)
	if err := db.Transaction(func(tx *gorm.DB) error { return deps.DispatchDelivery(tx, "sc10-1") }); err != nil {
		t.Fatal(err)
	}
	check("SELECT fulfillment_node FROM com_sales_contracts WHERE id='sc10-1'", "待核销")
	actor.IsAdmin = false
	actor.ID = "collector"
	if detail := call("GET", sales+"sc10-1/fulfillment", "", 200); !strings.Contains(detail, `"fulfillmentMode":"pure_service"`) || !strings.Contains(detail, `"id":"line-sc10-1"`) || strings.Contains(detail, "costPrice") || strings.Contains(detail, `"key":"purchase"`) {
		t.Fatal(detail)
	}
	call("GET", sales+"sc10-2/fulfillment", "", 404)
	actor.ID = "user:wanghy"
	actor.IsAdmin = true
	call("POST", "/commerce/sales-contracts", `{"title":"P1自定义合同","customerId":"crm:002082","fulfillmentMode":"software_license","clausePreset":"software","contractTemplateMode":"party_a_custom","amount":123.45,"collectionOwnerId":"collector","items":[{"productName":"软件A","qty":1,"unitPrice":123.45,"costPrice":100.01,"taxRate":6.1234,"warrantyMonths":12,"brand":"厂商"}]}`, 200)
	check("SELECT count(*) FROM com_sales_contracts c JOIN com_sales_contract_items l ON l.contract_id=c.id WHERE c.title='P1自定义合同' AND c.fulfillment_mode='software_license' AND c.clause_preset='software' AND c.collection_owner_id='collector' AND l.cost_price=100.01 AND l.tax_rate=6.1234", "1")
	split := `{"groups":[{"supplierId":"sup-001","items":[{"salesItemId":"line-sc10-2","qty":1,"unitCost":30}]},{"supplierId":"sup-002","items":[{"salesItemId":"line-sc10-2","qty":1,"unitCost":35}]}],"idempotencyKey":"two"}`
	call("POST", sales+"sc10-2/split-purchases", strings.Replace(split, "sup-002", "unknown", 1), 400)
	check("SELECT count(*) FROM com_purchase_orders WHERE contract_id='sc10-2'", "0")
	for range 2 {
		call("POST", sales+"sc10-2/split-purchases", split, 200)
	}
	call("POST", sales+"sc10-2/split-purchases", strings.Replace(split, "two", "again", 1), 400)
	check("SELECT count(*) FROM com_purchase_orders p JOIN wf_instances w ON w.related_biz_id=p.id AND w.amount=p.total_amount WHERE p.contract_id='sc10-2'", "2")
	check("SELECT purchased_qty FROM com_sales_contract_items WHERE id='line-sc10-2'", "2")
	raw, _ := json.Marshal(gin.H{"items": plan3421()})
	for _, id := range []string{"sc10-1", "sc10-2", "sc10-3", "sc10-4"} {
		call("PUT", sales+id+"/milestones", string(raw), 200)
	}
	// 两张采购单先后出库，第一张不能解锁整单的到货款。
	exec(`UPDATE com_purchase_orders SET status='待入库' WHERE contract_id='sc10-2';
 UPDATE wf_instances SET status='APPROVED' WHERE related_biz_id IN (SELECT id FROM com_purchase_orders WHERE contract_id='sc10-2')`)
	t.Run("CompleteDelivery", func(t *testing.T) {
		tx := db.Begin()
		if tx.Error != nil {
			t.Fatal(tx.Error)
		}
		defer tx.Rollback()
		for _, id := range []string{"sc10-1", "sc10-4", "sc10-2"} {
			var customer string
			if err := tx.Raw("SELECT customer_id FROM com_sales_contracts WHERE id=?", id).Row().Scan(&customer); err != nil {
				t.Fatal(err)
			}
			err := CompleteDelivery(tx, deps, id, customer)
			stock := id == "sc10-2"
			if (stock && err != ErrDeliveryStock) || (!stock && err != nil) {
				t.Fatalf("%s: %v", id, err)
			}
			var delivered, unlocked bool
			if err := tx.Raw(`SELECT c.delivered_at IS NOT NULL, m.triggered_at IS NOT NULL AND m.status='triggered_due' AND m.due_date IS NOT NULL
 FROM com_sales_contracts c JOIN com_contract_payment_milestones m ON m.contract_id=c.id WHERE c.id=? AND m.trigger_event='on_pmp_final'`, id).Row().Scan(&delivered, &unlocked); err != nil || delivered == stock || unlocked == stock {
				t.Fatalf("%s: delivered=%v unlocked=%v err=%v", id, delivered, unlocked, err)
			}
		}
	})
	var poIDs []string
	if err := db.Table("com_purchase_orders").Where("contract_id='sc10-2'").Order("id").Pluck("id", &poIDs).Error; err != nil {
		t.Fatal(err)
	}
	for i, poID := range poIDs {
		body := fmt.Sprintf(`{"purchaseOrderId":%q,"snCodes":["P1-W-%d"],"warrantyYears":1}`, poID, i)
		call("POST", "/commerce/inbound", body, 200)
		call("POST", "/commerce/outbound", body, 200)
		check("SELECT delivered_qty FROM com_sales_contract_items WHERE contract_id='sc10-2'", fmt.Sprint(i+1))
		check("SELECT status FROM com_contract_payment_milestones WHERE contract_id='sc10-2' AND seq_no=2", []string{"pending_trigger", "triggered_due"}[i])
	}
	var form bytes.Buffer
	mp := multipart.NewWriter(&form)
	file, err := mp.CreateFormFile("file", "contract.pdf")
	if err != nil {
		t.Fatal(err)
	}
	file.Write(dunningPDF([]string{"归档测试"}))
	mp.WriteField("legalChecklist", `{"liabilityCap":true,"paymentTerms":true,"ipOwnership":true,"disputeJurisdiction":true}`)
	mp.Close()
	req := httptest.NewRequest("POST", sales+"sc10-1/custom-archive", &form)
	req.Header.Set("Content-Type", mp.FormDataContentType())
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatal(w.Body)
	}
	if !strings.HasPrefix(call("GET", sales+"sc10-1/custom-archive/download", "", 200), "%PDF") {
		t.Fatal("missing archive")
	}
	check("SELECT status FROM com_contract_payment_milestones WHERE contract_id='sc10-1' AND seq_no=1", "triggered_due")
	call("POST", sales+"sc10-1/milestones/2/trigger", "{}", 200)
	for range 2 {
		call("POST", sales+"sc10-3/direct-ship", `{"vendorDeliveryNo":"D1","snCodes":["SN-P1"],"warrantyYears":1,"idempotencyKey":"ship"}`, 200)
	}
	check("SELECT status FROM com_contract_payment_milestones WHERE contract_id='sc10-3' AND seq_no=2", "triggered_due")
	if got := call("POST", "/commerce/outbound/validate-sns", `{"contractId":"sc10-3","snCodes":["SN-P1","ok","dup","dup"]}`, 200); !strings.Contains(got, `"alreadyInAssets":["SN-P1"]`) || !strings.Contains(got, `"duplicatesInBatch":["dup"]`) {
		t.Fatal(got)
	}
	for range 2 {
		call("POST", sales+"sc10-4/license-deliver", `{"brand":"厂商","productName":"产品","licenseKey":"test","dongleNo":"D01","seatCount":50,"serviceStart":"2026-12-01","warrantyYears":1,"idempotencyKey":"lic"}`, 200)
	}
	check("SELECT count(*) FROM ast_customer_assets WHERE dongle_no='D01' AND license_key='test' AND seat_count=50 AND sn_code=''", "1")
	check("SELECT status FROM com_contract_payment_milestones WHERE contract_id='sc10-4' AND seq_no=2", "triggered_due")
	var licenseCustomer string
	if err := db.Raw("SELECT customer_id FROM com_sales_contracts WHERE id='sc10-4'").Row().Scan(&licenseCustomer); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := db.Transaction(func(tx *gorm.DB) error { return CompleteDelivery(tx, deps, "sc10-4", licenseCustomer) }); err != nil {
			t.Fatal(err)
		}
	}
	check("SELECT status FROM com_contract_payment_milestones WHERE contract_id='sc10-4' AND seq_no=3", "triggered_due")
	call("POST", "/finance/bank-pool", `{"items":[{"bankFlowNo":"P1","payerName":"付款人","bankAccountName":"公户","tradeDate":"2026-12-01","totalAmount":150}]}`, 200)
	var id string
	if err := db.Raw("SELECT id FROM fin_bank_receipt_pool WHERE bank_flow_no='P1'").Row().Scan(&id); err != nil {
		t.Fatal(err)
	}
	path := "/finance/bank-pool/" + id + "/allocate"
	call("POST", path, `{"allocations":[{"contractId":"sc10-1","amount":10},{"contractId":"sc10-3","amount":140}],"idempotencyKey":"bad"}`, 400)
	check("SELECT received_amount FROM com_sales_contracts WHERE id='sc10-1'", "0.00")
	body := `{"allocations":[{"contractId":"sc10-3","amount":50},{"contractId":"sc10-1","amount":100}],"idempotencyKey":"both"}`
	codes := make(chan int, 2)
	for range 2 {
		go func() {
			w := httptest.NewRecorder()
			router.ServeHTTP(w, httptest.NewRequest("POST", path, strings.NewReader(body)))
			codes <- w.Code
		}()
	}
	for range 2 {
		if code := <-codes; code != 200 {
			t.Errorf("concurrent allocation: %d", code)
		}
	}
	call("POST", path, strings.Replace(body, "50", "49", 1), 409)
	check("SELECT status||progress_pct FROM com_sales_contracts WHERE id='sc10-1'", "已完成100")
	check("SELECT count(*) FROM fin_receipt_verifications WHERE bank_pool_id IS NOT NULL", "2")
	check("SELECT string_agg(verified_amount::text,',' ORDER BY seq_no) FROM com_contract_payment_milestones WHERE contract_id='sc10-3'", "30.00,20.00,0.00,0.00")
	check("SELECT count(*) FROM com_sales_contracts c JOIN com_contract_payment_milestones m ON m.contract_id=c.id AND m.due_date=c.due_date WHERE c.id='sc10-3' AND m.seq_no=2", "1")
	call("GET", "/finance/bank-pool?status=allocated&keyword=P1", "", 200)
	call("POST", "/finance/receipt-verifications", `{"contractId":"sc10-3","amount":20,"idempotencyKey":"normal"}`, 200)
	check("SELECT verified_amount FROM com_contract_payment_milestones WHERE contract_id='sc10-3' AND seq_no=2", "40.00")
	if err := db.Transaction(func(tx *gorm.DB) error { return UnlockMilestonesByEvent(tx, "sc10-3", "on_pmp_final") }); err != nil {
		t.Fatal(err)
	}
	check("SELECT count(*) FROM com_sales_contracts c JOIN com_contract_payment_milestones m ON c.id=m.contract_id AND c.due_date=m.due_date WHERE c.id='sc10-3' AND m.seq_no=3", "1")
	call("GET", sales+"sc10-3/milestones", "", 200)
	call("GET", "/finance/ar-aging", "", 200)
	call("GET", "/finance/ar-aging/sc10-3/dunning-pdf", "", 200)
	call("GET", "/finance/invoices/ledger?direction=sales", "", 200)
	for _, tpl := range []string{"kingdee", "yonyou"} {
		got := call("GET", "/finance/vouchers/export-erp?month="+time.Now().In(beijing).Format("2006-01")+"&template="+tpl, "", 200)
		if !strings.Contains(got, "应收账款") {
			t.Fatal(got)
		}
	}
	testNextGenCommerce(t, deps, exec, apply, check)
	// 刷新前序迁移前的 SELECT * 预编译缓存。
	pool.SetMaxIdleConns(0)
	pool.SetMaxIdleConns(2)
	testLoanAndReviewPostgres(t, actor, f, exec, apply, check, call)
}
