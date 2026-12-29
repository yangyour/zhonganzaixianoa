package sales

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/methodology"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func TestClaimResult(t *testing.T) {
	for _, n := range []int64{0, 1, 2} {
		err := claimResult(&gorm.DB{RowsAffected: n})
		if (n == 1 && err != nil) || (n != 1 && !errors.Is(err, errClaimed)) {
			t.Errorf("rows=%d: %v", n, err)
		}
	}
	failure := errors.New("write failed")
	if claimResult(&gorm.DB{Error: failure}) != failure {
		t.Fatal("database error hidden as conflict")
	}
}

func TestProducts(t *testing.T) {
	var in projectInput
	err := json.Unmarshal([]byte(`{"expectedAmount":999,"products":[
 {"vendorBrand":"华为","productModel":"A","quantity":3,"unitPrice":0.1,"subtotal":700},
 {"brand":"华为","model":"B","qty":2,"unitPrice":149.99},
 {"vendorBrand":"深信服","productModel":"C","quantity":1,"unitPrice":123,"isGift":true}]}`), &in)
	if err != nil {
		t.Fatal(err)
	}
	rows, brands, total, err := productsFor("p", in.Products)
	if err != nil || total != 30028 || len(brands) != 2 || rows[0].Subtotal != 30 || rows[2].Subtotal != 0 {
		t.Fatalf("%+v %v %v %v", rows, brands, total, err)
	}
	for _, v := range []string{"0.001", "-1", "10000000000000000.00"} {
		var amount money
		if json.Unmarshal([]byte(v), &amount) == nil {
			t.Errorf("accepted %s", v)
		}
	}
	for _, qty := range []int64{0, -1, 2} {
		if _, _, _, err := productsFor("p", []productInput{{Quantity: qty, UnitPrice: maxAmount, VendorBrand: "A", ProductModel: "B"}}); err == nil {
			t.Errorf("invalid quantity/total %d", qty)
		}
	}
}

func TestEscalationAndRisks(t *testing.T) {
	for days, want := range map[int]string{0: "none", 13: "none", 14: "meeting14", 29: "meeting14", 30: "platform30", 68: "platform30"} {
		if (stageLimits{14, 30}).escalation(days) != want {
			t.Errorf("days=%d", days)
		}
	}
	for risk, want := range map[string]string{"资金": "高风险", "流程风险": "高风险", "技术": "高风险", "时间风险": "冲刺", "竞争": "冲刺", "无风险": "其他"} {
		if riskGroup(risk) != want {
			t.Errorf("risk=%s", risk)
		}
	}
	now := time.Date(2026, 12, 27, 23, 0, 0, 0, businessZone)
	w := windows(now)
	if w["this_week"].start.Day() != 21 || w["next_week"].start.Day() != 28 || w["this_month"].end.Year() != 2027 {
		t.Fatal(w)
	}
	for raw, want := range map[string]string{
		"1-1": "1-1", "需求挖掘": "1-1", "方案评估": "2-1", "项目立项": "2-2",
		"采购准备": "3-1", "采购执行": "3-2", "项目中标": "3-3",
		"4-0": "4-1", "4-1": "4-1", "合同签约": "4-1", "丢单/取消": "lost",
	} {
		if got := normalizeStageParam(raw); got != want {
			t.Errorf("normalizeStageParam(%q)=%q, want %q", raw, got, want)
		}
	}
}

func TestLeadMarshalConvertedProjectCode(t *testing.T) {
	pid := "sal-p-1"

	converted := lead{
		ID:                 "sal-l-6",
		LeadNo:             "LD-26006",
		Title:              "园区无线建设",
		CustomerName:       "华强智造",
		EstimatedAmount:    21200000,
		Status:             "已转立项",
		ConvertedProjectID: &pid, ConvertedProjectCode: "PRJ-2026-001",
	}
	raw, err := json.Marshal(converted)
	if err != nil {
		t.Fatal(err)
	}
	body := string(raw)
	if !strings.Contains(body, `"convertedProjectCode":"PRJ-2026-001"`) || !strings.Contains(body, `"estimatedAmount":212000.00`) {
		t.Fatalf("unexpected converted lead json: %s", body)
	}

	unconverted := lead{ID: "sal-l-1", LeadNo: "LD-26001", Status: "公海待认领"}
	raw2, err := json.Marshal(unconverted)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw2), "convertedProjectCode") {
		t.Fatalf("unconverted lead should omit convertedProjectCode: %s", string(raw2))
	}
}

func TestMigration017PriceApprovalSeedsSyntax(t *testing.T) {
	raw, err := os.ReadFile("../../../migrations/017_price_approval_seeds.sql")
	if err != nil {
		t.Fatal(err)
	}
	sqlText := string(raw)
	for _, token := range []string{
		"pa-seed-01", "pa-seed-02", "pa-seed-03", "pa-seed-04", "pa-seed-05",
		"JGSP-202612-0201", "JGSP-202612-0205",
		"sal_price_approvals", "sal_price_approval_items", "sal_price_purchase_payments",
		"ON CONFLICT", "NOT EXISTS",
	} {
		if !strings.Contains(sqlText, token) {
			t.Fatalf("017_price_approval_seeds.sql missing expected token %q", token)
		}
	}

	// 用 methodology.CalculatePriceFinancials 精确校验 5 条种子单据的财务指标与 017 SQL 落库值 100% 一致
	cases := []struct {
		id            string
		items         []methodology.PriceItem
		expense       json.Number
		wantSales     json.Number
		wantCost      json.Number
		wantNet       json.Number
		wantRate      json.Number
		wantBelow     bool
		wantStrategic json.Number
		wantSpecial   bool
	}{
		{
			id: "pa-seed-01",
			items: []methodology.PriceItem{
				{Quantity: 1600, ListPrice: "725.00", SalesUnitPrice: "580.00", PurchaseUnitPrice: "410.00", TaxRate: "0.1300", IsStrategic: true},
				{Quantity: 1, ListPrice: "60000.00", SalesUnitPrice: "0.00", PurchaseUnitPrice: "18000.00", TaxRate: "0.0600", IsGift: true},
			},
			expense: "22000.00", wantSales: "928000.00", wantCost: "674000.00", wantNet: "232000.00",
			wantRate: "0.2500", wantBelow: false, wantStrategic: "928000.00", wantSpecial: false,
		},
		{
			id: "pa-seed-02",
			items: []methodology.PriceItem{
				{Quantity: 6, ListPrice: "180000.00", SalesUnitPrice: "128000.00", PurchaseUnitPrice: "104000.00", TaxRate: "0.1300", IsStrategic: true},
				{Quantity: 2, ListPrice: "40000.00", SalesUnitPrice: "32000.00", PurchaseUnitPrice: "24000.00", TaxRate: "0.1300", IsStrategic: true},
			},
			expense: "32000.00", wantSales: "832000.00", wantCost: "672000.00", wantNet: "128000.00",
			wantRate: "0.1538", wantBelow: true, wantStrategic: "832000.00", wantSpecial: true,
		},
		{
			id: "pa-seed-03",
			items: []methodology.PriceItem{
				{Quantity: 3, ListPrice: "245000.00", SalesUnitPrice: "196000.00", PurchaseUnitPrice: "137200.00", TaxRate: "0.1300", IsStrategic: true},
				{Quantity: 1, ListPrice: "120000.00", SalesUnitPrice: "102000.00", PurchaseUnitPrice: "62400.00", TaxRate: "0.0600"},
			},
			expense: "22800.00", wantSales: "690000.00", wantCost: "474000.00", wantNet: "193200.00",
			wantRate: "0.2800", wantBelow: false, wantStrategic: "588000.00", wantSpecial: false,
		},
		{
			id: "pa-seed-04",
			items: []methodology.PriceItem{
				{Quantity: 2, ListPrice: "360000.00", SalesUnitPrice: "265000.00", PurchaseUnitPrice: "215000.00", TaxRate: "0.1300", IsStrategic: true},
				{Quantity: 10, ListPrice: "4500.00", SalesUnitPrice: "0.00", PurchaseUnitPrice: "1200.00", TaxRate: "0.1300", IsGift: true},
			},
			expense: "13800.00", wantSales: "530000.00", wantCost: "442000.00", wantNet: "74200.00",
			wantRate: "0.1400", wantBelow: true, wantStrategic: "530000.00", wantSpecial: true,
		},
		{
			id: "pa-seed-05",
			items: []methodology.PriceItem{
				{Quantity: 2, ListPrice: "195000.00", SalesUnitPrice: "160000.00", PurchaseUnitPrice: "112000.00", TaxRate: "0.1300", IsStrategic: true},
				{Quantity: 2, ListPrice: "80000.00", SalesUnitPrice: "70000.00", PurchaseUnitPrice: "48000.00", TaxRate: "0.1300"},
			},
			expense: "15800.00", wantSales: "460000.00", wantCost: "320000.00", wantNet: "124200.00",
			wantRate: "0.2700", wantBelow: false, wantStrategic: "320000.00", wantSpecial: false,
		},
	}
	for _, tc := range cases {
		got, err := methodology.CalculatePriceFinancials(tc.items, tc.expense, "0.1800")
		if err != nil {
			t.Fatalf("%s calc err: %v", tc.id, err)
		}
		if got.SalesTotal != tc.wantSales || got.PurchaseCost != tc.wantCost || got.NetMargin != tc.wantNet ||
			got.MarginRate != tc.wantRate || got.BelowRedline != tc.wantBelow ||
			got.StrategicAmount != tc.wantStrategic || got.IsSpecial != tc.wantSpecial {
			t.Fatalf("%s financials mismatch: got %+v", tc.id, got)
		}
		if _, err := methodology.CalculateTaxExcludedFinancials(tc.items, tc.expense, "0.1800"); err != nil {
			t.Fatalf("%s excl calc err: %v", tc.id, err)
		}
	}
}

// 每条连接都限定到随机测试 schema，允许真实的并发提交，绝不回落到 public。
func salesDB(t *testing.T) *gorm.DB {
	t.Helper()
	if os.Getenv("SALES_TEST_POSTGRES") != "1" {
		t.Skip("set SALES_TEST_POSTGRES=1 for PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" {
		t.Fatal("unexpected PostgreSQL configuration")
	}
	base, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	schema := "sales_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if err := base.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := base.Exec("DROP SCHEMA " + schema + " CASCADE").Error; err != nil {
			t.Error(err)
		}
		sqlDB, _ := base.DB()
		sqlDB.Close()
	})
	dsn := url.URL{Scheme: "postgres", Host: cfg.PGHost + ":" + cfg.PGPort, Path: cfg.PGDatabase, User: url.UserPassword(cfg.PGUser, cfg.PGPassword)}
	dsn.RawQuery = url.Values{"sslmode": {cfg.PGSSLMode}, "TimeZone": {"Asia/Shanghai"}, "search_path": {schema}}.Encode()
	db, err := gorm.Open(postgres.Open(dsn.String()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	t.Cleanup(func() { sqlDB.Close() })
	var current string
	if err := db.Raw("SELECT current_schema()").Scan(&current).Error; err != nil || current != schema {
		t.Fatal("invalid schema", err)
	}
	for _, file := range []string{"002_edition_rbac.sql", "006_crm_customers_360.sql", "008_sales_leads_projects.sql", "008_sales_leads_projects.sql", "009_sales_methodology_pricing.sql", "028_price_details.sql", "030_project_equipment.sql", "030_project_equipment.sql", "042_project_records.sql", "042_project_records.sql", "074_channel_operations.sql"} {
		raw, err := os.ReadFile("../../../migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		if err = db.Exec(string(raw)).Error; err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func TestPostgresSales(t *testing.T) {
	db := salesDB(t)
	deps := &shared.Deps{DB: db}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterRoutes(router.Group("/sales-test", func(c *gin.Context) {
		name := c.GetHeader("Actor")
		role := "role:sales"
		if name == "lijh" {
			role = "role:presales"
		} else if name == "chenzy" {
			role = "role:delivery"
		}
		c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:" + name, Name: name, DeptID: "dept:sales-1", RoleIDs: []string{role}})
	}), deps)
	request := func(who, method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/sales-test/sales/"+path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Actor", who)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		return w
	}
	check := func(t *testing.T, who, method, path, body string, status int) string {
		t.Helper()
		w := request(who, method, path, body)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}

	t.Run("ProjectReporting", func(t *testing.T) {
		if err := db.Exec("CREATE TABLE sys_notifications(id text,user_id text,title text,content text,biz_type text,biz_id text)").Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Exec("UPDATE sal_projects SET channel_id='secret-id',channel_name='secret-value' WHERE id='sal-p-1'").Error; err != nil {
			t.Fatal(err)
		}
		check(t, "wanghy", "GET", "projects/board?channelId=secret-id", "", 403)
		if strings.Contains(check(t, "wanghy", "GET", "projects/board", "", 200), "secret-") {
			t.Fatal("渠道字段泄漏")
		}
		check(t, "wanghy", "POST", "projects/sal-p-1/urge", "", 200)
		check(t, "fangm", "POST", "projects/sal-p-1/urge", "", 404)
		body := check(t, "wanghy", "GET", "project-report-overview", "", 200)
		if !strings.Contains(body, `"urgeCount":1`) || strings.Contains(body, "方明") || strings.Contains(body, "secret-") {
			t.Fatal("催办记录或项目范围不正确")
		}
		check(t, "wanghy", "POST", "projects/sal-p-1/channel-change", `{"toChannelId":"a","reason":"调整"}`, 403)
	})
	t.Run("SevenStageWeightedFunnel", func(t *testing.T) {
		dbq, err := filtered(db.Model(&project{}), nil, time.Now(), stageLimits{14, 30}, false)
		if err != nil {
			t.Fatal(err)
		}
		rows, err := funnel(dbq)
		if err != nil || len(rows) != 7 {
			t.Fatal(rows, err)
		}
		for i, row := range rows {
			if row.Stage != stages[i] || row.Count != []int{1, 1, 1, 2, 1, 1, 1}[i] {
				t.Fatal(rows)
			}
		}
		if rows[3].Amount != 84200000 || rows[3].WeightedAmount != 50520000 {
			t.Fatal(rows)
		}
		if err := db.Exec("UPDATE sal_projects SET win_rate=25 WHERE id='sal-p-1'; UPDATE sal_projects SET stage_active=false WHERE id='sal-p-7'").Error; err != nil {
			t.Fatal(err)
		}
		active := check(t, "wanghy", "GET", "projects/board", "", 200)
		all := check(t, "wanghy", "GET", "projects/board?includePaused=true", "", 200)
		if strings.Contains(active, "sal-p-7") || !strings.Contains(all, "sal-p-7") || strings.Contains(all, "方明") {
			t.Fatal("paused project visibility or owner scope mismatch")
		}
		body := check(t, "wanghy", "GET", "funnel?includePaused=true", "", 200)
		if !strings.Contains(body, `"weightedAmount":53000.00`) || !strings.Contains(body, `"totalCount":4`) {
			t.Fatal(body)
		}
		if err := db.Exec("UPDATE sal_projects SET stage_active=true WHERE id='sal-p-7'").Error; err != nil {
			t.Fatal(err)
		}
	})

	t.Run("ScopeBoardAndWarnings", func(t *testing.T) {
		body := check(t, "wanghy", "GET", "projects/board", "", 200)
		if strings.Contains(body, "方明") || !strings.Contains(body, "迈瑞医疗") || !strings.Contains(body, `"achievementRate":null`) {
			t.Fatal(body)
		}
		if err := db.Exec(`CREATE TABLE tgt_sales_targets(owner_id text,year int,product_target_wan numeric,renew_target_wan numeric);
 INSERT INTO tgt_sales_targets VALUES('user:wanghy',extract(year from current_date),90,10),('user:fangm',extract(year from current_date),30,0)`).Error; err != nil {
			t.Fatal(err)
		}
		body = check(t, "wanghy", "GET", "projects/board?deptId=dept:sales-1&ownerId=user:wanghy&customerId=sal-c-6&stage=3-3&winStatus=必签&riskType=无风险&isKeyProject=true&isIronTriangle=true&vendorBrand=深信服&signBucket=this_week&keyword=迈瑞", "", 200)
		if !strings.Contains(body, `"targetAmount":1000000.00`) || !strings.Contains(body, `"thisWeek":{"count":1,"amount":588000.00}`) || strings.Contains(body, "鹏城医院") {
			t.Fatal(body)
		}
		body = check(t, "lijh", "GET", "projects/board", "", 200)
		if !strings.Contains(body, "同泰基金") || strings.Contains(body, "元征科技") {
			t.Fatal(body)
		}
		check(t, "lijh", "POST", "leads/sal-l-2/claim", "", 403)
		check(t, "fangm", "PATCH", "projects/sal-p-1/quick-strategy", `{"riskType":"竞争"}`, 404)
		body = check(t, "wanghy", "GET", "warnings?stagnation=30d", "", 200)
		if !strings.Contains(body, "鹏城医院") || strings.Contains(body, "思乐数据") || !strings.Contains(body, `"meeting14":[]`) {
			t.Fatal(body)
		}
	})

	t.Run("CreateAndPatch", func(t *testing.T) {
		check(t, "wanghy", "POST", "projects", `{"riskType":"  "}`, 400)
		body := check(t, "wanghy", "POST", "projects", `{"name":"分支升级","customerName":"星网","expectedAmount":99,"riskType":"流程","products":[{"vendorBrand":"A","productModel":"X","quantity":3,"unitPrice":1.23},{"vendorBrand":"B","productModel":"Y","quantity":2,"unitPrice":2.01}]}`, 200)
		var out struct{ Data project }
		if err := json.Unmarshal([]byte(body), &out); err != nil || out.Data.ExpectedAmount != 771 {
			t.Fatal(body, err)
		}
		path := "projects/" + out.Data.ID + "/quick-strategy"
		check(t, "wanghy", "PATCH", path, `{"riskType":" "}`, 400)
		body = check(t, "wanghy", "PATCH", path, `{"riskType":"技术","strategyPlan":"安排测试","nextPlan":"回访","winStatus":"可控"}`, 200)
		if !strings.Contains(body, "安排测试") || !strings.Contains(body, "高风险") {
			t.Fatal(body)
		}
		var count int64
		if err := db.Model(&track{}).Where("project_id=?", out.Data.ID).Count(&count).Error; err != nil || count != 2 {
			t.Fatal(count, err)
		}
		body = check(t, "wanghy", "GET", "warnings?keyword=星网", "", 200)
		if !strings.Contains(body, `"A":{"count":1,"amount":3.69}`) || !strings.Contains(body, `"B":{"count":1,"amount":4.02}`) {
			t.Fatal(body)
		}
	})

	t.Run("ProjectRecords", func(t *testing.T) {
		path := "projects/sal-p-1"
		body := `{"driver":"扩容","background":"系统迁移","riskDetail":"预算待确认","strategyPlan":"分批","nextPlan":"核对","collaboration":{"coachCriteriaChecks":[true,false],"forecastMonth":"2027-02"},"items":[{"brand":"测试","productName":"测试设备","ownerGroup":"安全","salesScene":"迁移","qty":2,"unitPrice":10.12}]}`
		check(t, "wanghy", "PATCH", path, body, 200)
		check(t, "wanghy", "PATCH", path, `{"collaboration":{"forecastBucket":"本月冲刺"}}`, 200)
		got := check(t, "wanghy", "GET", "projects/board", "", 200)
		for _, key := range []string{"扩容", "系统迁移", "预算待确认", "分批", "核对", "本月冲刺", "2027-02", "coachCriteriaChecks", "测试设备", "安全", "迁移", "20.24"} {
			if !strings.Contains(got, key) {
				t.Fatalf("missing %s", key)
			}
		}
	})
	t.Run("EquipmentReplacement", func(t *testing.T) {
		path := "projects/sal-p-1"
		body := `{"expectedAmount":9999,"items":[{"brand":"甲厂","productName":"交换机","model":"A","spec":"48口","invoiceName":"网络设备","qty":3,"unitPrice":12.34,"taxRate":13,"serviceYears":3,"listPrice":20,"costPrice":8,"isStrategic":true},{"brand":"乙厂","model":"B","qty":2,"unitPrice":11,"isGift":true}]}`
		check(t, "fangm", "PATCH", path, body, 404)
		check(t, "wanghy", "PATCH", path, `{"items":[]}`, 400)
		check(t, "wanghy", "PATCH", path, `{"items":[{"brand":"甲","model":"A","qty":1,"taxRate":101}]}`, 400)
		result := check(t, "wanghy", "PATCH", path, body, 200)
		for _, s := range []string{`"expectedAmount":37.02`, `"vendorBrands":["甲厂","乙厂"]`, `"brand":"甲厂"`, `"productName":"交换机"`, `"qty":3`, `"subtotal":0.00`} {
			if !strings.Contains(result, s) {
				t.Fatal(s, result)
			}
		}
		if strings.Contains(result, "costPrice") {
			t.Fatal("cost leaked")
		}
		board := check(t, "wanghy", "GET", "projects/board?vendorBrand=甲厂", "", 200)
		if !strings.Contains(board, "48口") || !strings.Contains(board, `"taxRate":13.00`) {
			t.Fatal(board)
		}
		if err := db.Exec("ALTER TABLE sal_project_tracks ADD CONSTRAINT reject_equipment CHECK (project_id <> 'sal-p-1' OR action <> '更新策略') NOT VALID").Error; err != nil {
			t.Fatal(err)
		}
		replacement := `{"products":[{"vendorBrand":"替换","productModel":"X","quantity":2,"unitPrice":0.01}]}`
		check(t, "wanghy", "PATCH", path, replacement, 500)
		if err := db.Exec("ALTER TABLE sal_project_tracks DROP CONSTRAINT reject_equipment").Error; err != nil {
			t.Fatal(err)
		}
		if got := check(t, "wanghy", "GET", "projects/board?vendorBrand=甲厂", "", 200); !strings.Contains(got, "48口") {
			t.Fatal("partial replacement")
		}
		if got := check(t, "wanghy", "PATCH", path, replacement, 200); !strings.Contains(got, `"expectedAmount":0.02`) || strings.Contains(got, "甲厂") {
			t.Fatal(got)
		}
	})
	t.Run("ReturnAndReclaim", func(t *testing.T) {
		path := "leads/sal-l-3/"
		check(t, "wanghy", "POST", path+"claim", "", 200)
		check(t, "wanghy", "POST", path+"comments", `{"content":"原销售跟进"}`, 200)
		check(t, "fangm", "POST", path+"return", "", 403)
		check(t, "wanghy", "POST", path+"return", "", 200)
		check(t, "wanghy", "POST", path+"return", "", 403)
		if body := check(t, "fangm", "GET", "leads?pool=public", "", 200); strings.Contains(body, "原销售跟进") || !strings.Contains(body, "sal-l-3") {
			t.Fatal(body)
		}
		check(t, "fangm", "POST", path+"claim", "", 200)
		check(t, "wanghy", "POST", "leads/sal-l-6/return", "", 403)
	})
	t.Run("CustomWarnings", func(t *testing.T) {
		if err := db.Exec(`UPDATE sys_sales_methodology_configs SET config_json=config_json || '{"stageWarnDays":3,"stageEscalationDays":5}'::jsonb`).Error; err != nil {
			t.Fatal(err)
		}
		defer db.Exec(`UPDATE sys_sales_methodology_configs SET config_json=config_json || '{"stageWarnDays":14,"stageEscalationDays":30}'::jsonb`)
		for _, path := range []string{"projects/board?onlyStagnant=true&customerId=sal-c-6", "warnings?stagnation=14d&customerId=sal-c-6"} {
			body := check(t, "wanghy", "GET", path, "", 200)
			if !strings.Contains(body, `"escalationLevel":"meeting14"`) {
				t.Fatal(body)
			}
		}
		if body := check(t, "wanghy", "GET", "warnings?stagnation=30d&customerId=sal-c-6", "", 200); strings.Contains(body, "sal-p-6") {
			t.Fatal(body)
		}
	})
	t.Run("RestoreLifecycle", func(t *testing.T) {
		if err := db.Exec(`INSERT INTO sal_project_checkpoints(project_id,stage_code,checkpoint_key,checked,checked_by,note,selected_tags) VALUES ('sal-p-1','1-1','step1',true,'seller','回访完成','["确认"]');
        INSERT INTO sal_project_analyses(project_id,trend_json) VALUES ('sal-p-1','{"win":{"achieved":true,"content":"已立项"}}');
        INSERT INTO sal_project_closing_summaries(project_id,result_type,summary_text,created_by) VALUES ('sal-p-7','won','交付完成','seller')`).Error; err != nil {
			t.Fatal(err)
		}
		for _, who := range []string{"wanghy", "fangm"} {
			body := check(t, who, "GET", "projects/board", "", 200)
			for _, want := range []string{"stageChecks", "回访完成", "selectedTags", "analysisEntries", "已立项", "closingSummary", "交付完成"} {
				if strings.Contains(body, want) != (who == "wanghy") {
					t.Fatal(who, want)
				}
			}
		}
	})
	t.Run("IronTeamAndArchive", func(t *testing.T) {
		body := check(t, "wanghy", "POST", "projects", `{"isIronTriangle":true,"name":"协作项目","customerName":"深圳市思乐数据技术有限公司","riskType":"无风险","followMode":"配合跟进","projectType":"过单","products":[{"vendorBrand":"品牌","productModel":"设备","quantity":1,"unitPrice":9}]}`, 200)
		var out struct{ Data project }
		if json.Unmarshal([]byte(body), &out) != nil || out.Data.PreSalesOwnerID != "user:lijh" || out.Data.DeliveryOwnerID != "user:chenzy" {
			t.Fatal(body)
		}
		id := out.Data.ID
		check(t, "wanghy", "PATCH", "projects/"+id, `{"collaboration":{"handoverSigned":true,"pocMeetings":{"kickoff":true}}}`, 200)
		for _, who := range []string{"wanghy", "lijh", "chenzy", "fangm"} {
			got := check(t, who, "GET", "projects/board?keyword=协作项目", "", 200)
			for _, value := range []string{id, "handoverSigned", "kickoff", "配合跟进", "过单"} {
				if strings.Contains(got, value) != (who != "fangm") {
					t.Fatal(who, value)
				}
			}
		}
		if err := db.Exec("UPDATE sal_projects SET stage='lost',stage_active=false WHERE id=?", id).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Exec("INSERT INTO sal_project_closing_summaries(project_id,result_type,reason_code,summary_text,created_by) VALUES (?,'lost','竞标','预算取消','user:wanghy')", id).Error; err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(check(t, "wanghy", "GET", "projects/board?includePaused=true", "", 200), "预算取消") || strings.Contains(check(t, "wanghy", "GET", "projects/board", "", 200), "预算取消") {
			t.Fatal("归档项目读取错误")
		}
		check(t, "wanghy", "PATCH", "projects/"+id, `{"driver":"改写"}`, 400)
	})
	t.Run("BindAndEdit", func(t *testing.T) {
		payload := `{"name":"新增项目","customerName":"深圳市思乐数据技术有限公司","riskType":"无风险","products":[{"vendorBrand":"华为","productModel":"S1","quantity":1,"unitPrice":2}]}`
		check(t, "fangm", "POST", "projects", strings.Replace(payload, "思乐", "思 乐", 1), 404)
		check(t, "fangm", "POST", "leads", `{"title":"试用","customerName":"客户","customerId":"sal-c-fake","source":"行业"}`, 404)
		if err := db.Exec(`UPDATE sys_sales_methodology_configs SET config_json=jsonb_set(config_json,'{stages,0,winRate}','17')`).Error; err != nil {
			t.Fatal(err)
		}
		defer db.Exec(`UPDATE sys_sales_methodology_configs SET config_json=jsonb_set(config_json,'{stages,0,winRate}','20')`)
		body := check(t, "wanghy", "POST", "projects", payload, 200)
		if !strings.Contains(body, `"winRate":17`) {
			t.Fatal("initial rate did not follow methodology")
		}
		var out struct{ Data project }
		if json.Unmarshal([]byte(body), &out) != nil || out.Data.CustomerID != "crm:002082" {
			t.Fatal(body)
		}
		path := "projects/" + out.Data.ID
		check(t, "wanghy", "PATCH", path, `{"name":"项目更名","expectedSignDate":"2027-06-01","isKeyProject":true}`, 200)
		body = check(t, "wanghy", "GET", "projects/board?keyword=项目更名", "", 200)
		if !strings.Contains(body, "2027-06-01") || !strings.Contains(body, `"isKeyProject":true`) {
			t.Fatal(body)
		}
		check(t, "fangm", "POST", "projects", strings.Replace(payload, "{", `{"customerId":"crm:002082",`, 1), 404)
	})
	t.Run("ConversionRollback", func(t *testing.T) {
		// 在事务最后一步拒绝留痕，确认线索和两张项目表均未留下部分结果。
		if err := db.Exec("ALTER TABLE sal_project_tracks ADD CONSTRAINT test_track CHECK (action <> '线索转立项')").Error; err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if err := db.Exec("ALTER TABLE sal_project_tracks DROP CONSTRAINT test_track").Error; err != nil {
				t.Error(err)
			}
		})
		check(t, "wanghy", "POST", "leads/sal-l-4/convert", `{"name":"回滚检查","products":[{"vendorBrand":"A","productModel":"rollback","quantity":2,"unitPrice":1.5}]}`, 500)
		var ok bool
		err := db.Raw(`SELECT EXISTS(SELECT FROM sal_leads WHERE id='sal-l-4' AND status='跟进中' AND converted_project_id IS NULL)
            AND NOT EXISTS(SELECT FROM sal_projects WHERE name='回滚检查')
            AND NOT EXISTS(SELECT FROM sal_project_products WHERE product_model='rollback')`).Scan(&ok).Error
		if err != nil || !ok {
			t.Fatal("incomplete rollback", err)
		}
	})

	t.Run("BindConvertedProspect", func(t *testing.T) {
		var lead struct{ Data struct{ ID string } }
		raw := check(t, "wanghy", "POST", "leads", `{"title":"客户补录","customerName":"待补录线索","source":"展会"}`, 200)
		if err := json.Unmarshal([]byte(raw), &lead); err != nil {
			t.Fatal(err)
		}
		leadPath := "leads/" + lead.Data.ID
		check(t, "wanghy", "POST", leadPath+"/claim", "", 200)
		var converted struct{ Data struct{ ProjectID string } }
		if err := json.Unmarshal([]byte(check(t, "wanghy", "POST", leadPath+"/convert", "", 200)), &converted); err != nil {
			t.Fatal(err)
		}
		path := "projects/" + converted.Data.ProjectID
		check(t, "wanghy", "PATCH", path, `{"customerId":"crm:002083"}`, 404)
		body := check(t, "wanghy", "PATCH", path, `{"customerId":"crm:002082","customerName":"伪造名称"}`, 200)
		if !strings.Contains(body, "深圳市思乐数据技术有限公司") || strings.Contains(body, "伪造名称") {
			t.Fatal("CRM customer not linked")
		}
		check(t, "wanghy", "PATCH", path, `{"customerId":"crm:002082"}`, 400)
	})
	t.Run("ConcurrentClaimAndConversion", func(t *testing.T) {
		check(t, "wanghy", "POST", "leads", `{"title":"测试","customerName":"客户","source":"原厂","estimatedAmount":15.23}`, 200)
		body := check(t, "wanghy", "GET", "leads?pool=public", "", 200)
		if !strings.Contains(body, "sal-l-2") || strings.Contains(body, "sal-l-5") {
			t.Fatal(body)
		}
		type result struct {
			who  string
			code int
		}
		ch := make(chan result, 12)
		start := make(chan struct{})
		for i := 0; i < cap(ch); i++ {
			go func(who string) {
				<-start
				w := request(who, "POST", "leads/sal-l-1/claim", "")
				ch <- result{who, w.Code}
			}(fmt.Sprintf("seller%d", i))
		}
		close(start)
		winner := ""
		for i := 0; i < cap(ch); i++ {
			r := <-ch
			if r.code == 200 && winner == "" {
				winner = r.who
			} else if r.code != 409 {
				t.Errorf("unexpected result: %+v", r)
			}
		}
		if winner == "" {
			t.Fatal("no winner")
		}
		check(t, "wanghy", "POST", "leads/sal-l-1/convert", "", 404)
		if err := db.Exec(`CREATE TABLE sys_business_rule_sets(rule_key text PRIMARY KEY,payload jsonb);
 INSERT INTO sys_business_rule_sets VALUES ('crm','{"leadRecycleDays":5}');
 UPDATE sal_leads SET updated_at=now()-interval '6 days' WHERE id='sal-l-1'`).Error; err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(check(t, winner, "GET", "leads?pool=mine", "", 200), `"recycleOverdue":true`) {
			t.Fatal("线索预警未生效")
		}
		check(t, winner, "POST", "leads/sal-l-1/comments", `{"content":"已预约"}`, 200)
		body = check(t, winner, "GET", "leads?pool=mine", "", 200)
		if !strings.Contains(body, "已预约") {
			t.Fatal(body)
		}
		body = check(t, winner, "POST", "leads/sal-l-1/convert", "", 200)
		if !strings.Contains(body, `"stage":"1-1"`) || !strings.Contains(body, `"winRate":20`) || !strings.Contains(body, `"expectedAmount":850000.00`) {
			t.Fatal(body)
		}
		body = check(t, "wanghy", "GET", "leads?pool=mine", "", 200)
		if !strings.Contains(body, `"convertedProjectCode":"PRJ-2026-001"`) {
			t.Fatalf("expected convertedProjectCode PRJ-2026-001 in leads response: %s", body)
		}
		check(t, winner, "POST", "leads/sal-l-1/convert", "", 409)
		check(t, "fangm", "POST", "leads/sal-l-2/claim", "", 200)
	})
}
