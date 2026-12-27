package methodology

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func TestUpgradeQuoteFinancials(t *testing.T) {
	v := quoteVersion{Items: []equipmentLine{
		{Brand: "A", Model: "X", Qty: 3, UnitPrice: "10.01", CostPrice: "5.01"},
		{Brand: "A", Model: "X", Qty: 1, UnitPrice: "9", CostPrice: "1.01", IsGift: true},
	}}
	if err := v.calculate(); err != nil || v.TotalSalesAmount != "30.03" || v.TotalCostAmount != "16.04" || v.GrossMarginPct != "46.59" {
		t.Fatal(err, v)
	}
	next := []equipmentLine{{Brand: "a", Model: "x", Qty: 2, UnitPrice: "9.99", CostPrice: "5.01"}, {Model: "Y", Qty: 1, UnitPrice: "1"}}
	diff := quoteDiff(v.Items, next)
	if len(diff) != 3 || diff[0]["unitPriceDelta"] != json.Number("-0.02") || diff[0]["grossProfitDelta"] != json.Number("-5.04") || diff[0]["qtyDelta"] != -1 || diff[1]["status"] != "removed" || diff[2]["status"] != "added" {
		t.Fatal(diff)
	}
	v.Items[0].UnitPrice = "0.001"
	if v.calculate() == nil {
		t.Fatal("accepted fractional cent")
	}
}

func TestUpgradeXLSX(t *testing.T) {
	parse := func(sheet string) ([]equipmentLine, error) {
		var buf bytes.Buffer
		z := zip.NewWriter(&buf)
		for name, body := range map[string]string{"xl/sharedStrings.xml": `<sst><si><r><t>型</t></r><r><t>号</t></r></si><si><t>ABC</t></si></sst>`, "xl/worksheets/sheet1.xml": sheet} {
			w, err := z.Create(name)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = w.Write([]byte(body)); err != nil {
				t.Fatal(err)
			}
		}
		if err := z.Close(); err != nil {
			t.Fatal(err)
		}
		return readQuoteXLSX(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	}
	sheet := `<worksheet><sheetData><row><c r="B1" t="s"><v>0</v></c><c r="D1" t="inlineStr"><is><t>数量</t></is></c><c r="AA1" t="inlineStr"><is><t>单价</t></is></c></row>
 <row><c r="B2" t="s"><v>1</v></c><c r="D2"><v>3</v></c><c r="AA2"><v>0.10</v></c></row></sheetData></worksheet>`
	items, err := parse(sheet)
	if err != nil || len(items) != 1 || items[0].Model != "ABC" || items[0].Qty != 3 || items[0].UnitPrice != "0.10" {
		t.Fatal(items, err)
	}
	start, end := strings.Index(sheet, " <row>"), strings.Index(sheet, "</sheetData>")
	many, err := parse(sheet[:start] + strings.Repeat(sheet[start:end], 50) + sheet[end:])
	if err != nil || len(many) != 50 || many[49].UnitPrice != "0.10" {
		t.Fatal(err, len(many))
	}
	for _, bad := range []string{strings.Replace(sheet, ">1<", ">99<", 1), strings.Replace(sheet, ">3<", ">-3<", 1), strings.Repeat("a", xlsxLimit), sheet[:len(sheet)-5]} {
		if _, err := parse(bad); err == nil {
			t.Fatal("invalid workbook accepted")
		}
	}
}

func TestUpgradeAmountGate(t *testing.T) {
	r := gin.New()
	RegisterRoutes(r.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "owner"}) }), &shared.Deps{Perm: &testPerm{}, Features: &features{price: true}})
	for _, path := range []string{"/sales/price-approvals/historical-anchors", "/sales/projects/p/quotes/versions", "/sales/projects/p/quotes/parse-xlsx"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("POST", path, nil))
		if w.Code != 403 {
			t.Fatal(path, w.Code)
		}
	}
}

func TestUpgradePricingPostgres(t *testing.T) {
	if os.Getenv("METHODOLOGY_TEST_POSTGRES") != "1" {
		t.Skip("set METHODOLOGY_TEST_POSTGRES=1")
	}
	cfg := config.Load()
	if cfg.PGUser != "zhonganoa_app" || cfg.PGDatabase != "zhonganoa" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	conn, _ := db.DB()
	defer conn.Close()
	tx := db.Begin()
	defer tx.Rollback()
	run := func(q string) {
		t.Helper()
		if err := tx.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := "pricing_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	run("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema)
	for _, file := range []string{"004_workflow_engine", "005_synergy_portal_reports", "006_crm_customers_360", "007_assets_channels_master", "008_sales_leads_projects", "009_sales_methodology_pricing", "010_commerce_contracts_finance", "028_price_details", "030_project_equipment", "035_product_invoice_name", "049_price_vouchers", "058_pricing_anchor_expense_bidding", "058_pricing_anchor_expense_bidding"} {
		data, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(data))
	}
	run(`INSERT INTO sal_projects(id,project_no,name,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type)
 VALUES ('p','P2','<script>','客户','owner','销售','d','部门',100,'无');
 INSERT INTO sal_project_products(id,project_id,vendor_brand,product_model,product_name,quantity,unit_price,subtotal)
 VALUES ('line','p','Test','X','设备',2,50,100);
 INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,brand,contract_mode,total_amount,sealed,sealed_at,status)
 VALUES ('c','C','合同','p','customer','客户','owner','销售','d','Test','自产',100,true,now(),'已完成');
 INSERT INTO com_sales_contract_items VALUES('item','c','设备',2,50);
 INSERT INTO sal_price_approvals(id,approval_no,project_id,project_name,customer_name,owner_id,sales_total,purchase_cost,expense_estimate,net_margin,margin_rate,redline_rate,below_redline,strategic_amount,status)
 VALUES ('a','A','p','项目','客户','owner',100,60,10,30,0.30,0.2,false,0,'approved');
 INSERT INTO syn_expense_accounts(id,owner_id,owner_name,dept_id,dept_name,date,customer,category,amount,status,project_id)
 VALUES ('e','owner','销售','d','部门',current_date,'客户','差旅',3.25,'已审批','p'),('f','owner','销售','d','部门',current_date,'客户','差旅',2,'审批中','p');
 INSERT INTO sal_price_purchase_payments(approval_id,supplier_name,payment_cycle,purchase_amount,purchase_discount_rate) VALUES ('a','供应商','月结',60,1);
 INSERT INTO sal_price_vouchers SELECT id,(now() AT TIME ZONE 'Asia/Shanghai')::date+7 FROM sal_price_purchase_payments WHERE approval_id='a';
 INSERT INTO bas_products(id,code,name,vendor_brand,model,category,list_price,owner_id,dept_id) VALUES('p2','p2','匹配产品','Test','XX','设备',55,'owner','d')`)
	u := &shared.AuthUser{ID: "owner", IsAdmin: true}
	deps := &shared.Deps{DB: tx, Perm: &testPerm{}, Features: &features{price: true}}
	// 复用报价随单上传的批量写入路径，确认有效期绑定到数据库生成的付款行主键。
	payments := []Payment{{ApprovalID: "a", SupplierName: "原厂", PurchaseAmount: "1", PurchaseDiscountRate: "1", ObjectKey: voucherPrefix + uuid.NewString(), VoucherName: "a.pdf", VoucherType: "application/pdf", VoucherSize: 10, Voucher: &voucherInfo{ValidUntil: time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)}}}
	if err := tx.Table("sal_price_purchase_payments").Create(&payments).Error; err != nil {
		t.Fatal(err)
	}
	var attached int64
	if err := tx.Table("sal_price_vouchers").Where("payment_id=? AND valid_until IS NOT NULL", payments[0].ID).Count(&attached).Error; err != nil || attached != 1 {
		t.Fatal(err, attached)
	}
	lines := []equipmentLine{{Model: "xx"}, {Model: "p2"}}
	if err := (service{deps}).matchCatalog(tx, u, lines); err != nil || lines[0].ProductName != "匹配产品" || lines[1].Model != "XX" {
		t.Fatal(err, lines)
	}
	r := gin.New()
	RegisterRoutes(r.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) }), deps)
	call := func(method, path, body string, want ...string) {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(method, "/sales/"+path, strings.NewReader(body)))
		if w.Code != 200 {
			t.Fatal(path, w.Code, w.Body.String())
		}
		for _, part := range want {
			if !strings.Contains(w.Body.String(), part) {
				t.Fatal(path, part, w.Body.String())
			}
		}
	}
	run(`INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,brand,contract_mode,total_amount,sealed,sealed_at,status)
 VALUES ('other','other','其他','p','customer','客户','owner','销售','d','Test','自产',100,true,now()-interval '366 days','已完成');
 INSERT INTO com_sales_contract_items VALUES('old','other','X',1,12),('active','c','X',1,60),('gift','c','X',1,0)`)
	call("POST", "price-approvals/historical-anchors", `{"items":[{"brand":"Test","model":"X"}]}`, `"test::x"`, `"avgUnitPrice":55`, `"minUnitPrice":50`, `"sampleCount":2`)
	call("GET", "projects/p/expense-budget-summary", "", `"daysRemaining":7`, `"daysRemaining":0`, `"approvedGrossMarginPct":40`, `"realizedNetMarginPct":36.75`, `"budgetUsagePct":52.50`)
	call("POST", "projects/p/quotes/versions", `{"items":[{"model":"X","qty":1,"unitPrice":1.01,"costPrice":0.75}],"totalSalesAmount":999}`, `"totalSalesAmount":1.01`)
	call("POST", "projects/p/quotes/versions", `{"items":[{"model":"X","qty":2,"unitPrice":1.02,"costPrice":0.75}]}`, `"versionNo":2`, `"grossProfitDelta":0.28`)
	call("GET", "projects/p/quotes/versions", "", `"unitPriceDelta":0.01`)
	call("GET", "projects/p/sow-export", "", "&lt;script&gt;", "设备", "SOW")
}
