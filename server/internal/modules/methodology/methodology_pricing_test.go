package methodology

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/minio/minio-go/v7"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

type attachmentTransport func(*http.Request) (*http.Response, error)

func (fn attachmentTransport) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }

func TestCalculatePriceFinancials(t *testing.T) {
	paid := PriceItem{Quantity: 2, SalesUnitPrice: "500.10", PurchaseUnitPrice: "350.05", TaxRate: "0.13", IsStrategic: true}
	gift := PriceItem{Quantity: 3, SalesUnitPrice: "99.98", PurchaseUnitPrice: "50.01", IsGift: true, IsStrategic: true, TaxRate: "0.06"}
	for _, tc := range []struct {
		name                                       string
		items                                      []PriceItem
		expense, sales, cost, net, rate, strategic json.Number
		below                                      bool
	}{
		{"常规报价", []PriceItem{paid}, "50.10", "1000.20", "700.10", "250.00", "0.2500", "1000.20", false},
		{"低毛利", []PriceItem{paid}, "200.10", "1000.20", "700.10", "100.00", "0.1000", "1000.20", true},
		{"赠送硬件全额扣成本及混合税率", []PriceItem{paid, gift}, "50.10", "1000.20", "850.13", "99.97", "0.1000", "1000.20", true},
		{"全赠零销售额", []PriceItem{gift}, "2.00", "0.00", "150.03", "-152.03", "0.0000", "0.00", true},
		{"等于红线", []PriceItem{{Quantity: 1, SalesUnitPrice: "1000", PurchaseUnitPrice: "820"}}, "0", "1000.00", "820.00", "180.00", "0.1800", "0.00", false},
		{"四舍五入前低于红线", []PriceItem{{Quantity: 1, SalesUnitPrice: "1000", PurchaseUnitPrice: "820.01"}}, "0", "1000.00", "820.01", "179.99", "0.1800", "0.00", true},
		{"超过浮点精确整数范围", []PriceItem{{Quantity: 1, SalesUnitPrice: "9007199254740993.11", PurchaseUnitPrice: "9007199254740993.10"}}, "0", "9007199254740993.11", "9007199254740993.10", "0.01", "0.0000", "0.00", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := CalculatePriceFinancials(tc.items, tc.expense, "0.1800")
			if err != nil || got.SalesTotal != tc.sales || got.PurchaseCost != tc.cost || got.NetMargin != tc.net || got.MarginRate != tc.rate || got.BelowRedline != tc.below || got.StrategicAmount != tc.strategic {
				t.Fatalf("got %+v, %v", got, err)
			}
		})
	}
	for _, bad := range []PriceItem{{Quantity: -1, IsGift: true, PurchaseUnitPrice: "100"}, {Quantity: 1, IsGift: true}, {Quantity: 1, PurchaseUnitPrice: "0.001", SalesUnitPrice: "5"}, {Quantity: 2, PurchaseUnitPrice: "9999999999999999.99", IsGift: true}} {
		if _, err := CalculatePriceFinancials([]PriceItem{bad}, "0", "0.18"); err == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
}

func TestCalculateTaxExcludedAndPreviewRoute(t *testing.T) {
	items := []PriceItem{
		{Quantity: 2, ListPrice: "1130.00", SalesUnitPrice: "1130.00", PurchaseUnitPrice: "791.00", TaxRate: "0.13", IsStrategic: true},
		{Quantity: 1, ListPrice: "106.00", SalesUnitPrice: "106.00", PurchaseUnitPrice: "63.60", TaxRate: "0.06", IsGift: true},
	}
	excl, err := CalculateTaxExcludedFinancials(items, "50.00", "0.1800")
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	// 不含税销售 = 2 * 1000 = 2000.00；不含税采购 = 2 * 700 + 1 * 60 = 1460.00；净毛利 = 2000 - 1460 - 50 = 490.00；毛利率 = 490 / 2000 = 0.2450
	if excl.SalesTotal != "2000.00" || excl.PurchaseCost != "1460.00" || excl.NetMargin != "490.00" || excl.MarginRate != "0.2450" || excl.BelowRedline {
		t.Fatalf("unexpected excl financials: %+v", excl)
	}

	// 验证脱敏方法严格隐藏所有采购与毛利字段
	a := Approval{
		ID:                   "pa-mask",
		Financials:           excl,
		PurchaseDiscountRate: "0.6000",
		Excl:                 &excl,
		Items:                items,
		Payments:             []Payment{{SupplierName: "深信服", PurchaseAmount: "1460.00"}},
	}
	a.mask()
	encoded, err := json.Marshal(a)
	if err != nil {
		t.Fatal(err)
	}
	s := string(encoded)
	if strings.Contains(s, "purchase") || strings.Contains(s, "marginRate") || strings.Contains(s, "netMargin") || strings.Contains(s, `"excl"`) {
		t.Fatalf("masked approval leaked sensitive keys: %s", s)
	}

	// 验证状态过滤映射与 /calculate 预览接口（同时验证 /sales/price-approvals 与 /pricing/approvals 两条路由）
	if mapPriceStatusFilter("审批完成") != "approved" || mapPriceStatusFilter("审批中") != "pending" || mapPriceStatusFilter("全部") != "" {
		t.Fatal("status filter mapping mismatch")
	}
	gin.SetMode(gin.TestMode)
	router := gin.New()
	u := &shared.AuthUser{ID: "owner", Name: "销售", IsAdmin: true}
	deps := &shared.Deps{Perm: &testPerm{unmask: true}, Features: &features{price: true}}
	group := router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(group, deps)

	reqBody := `{"taxMode":"excl","estimatedExpenseAmount":50,"companyMarginRedline":18,"items":[{"brand":"深信服","model":"AF-1000","qty":2,"listPrice":1130,"unitPrice":1130,"costPrice":791,"taxRate":13,"isStrategic":true},{"brand":"华为","model":"SVC","qty":1,"listPrice":106,"unitPrice":106,"costPrice":63.6,"taxRate":6,"isGift":true}]}`
	for _, endpoint := range []string{"/api/v1/sales/price-approvals/calculate", "/api/v1/pricing/approvals/calculate"} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest("POST", endpoint, strings.NewReader(reqBody))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("%s returned %d: %s", endpoint, w.Code, w.Body.String())
		}
		var env struct {
			Code int `json:"code"`
			Data struct {
				TaxMode string     `json:"taxMode"`
				Incl    Financials `json:"incl"`
				Excl    Financials `json:"excl"`
			} `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil || env.Code != 0 {
			t.Fatalf("invalid preview envelope: %s", w.Body.String())
		}
		if env.Data.TaxMode != "excl" || env.Data.Excl.SalesTotal != "2000.00" || env.Data.Excl.NetMargin != "490.00" || env.Data.Incl.SalesTotal != "2260.00" {
			t.Fatalf("unexpected preview calc: %+v", env.Data)
		}
	}
}

func seedConfig(t *testing.T) Config {
	t.Helper()
	b, err := os.ReadFile("../../../migrations/009_sales_methodology_pricing.sql")
	if err != nil {
		t.Fatal(err)
	}
	parts := strings.Split(string(b), "$c631s$")
	var cfg Config
	if len(parts) != 3 || json.Unmarshal([]byte(parts[1]), &cfg) != nil || len(cfg.AnalysisItems) != 14 || validateConfig(cfg) != nil {
		t.Fatal("invalid C631S seed")
	}
	return cfg
}
func TestLockedSigningStage(t *testing.T) {
	for name, change := range map[string]func(*Config){
		"删除":   func(c *Config) { c.Stages = c.Stages[:6] },
		"改名":   func(c *Config) { c.Stages[6].Title = "待签约" },
		"改权重":  func(c *Config) { c.Stages[6].WinRate = 99 },
		"解锁":   func(c *Config) { c.Stages[6].Locked = false },
		"改终态键": func(c *Config) { c.Stages[6].StageKey = "丢单/取消" },
		"提前签约": func(c *Config) { c.Stages[1].WinRate = 100 },
		"重复阶段": func(c *Config) { c.Stages[1] = c.Stages[0] },
	} {
		t.Run(name, func(t *testing.T) {
			cfg := seedConfig(t)
			change(&cfg)
			if validateConfig(cfg) == nil {
				t.Fatal("expected rejection")
			}
		})
	}
	cfg := seedConfig(t)
	cfg.Stages[0].Title = "定制需求"
	if err := validateConfig(cfg); err != nil {
		t.Fatal(err)
	}
}

type features struct {
	shared.FeatureChecker
	disableDaily bool
	price        bool
	edition      string
}

func (f *features) IsEnabled(_ context.Context, key string) bool {
	switch key {
	case "synergy.dailyReport":
		return !f.disableDaily
	case "commerce.salesContract":
		return f.edition == "elite" || f.edition == "pro" || f.edition == "enterprise"
	case "commerce.purchase", "commerce.finance", "consign.pmpDelivery", "sales.ironTriangle":
		return f.edition == "" || f.edition == "pro" || f.edition == "enterprise"
	case "sales.priceApproval":
		return f.price
	case "integration.erpFinance":
		return f.edition == "enterprise"
	}
	return true
}

func (f *features) RequireFeature(key string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !f.IsEnabled(c.Request.Context(), key) {
			c.AbortWithStatus(403)
		}
	}
}
func (p *testPerm) RequireAction(resource, action string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !p.HasAction(c.Request.Context(), shared.CurrentUser(c), resource, action) {
			c.AbortWithStatus(403)
		}
	}
}

func TestStageGates(t *testing.T) {
	if _, err := activeIndex(project{Stage: "3-3"}); err == nil || !strings.Contains(err.Error(), "暂停") {
		t.Fatal("paused project advanced")
	}
	p := project{StageActive: true, Stage: "3-3", IsIronTriangle: true}
	s := service{&shared.Deps{Features: &features{}}}
	// nil DB 确保关闭特性时连审批表都不会查询。
	if err := s.CheckProjectPricingGate(context.Background(), nil, &p); err != nil {
		t.Fatal(err)
	}
	cfg := seedConfig(t)
	for _, tc := range []struct {
		index   int
		enabled bool
		missing string
	}{{0, true, "ATI"}, {4, true, "ATB"}, {0, false, ""}, {3, true, ""}} {
		stage := cfg.Stages[tc.index]
		checks := map[string]bool{}
		for _, cp := range stage.Checkpoints {
			if cp.Required {
				checks[cp.ID] = true
			}
		}
		err := checkStage(p, stage, tc.index, checks, tc.enabled)
		if tc.missing == "" && err != nil || tc.missing != "" && (err == nil || !strings.Contains(err.Error(), tc.missing)) {
			t.Errorf("gate %+v: %v", tc, err)
		}
		checks[tc.missing] = true
		if err = checkStage(p, stage, tc.index, checks, tc.enabled); err != nil {
			t.Error(err)
		}
	}
	err := checkStage(p, cfg.Stages[0], 0, nil, false)
	if err == nil || !strings.Contains(err.Error(), "客户需求明确") || !strings.Contains(err.Error(), "时间规划清晰") {
		t.Fatalf("missing list: %v", err)
	}
}

func TestWinGrade(t *testing.T) {
	cfg := seedConfig(t)
	a := Analysis{Entries: map[string]Entry{}, WCount: 99, FCount: 99, WinGrade: "fake"}
	for _, item := range cfg.AnalysisItems {
		a.Entries[item.ID] = Entry{Achieved: true}
	}
	if err := scoreAnalysis(cfg, &a); err != nil || a.WinGrade != "1W3F" || a.WinLevel != "高赢率" {
		t.Fatalf("grade %s: %v", a.WinGrade, err)
	}
	for i, d := range cfg.AnalysisItems {
		if d.Section == "winForce" && d.IsCenterCore {
			cfg.AnalysisItems[i].Enabled = false
		}
	}
	if err := scoreAnalysis(cfg, &a); err != nil || a.WinGrade != "0W3F" || a.WinLevel != "中赢率" {
		t.Fatalf("disabled: %s %v", a.WinGrade, err)
	}
}

type testPerm struct {
	shared.PermissionEnforcer
	unmask    bool
	canSubmit bool
}

func (p *testPerm) HasAction(_ context.Context, u *shared.AuthUser, r, a string) bool {
	return u.IsAdmin || r == "sales.priceApproval" && a == "submitPrice" && p.canSubmit && u.ID == "owner" || r == "sales.projects" && (a == "view" || a == "update" && u.ID == "owner") || r == "field" && a == "unmaskAmount" && p.unmask
}
func (p *testPerm) ApplyDataScope(db *gorm.DB, u *shared.AuthUser, cols shared.ScopeColumns) *gorm.DB {
	return (&rbac.Module{}).ApplyDataScope(db, u, cols)
}

type auditLog struct{ count int }

func (a *auditLog) Record(_ context.Context, _ *shared.AuthUser, _, _, _ string, _ map[string]any, _ string) {
	a.count++
}

// 在专用库的独立事务内运行，包含 DDL、工作流待办及日报的所有变更均回滚。
func TestPostgresRoutes(t *testing.T) {
	if os.Getenv("METHODOLOGY_TEST_POSTGRES") != "1" {
		t.Skip("set METHODOLOGY_TEST_POSTGRES=1 for PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGUser != "zhonganoa_app" || cfg.PGDatabase != "zhonganoa" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	tx := db.Begin()
	defer tx.Rollback()
	run := func(query string) {
		t.Helper()
		if err := tx.Exec(query).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := "be9_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	run("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema)
	for _, name := range []string{"004_workflow_engine.sql", "005_synergy_portal_reports.sql", "006_crm_customers_360.sql", "008_sales_leads_projects.sql", "009_sales_methodology_pricing.sql", "009_sales_methodology_pricing.sql", "010_commerce_contracts_finance.sql", "022_synergy_records.sql", "025_commerce_fulfillment.sql", "028_price_details.sql", "028_price_details.sql", "030_project_equipment.sql", "030_project_equipment.sql", "042_project_records.sql", "042_project_records.sql", "049_price_vouchers.sql", "049_price_vouchers.sql"} {
		b, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		run(string(b))
	}
	run(`INSERT INTO sal_projects(id,project_no,name,customer_name,owner_id,owner_name,dept_id,dept_name,stage,win_rate,expected_amount,risk_type)
 SELECT id,id,'项目','客户',CASE WHEN id='other' THEN 'other' ELSE 'owner' END,'销售','d','部门','3-3',90,1000,'无风险'
 FROM unnest(ARRAY['p','x','other','normal','reject']) AS id;
 UPDATE sal_projects SET pre_sales_owner_id='tech' WHERE id='p';`)
	perm, flags, audit := &testPerm{}, &features{price: true}, &auditLog{}
	deps := &shared.Deps{DB: tx, Perm: perm, Features: flags, Audit: audit}
	u := &shared.AuthUser{ID: "owner", Name: "销售", IsAdmin: true, DataScope: shared.ScopeSelfOnly}
	router := gin.New()
	group := router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(group, deps)
	workflow.NewModule(deps).RegisterRoutes(group)
	commerce.RegisterRoutes(group, deps)
	operation.RegisterRoutes(group, deps)
	call := func(method, path, body string, status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, "/api/v1/"+path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, r)
		var envelope struct {
			Data    json.RawMessage
			Message string
		}
		if w.Code != status || json.Unmarshal(w.Body.Bytes(), &envelope) != nil {
			t.Fatalf("%s %s returned %d: %.350s", method, path, w.Code, w.Body.String())
		}
		if status != 200 {
			return envelope.Message
		}
		return string(envelope.Data)
	}
	t.Run("BusinessRules", func(t *testing.T) { testRuleRoutes(t, tx, u, call, run) })
	configPath := "sales/methodology/config"
	raw := call("GET", configPath, "", 200)
	saved := call("PUT", configPath, strings.Replace(raw, "需求识别", "需求确认", 1), 200)
	if !strings.Contains(saved, `"version":2`) && !strings.Contains(saved, `"version": 2`) || audit.count != 1 {
		t.Fatalf("config version or audit %.150s", saved)
	}
	call("PUT", configPath, strings.ReplaceAll(raw, "合同签约", "绕开签约"), 400)
	u.IsAdmin = false
	call("PUT", configPath, raw, 403)
	base := "sales/projects/p/"
	call("GET", "sales/projects/other/analysis", "", 404)
	u.ID, u.DataScope = "tech", shared.ScopeBusinessRelated
	call("GET", base+"analysis", "", 200)
	call("POST", base+"stage-switch", `{"active":false}`, 403)
	call("GET", "sales/projects/other/analysis", "", 404)
	u.ID, u.DataScope = "owner", shared.ScopeSelfOnly
	call("POST", base+"stage-switch", `{"active":false}`, 200)
	if msg := call("POST", base+"advance-stage", "", 400); !strings.Contains(msg, "暂停") {
		t.Fatal(msg)
	}
	call("POST", base+"stage-switch", `{"active":true}`, 200)
	call("POST", base+"advance-stage", "", 400)
	preset := seedConfig(t)
	entries := map[string]Entry{}
	for _, item := range preset.AnalysisItems {
		entries[item.ID] = Entry{Content: "项目分析", Achieved: true}
	}
	payload, err := json.Marshal(Analysis{Entries: entries})
	if err != nil {
		t.Fatal(err)
	}
	call("PUT", base+"analysis", string(payload), 200)
	var risk string
	if err := tx.Table("sal_projects").Select("risk_detail").Where("id='p'").Scan(&risk).Error; err != nil || risk != "项目分析" {
		t.Fatal(err, risk)
	}
	var analysis Analysis
	if err := json.Unmarshal([]byte(call("GET", base+"analysis", "", 200)), &analysis); err != nil || len(analysis.Entries) != 14 {
		t.Fatal(analysis, err)
	}
	call("POST", "sales/projects/other/attachments", "", 404)
	call("POST", base+"attachments", "", 400)
	t.Run("Attachment", func(t *testing.T) {
		var key string
		mock := attachmentTransport(func(r *http.Request) (*http.Response, error) {
			if r.Method != "PUT" || !strings.HasPrefix(r.URL.Path, "/zhonganoa-files/sales/attachments/") {
				t.Fatal(r.Method, r.URL.Path)
			}
			key = strings.TrimPrefix(r.URL.Path, "/zhonganoa-files/")
			return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
		})
		client, err := minio.New("storage.invalid", &minio.Options{Transport: mock, Region: "us-east-1", BucketLookup: minio.BucketLookupPath})
		if err != nil {
			t.Fatal(err)
		}
		deps.Cfg = &config.Config{MinioBucket: "zhonganoa-files"}
		deps.MinIO = client
		var buf bytes.Buffer
		form := multipart.NewWriter(&buf)
		file, err := form.CreateFormFile("file", "plan.txt")
		if err != nil {
			t.Fatal(err)
		}
		_, _ = file.Write([]byte("plan"))
		_ = form.WriteField("uploader", "other")
		if err := form.Close(); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", "/api/v1/"+base+"attachments", &buf)
		req.Header.Set("Content-Type", form.FormDataContentType())
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != 200 || key == "" || strings.Contains(w.Body.String(), "other") {
			t.Fatal(w.Body.String())
		}
		var count int64
		if err := tx.Table("sal_project_attachments").Where("project_id='p' AND uploaded_by='owner' AND object_key=? AND size_bytes=4", key).Count(&count).Error; err != nil || count != 1 {
			t.Fatal(count, err)
		}
	})
	if os.Getenv("METHODOLOGY_TEST_MINIO") == "1" {
		t.Run("RealMinIOAttachment", func(t *testing.T) {
			checkRealAttachment(t, cfg, deps, router)
		})
	}
	call("POST", base+"sync-quotation", "{}", 400)
	t.Run("FollowLog", func(t *testing.T) {
		path := "sales/projects/x/"
		flags.disableDaily = true
		call("POST", path+"sync-daily-report", `{"planText":"拒绝"}`, 403)
		call("GET", path+"daily-reports", "", 403)
		call("POST", path+"follow-logs", `{"id":"deny","plan":"拒绝","syncDailyReport":true}`, 403)
		flags.disableDaily = false
		body := `{"id":"log-1","plan":"复查方案","strategy":"明确需求","operator":"冒名","syncDailyReport":true}`
		for range 2 {
			got := call("POST", path+"follow-logs", body, 200)
			if strings.Contains(got, "冒名") || !strings.Contains(got, "项目中标") {
				t.Fatal(got)
			}
		}
		call("POST", path+"follow-logs", strings.Replace(body, "明确需求", "改写", 1), 400)
		var n int64
		if err := tx.Table("sal_project_follow_logs").Where("project_id='x' AND action='follow'").Count(&n).Error; err != nil || n != 1 {
			t.Fatal(n, err)
		}
		if got := call("GET", path+"daily-reports", "", 200); !strings.Contains(got, "复查方案") {
			t.Fatal(got)
		}
		call("GET", "sales/projects/other/daily-reports", "", 404)
		call("POST", "sales/projects/other/follow-logs", body, 404)
	})
	testContractEditions(t, tx, flags, u, deps, call, run)
	// 使用 M07 的实际项目表沿七步法推进，检查业务人员无法自行通过 ATI/ATB。
	run(`UPDATE sal_projects SET owner_id='owner',is_iron_triangle=true WHERE id='sal-p-1'`)
	iron := "sales/projects/sal-p-1/"
	for i, stage := range preset.Stages[:6] {
		for _, cp := range stage.Checkpoints {
			if cp.Required {
				call("POST", iron+"checkpoints", `{"checkpointKey":"`+cp.ID+`","checked":true}`, 200)
			}
		}
		if key := reviewKey(i); key != "" {
			if msg := call("POST", iron+"advance-stage", "", 400); !strings.Contains(msg, key) {
				t.Fatal(msg)
			}
			review := `{"checkpointKey":"` + key + `","checked":true}`
			call("POST", iron+"checkpoints", review, 403)
			u.IsAdmin = true
			call("POST", iron+"checkpoints", review, 200)
			u.IsAdmin = false
		}
		call("POST", iron+"advance-stage", `{"currentStage":"`+stageCodes[i]+`","targetStage":"`+stageCodes[i+1]+`"}`, 200)
	}
	call("POST", iron+"advance-stage", "", 400)
	for _, cp := range preset.Stages[5].Checkpoints {
		if cp.Required {
			for _, id := range []string{"p", "x", "normal", "reject"} {
				call("POST", "sales/projects/"+id+"/checkpoints", `{"checkpointKey":"`+cp.ID+`","checked":true}`, 200)
			}
		}
	}
	for _, item := range preset.AnalysisItems {
		if item.Section == "winForce" && item.IsCenterCore {
			call("PUT", base+"analysis", `{"entries":{"`+item.ID+`":{"achieved":true}},"fCount":33}`, 200)
			if got := call("GET", base+"analysis", "", 200); !strings.Contains(got, "1W0F") {
				t.Fatal(got)
			}
		}
	}
	for range 2 {
		call("POST", base+"sync-daily-report", `{"date":"2026-12-26","planText":"复核报价"}`, 200)
	}
	var n int64
	if err := tx.Table("syn_daily_reports").Where("source_project_id='p'").Count(&n).Error; err != nil || n != 1 {
		t.Fatal(n, err)
	}
	path := "sales/price-approvals"
	// Project edit alone must not confer submission rights through either alias.
	call("POST", path, "{}", 403)
	call("POST", "pricing/approvals", "{}", 403)
	perm.canSubmit = true
	call("POST", path, `{"projectId":"x","items":[{"quantity":1,"salesUnitPrice":100,"purchaseUnitPrice":97}]}`, 200)
	call("POST", "sales/projects/x/advance-stage", "", 400)
	flags.price = false
	call("POST", "sales/projects/x/sync-quotation", "{}", 403)
	call("POST", "sales/projects/x/advance-stage", "", 200)
	flags.price = true
	call("POST", "sales/projects/normal/advance-stage", "", 200)
	call("POST", base+"closing-summary", `{"resultType":"won"}`, 400)
	perm.unmask = true
	run(`INSERT INTO sys_margin_redlines(product_line,vendor_brand,redline_rate) VALUES ('','原厂',0.23)`)
	body := `{"projectId":"p","expenseEstimate":10,"netMargin":99999,"redlineRate":0,"status":"approved","items":[
 {"quantity":2,"vendorBrand":"原厂","listPrice":500,"salesUnitPrice":500,"purchaseUnitPrice":350},
 {"quantity":2,"isGift":true,"salesUnitPrice":175,"purchaseUnitPrice":45}],
 "payments":[{"supplierName":"原厂","purchaseAmount":790,"paymentCycle":"30天"}]}`
	var rejected Approval
	if err := json.Unmarshal([]byte(call("POST", path, strings.Replace(body, `"projectId":"p"`, `"projectId":"reject"`, 1), 200)), &rejected); err != nil {
		t.Fatal(err)
	}
	var first workflow.Task
	if err := tx.Where("instance_id=? AND state='PENDING'", rejected.WorkflowID).Take(&first).Error; err != nil {
		t.Fatal(err)
	}
	u.ID = first.AssigneeID
	call("POST", "workflows/tasks/"+first.ID+"/action", `{"action":"reject","comment":"成本过高"}`, 200)
	u.ID = "owner"
	call("POST", "sales/projects/reject/advance-stage", "", 400)
	if rows := call("GET", path+"?projectId=reject", "", 200); !strings.Contains(rows, "rejected") {
		t.Fatal(rows)
	}
	var a Approval
	got := call("POST", path, body, 200)
	if err := json.Unmarshal([]byte(got), &a); err != nil || a.NetMargin != "200.00" || a.RedlineRate != "0.2300" || !a.BelowRedline || a.Status != "pending" || len(a.Items) != 2 {
		t.Fatal(got, err)
	}
	t.Run("PriceVoucher", func(t *testing.T) {
		run("SAVEPOINT price_voucher")
		defer run("ROLLBACK TO SAVEPOINT price_voucher")
		checkPriceVoucher(t, cfg, deps, router, u, perm, flags, a, rejected)
	})
	call("POST", base+"advance-stage", "", 400)
	for i := 0; i < 4; i++ {
		var task workflow.Task
		if err := tx.Where("instance_id=? AND state='PENDING'", a.WorkflowID).Take(&task).Error; err != nil {
			t.Fatal(err)
		}
		if i >= 2 && task.NodeName != "低毛利高管会签" {
			t.Fatal(task.NodeName)
		}
		u.ID = task.AssigneeID
		call("POST", "workflows/tasks/"+task.ID+"/action", `{"action":"approve"}`, 200)
		u.ID = "owner"
		if i < 3 {
			var status string
			if err := tx.Table("sal_price_approvals").Select("status").Where("id=?", a.ID).Row().Scan(&status); err != nil || status != "pending" {
				t.Fatalf("approval step %d: expected pending, got %q (%v)", i+1, status, err)
			}
			call("POST", base+"advance-stage", "", 400)
		}
	}
	latest := path + "/latest-by-project/p"
	run(`INSERT INTO sal_project_products(id,project_id,vendor_brand,product_model,quantity,unit_price,subtotal)
        VALUES('old-row','p','旧品牌','旧型号',1,1,1);
        UPDATE sal_price_approvals SET sales_total=999 WHERE project_id='p';`)
	call("POST", base+"sync-quotation", `{"quotationId":"`+a.ID+`"}`, 400)
	if err := tx.Table("sal_project_products").Where("project_id='p' AND id='old-row'").Count(&n).Error; err != nil || n != 1 {
		t.Fatal("equipment rollback failed", err)
	}
	run("UPDATE sal_price_approvals SET sales_total=1000 WHERE project_id='p'")
	call("POST", base+"sync-quotation", `{"quotationId":"other"}`, 400)
	if synced := call("POST", base+"sync-quotation", `{"quotationId":"`+a.ID+`"}`, 200); !strings.Contains(synced, `"syncedAmountYuan":1000`) {
		t.Fatal(synced)
	}
	if err := tx.Table("sal_projects").Where("id='p' AND expected_amount=1000").Count(&n).Error; err != nil || n != 1 {
		t.Fatal(n, err)
	}
	call("POST", base+"sync-quotation", `{"quotationId":"`+a.ID+`"}`, 200)
	var consistent bool
	if err := tx.Raw(`SELECT count(*)=2 AND sum(subtotal)=1000 AND count(*) FILTER(WHERE is_gift AND subtotal=0)=1
        AND NOT bool_or(id='old-row') AND (SELECT vendor_brands_json='["原厂"]'::jsonb FROM sal_projects WHERE id='p')
        FROM sal_project_products WHERE project_id='p'`).Scan(&consistent).Error; err != nil || !consistent {
		t.Fatal("equipment not replaced", err)
	}
	run("UPDATE sal_projects SET equipment_changed_at=clock_timestamp() WHERE id='p'")
	call("POST", base+"sync-quotation", `{"quotationId":"`+a.ID+`"}`, 400)
	call("POST", base+"advance-stage", "", 400)
	run("UPDATE sal_projects SET equipment_changed_at=NULL WHERE id='p'")
	call("POST", path+"/"+a.ID+"/action", `{"action":"cancel"}`, 400)
	call("GET", path+"/"+a.ID, "", 200)
	if got = call("GET", latest, "", 200); !strings.Contains(got, "purchaseUnitPrice") || !strings.Contains(got, "approved") || !strings.Contains(got, "30天") {
		t.Fatal(got)
	}
	u.ID, u.DataScope = "tech", shared.ScopeBusinessRelated
	for _, url := range []string{latest, path + "?projectId=p", path + "/" + a.ID} {
		if value := call("GET", url, "", 200); !strings.Contains(value, a.ID) || strings.Contains(value, "purchaseUnitPrice") || strings.Contains(value, "netMargin") {
			t.Fatal("unrelated collaborator saw cost", url)
		}
	}
	u.ID, u.DataScope = "owner", shared.ScopeSelfOnly
	run("SAVEPOINT supersede_quote")
	var newer Approval
	if err := json.Unmarshal([]byte(call("POST", path, body, 200)), &newer); err != nil {
		t.Fatal(err)
	}
	if got := call("GET", latest, "", 200); !strings.Contains(got, newer.ID) {
		t.Fatal("old approved quote superseded the newest pending quote")
	}
	call("POST", base+"sync-quotation", `{"quotationId":"`+a.ID+`"}`, 400)
	run("UPDATE wf_instances SET status='REJECTED' WHERE id='" + newer.WorkflowID + "'")
	if got := call("GET", latest, "", 200); got != "null" {
		t.Fatal("rejected quote restored old quote")
	}
	call("POST", base+"advance-stage", "", 400)
	run("ROLLBACK TO SAVEPOINT supersede_quote")
	perm.unmask = false
	for _, url := range []string{latest, path, path + "/" + a.ID} {
		got = call("GET", url, "", 200)
		if !strings.Contains(got, a.ID) || strings.Contains(got, "purchase") || strings.Contains(got, "marginRate") || strings.Contains(got, "netMargin") {
			t.Fatal(got)
		}
	}
	call("POST", base+"advance-stage", `{"targetStage":"合同签约"}`, 200)
	if err := tx.Table("sal_price_approvals").Where("id=? AND status='approved'", a.ID).Count(&n).Error; err != nil || n != 1 {
		t.Fatalf("签约时审批状态未更新: %v", err)
	}
	if err := tx.Table("sal_projects").Where("id IN ('p','x','normal') AND stage='4-1' AND win_rate=100 AND price_approved=(id='p')").Count(&n).Error; err != nil || n != 3 {
		t.Fatalf("签约状态不符 %d: %v", n, err)
	}
	form := `{"linkedProjectId":"reject","title":"重新报价","serviceType":"原厂服务","businessType":"过单","items":[{"brand":"华为","productName":"交换机","model":"S1","qty":1,"unitPrice":100,"costPrice":80,"taxRate":13}]}`
	created := call("POST", path, form, 200)
	var res struct {
		ID  string
		Row struct{ ID, Code string }
	}
	if json.Unmarshal([]byte(created), &res) != nil || res.ID == "" || res.ID != res.Row.ID || !strings.HasPrefix(res.Row.Code, "JGSP-") || strings.Contains(created, "purchase") {
		t.Fatal(created)
	}
	if got := call("GET", path+"?brand=华为&businessType=过单&serviceType=原厂服务&customer=客户", "", 200); !strings.Contains(got, res.ID) || strings.Contains(got, a.ID) {
		t.Fatal(got)
	}
	if got := call("GET", path+"/project/reject/latest", "", 200); !strings.Contains(got, res.ID) {
		t.Fatal(got)
	}
	call("POST", "sales/projects/reject/sync-quotation", `{"quotationId":"`+res.ID+`"}`, 200)
	if err := tx.Table("sal_project_products").Where("project_id='reject' AND product_name='交换机' AND product_model='S1' AND tax_rate=13 AND subtotal=100").Count(&n).Error; err != nil || n != 1 {
		t.Fatal("quote item mismatch", err)
	}
	call("POST", "sales/projects/reject/stage-switch", `{"active":false}`, 200)
	call("POST", "sales/projects/reject/closing-summary", `{"resultType":"cancelled","reasonCode":"budget","summaryText":"预算取消"}`, 200)
	call("POST", "sales/projects/reject/stage-switch", `{"active":true}`, 400)
	for range 2 {
		call("POST", "sales/projects/reject/closing-summary", `{"resultType":"cancelled","reasonCode":"budget","summaryText":"预算取消"}`, 200)
	}
	call("POST", "sales/projects/reject/closing-summary", `{"result":"loss","lossReason":"重复改写"}`, 400)
	call("POST", base+"closing-summary", `{"resultType":"won"}`, 400)
	for _, n := range []int{1001, 1000} {
		want := 200
		if n > 1000 {
			want = 400
		}
		call("POST", base+"closing-summary", `{"result":"win","actualSignAmountWan":1.25,"actualSignDate":"2026-12-26","summaryText":"`+strings.Repeat("中", n)+`"}`, want)
	}
}
