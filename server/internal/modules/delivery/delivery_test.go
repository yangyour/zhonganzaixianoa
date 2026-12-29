package delivery

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func TestComputeDeliveryGrade(t *testing.T) {
	for _, tc := range []struct {
		amount float64
		iron   bool
		want   string
	}{
		{0, false, "标准"}, {499999.99, false, "标准"}, {0, true, "A"}, {500000, false, "A"},
		{999999.99, false, "A"}, {1000000, false, "S"}, {1999999.99, true, "S"}, {2000000, true, "SS"}, {2000000, false, "SS"},
	} {
		if got := ComputeDeliveryGrade(tc.amount, tc.iron); got != tc.want {
			t.Errorf("amount=%.2f iron=%t: %s, want %s", tc.amount, tc.iron, got, tc.want)
		}
	}
}

func TestKCP(t *testing.T) {
	for _, tc := range []struct{ from, to, gate string }{
		{"启动", "执行", "kcp1"}, {"执行", "收尾", "kcp2"}, {"收尾", "复核", "kcp3"}, {"评价", "完成", "kcp4"},
	} {
		t.Run(tc.gate, func(t *testing.T) {
			for _, project := range []struct {
				grade          string
				iron, priority bool
			}{
				{"标准", false, false}, {"标准", true, true}, {"A", false, true}, {"S", false, true}, {"SS", false, true},
			} {
				o := newOrder(OrderInput{OrderType: "DELIVERY"}, &shared.AuthUser{})
				o.PMPStage, o.GradeLevel, o.IsIronTriangle = tc.from, project.grade, project.iron
				for k := range o.Checklist {
					o.Checklist[k] = true
				}
				for _, enabled := range []bool{true, false} {
					for _, passed := range []bool{false, true} {
						o.KCPGates[tc.gate] = passed
						next, err := o.nextStage(enabled)
						if enabled && project.priority && !passed {
							if err == nil || !strings.Contains(err.Error(), strings.ToUpper(tc.gate)) || next != "" {
								t.Fatalf("%+v: expected %s, got %q %v", project, tc.gate, next, err)
							}
						} else if err != nil || next != tc.to {
							t.Fatalf("%+v enabled=%t passed=%t: %q %v", project, enabled, passed, next, err)
						}
					}
				}
			}
		})
	}
}

func TestPMPChecklist(t *testing.T) {
	for typ, size := range map[string]int{"DELIVERY": 14, "POC_TEST": 10} {
		o := newOrder(OrderInput{OrderType: typ}, &shared.AuthUser{})
		if len(o.Checklist) != size {
			t.Fatalf("%s: %d checks", typ, len(o.Checklist))
		}
		for _, want := range []string{"执行", "收尾", "复核", "推送", "评价", "完成"} {
			for _, key := range required[typ][o.PMPStage] {
				delete(o.Checklist, key)
				if _, err := o.nextStage(false); err == nil {
					t.Fatalf("missing %s passed", key)
				}
				o.Checklist[key] = true
			}
			next, err := o.nextStage(false)
			if err != nil || next != want {
				t.Fatalf("%s: got %s, %v", typ, next, err)
			}
			o.PMPStage = next
		}
		if _, err := o.nextStage(false); err == nil {
			t.Fatal("advanced beyond completion")
		}
	}
}

func TestCloseoutRisk(t *testing.T) {
	o := newOrder(OrderInput{OrderType: "POC_TEST"}, &shared.AuthUser{})
	o.PMPStage = "执行"
	for k := range o.Checklist {
		o.Checklist[k] = true
	}
	for _, tc := range []struct {
		level, plan       string
		resolved, blocked bool
	}{
		{"高风险", "", false, true}, {"阻塞风险", " \t\n", false, true}, {"高风险", "切回原链路", false, false},
		{"阻塞风险", "", true, false}, {"高风险", "", true, false}, {"中风险", "", false, false},
	} {
		o.Risks = []risk{{RiskLevel: "高风险", Resolved: true}, {RiskLevel: tc.level, MitigationPlan: tc.plan, Resolved: tc.resolved}}
		next, err := o.nextStage(false)
		if (err != nil) != tc.blocked || (!tc.blocked && next != "收尾") {
			t.Errorf("%+v: %q %v", tc, next, err)
		}
	}
}

func TestAverage(t *testing.T) {
	for _, tc := range []struct {
		scores Ratings
		want   float64
	}{
		{Ratings{1, 1, 1, 1, 1, ""}, 1}, {Ratings{4, 5, 3, 5, 5, ""}, 4.4}, {Ratings{5, 5, 5, 4, 5, ""}, 4.8}, {Ratings{5, 5, 5, 5, 5, ""}, 5},
	} {
		if got := tc.scores.average(); got != tc.want {
			t.Errorf("%+v: %v, want %v", tc.scores, got, tc.want)
		}
	}
}

func TestNormalizeOrderTypeAndRoutes(t *testing.T) {
	for _, tc := range []struct {
		raw  string
		want string
		ok   bool
	}{
		{"DELIVERY", "DELIVERY", true},
		{"projectDelivery", "DELIVERY", true},
		{"POC_TEST", "POC_TEST", true},
		{"projectTest", "POC_TEST", true},
		{"invalid", "", false},
	} {
		got, ok := normalizeOrderType(tc.raw)
		if got != tc.want || ok != tc.ok {
			t.Fatalf("normalizeOrderType(%q) = (%q, %t), want (%q, %t)", tc.raw, got, ok, tc.want, tc.ok)
		}
	}

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&order{}, &risk{}, &review{}, &stakeholder{}); err != nil {
		t.Fatal(err)
	}

	gin.SetMode(gin.TestMode)
	u := &shared.AuthUser{ID: "admin-1", DeptID: "dept-1", IsAdmin: true}
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(r.Group("/api/v1"), &shared.Deps{DB: db, Features: &testFeatures{iron: true}})

	call := func(method, path, body string, wantCode int) string {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1/delivery"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)
		if w.Code != wantCode {
			t.Fatalf("%s %s: status=%d body=%s", method, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}

	delResp := call("POST", "/orders", `{"orderType":"DELIVERY","customerId":"c1","customerName":"思乐数据","serviceProviderType":"我司服务","contractAmount":1280000,"isIronTriangle":true}`, 200)
	pocResp := call("POST", "/orders", `{"orderType":"POC_TEST","customerId":"c2","customerName":"华润微电子","serviceProviderType":"原厂服务","contractAmount":0,"isIronTriangle":false}`, 200)

	var delOut, pocOut struct {
		Data struct {
			ID      string `json:"id"`
			OrderNo string `json:"orderNo"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(delResp), &delOut); err != nil || delOut.Data.ID == "" {
		t.Fatalf("decode delivery: %s %v", delResp, err)
	}
	if err := json.Unmarshal([]byte(pocResp), &pocOut); err != nil || pocOut.Data.ID == "" {
		t.Fatalf("decode poc: %s %v", pocResp, err)
	}

	// Verify strict isolation via both ?type= and ?hub=
	for _, q := range []string{"/orders?type=DELIVERY", "/orders?hub=projectDelivery"} {
		body := call("GET", q, "", 200)
		if !strings.Contains(body, delOut.Data.ID) || strings.Contains(body, pocOut.Data.ID) {
			t.Fatalf("%s did not isolate DELIVERY: %s", q, body)
		}
	}
	for _, q := range []string{"/orders?type=POC_TEST", "/orders?hub=projectTest"} {
		body := call("GET", q, "", 200)
		if !strings.Contains(body, pocOut.Data.ID) || strings.Contains(body, delOut.Data.ID) {
			t.Fatalf("%s did not isolate POC_TEST: %s", q, body)
		}
	}
	call("GET", "/orders?hub=unknown", "", 400)

	// Verify both POST and PATCH routes for checklist and KCP 1-4 persist to DB
	call("POST", "/orders/"+delOut.Data.ID+"/checklist", `{"key":"kickoffMeeting","checked":true}`, 200)
	base := "/orders/" + delOut.Data.ID
	call("PATCH", base+"/checklist/hldReviewed", `{"checked":true}`, 400)
	call("POST", base+"/checklist", `{"key":"unknown","checked":true}`, 400)
	call("POST", base+"/kcp", `{"key":"kcp9","passed":true}`, 400)
	call("PATCH", base+"/kcp/kcp4", `{"passed":true}`, 400)
	for i, stage := range stages[:len(stages)-1] {
		for _, key := range required["DELIVERY"][stage] {
			call("PATCH", base+"/checklist/"+key, `{"checked":true}`, 200)
		}
		next := stages[i+1]
		if gate := gateBefore[next]; gate != "" {
			if gate == "kcp1" || gate == "kcp3" {
				call("POST", base+"/kcp", fmt.Sprintf(`{"kcpCode":%q,"passed":true}`, gate), 200)
			} else {
				call("PATCH", base+"/kcp/"+gate, `{"passed":true}`, 200)
			}
		}
		if next != "完成" {
			call("POST", base+"/advance", "{}", 200)
		}
	}
	// Verify risk creation (including level/title aliases) and resolution
	riskBody := call("POST", "/orders/"+delOut.Data.ID+"/risks", `{"level":"一般关注","title":"机房进场许可待确认"}`, 200)
	var riskOut struct {
		Data risk `json:"data"`
	}
	if err := json.Unmarshal([]byte(riskBody), &riskOut); err != nil || riskOut.Data.ID == "" || riskOut.Data.RiskLevel != "中风险" {
		t.Fatalf("risk create failed: %s", riskBody)
	}
	call("POST", "/orders/"+delOut.Data.ID+"/risks", fmt.Sprintf(`{"riskId":%q,"resolved":true}`, riskOut.Data.ID), 200)

	// Verify persisted DB state
	var saved order
	if err := db.Preload("Risks").Where("id = ?", delOut.Data.ID).Take(&saved).Error; err != nil {
		t.Fatal(err)
	}
	if !saved.Checklist["kickoffMeeting"] || !saved.Checklist["hldReviewed"] {
		t.Fatalf("checklist not persisted: %+v", saved.Checklist)
	}
	for _, k := range []string{"kcp1", "kcp2", "kcp3", "kcp4"} {
		if !saved.KCPGates[k] {
			t.Fatalf("kcp %s not persisted: %+v", k, saved.KCPGates)
		}
	}
	if len(saved.Risks) != 1 || !saved.Risks[0].Resolved {
		t.Fatalf("risk resolution not persisted: %+v", saved.Risks)
	}
}

type testFeatures struct {
	shared.FeatureChecker
	iron     bool
	disabled bool
}

func (f *testFeatures) IsEnabled(_ context.Context, key string) bool {
	if f.disabled {
		return false
	}
	return key == "commerce.finance" || key == "commerce.purchase" || key == "consign.pmpDelivery" || key == "sales.ironTriangle" && f.iron
}

type testPermissions struct{ rbac.Module }

func (*testPermissions) MaskAmount(*shared.AuthUser, float64) any { return "***" }

// 显式开启实库测试。仅在当前事务的临时命名空间建表，结束时全部回滚。
func postgresTx(t *testing.T) *gorm.DB {
	t.Helper()
	if os.Getenv("DELIVERY_TEST_POSTGRES") != "1" {
		t.Skip("set DELIVERY_TEST_POSTGRES=1 for PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected test database")
	}
	dsn := url.URL{Scheme: "postgres", Host: cfg.PGHost + ":" + cfg.PGPort, Path: "/" + cfg.PGDatabase, User: url.UserPassword(cfg.PGUser, cfg.PGPassword), RawQuery: "sslmode=" + cfg.PGSSLMode}
	db, err := gorm.Open(postgres.Open(dsn.String()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Close() })
	tx := db.Begin()
	t.Cleanup(func() { tx.Rollback() })
	schema := "pmp_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if err := tx.Exec("CREATE SCHEMA " + schema + "; SET LOCAL search_path TO " + schema).Error; err != nil {
		t.Fatal(err)
	}
	var current string
	if err := tx.Raw("SELECT current_schema()").Row().Scan(&current); err != nil || current != schema {
		t.Fatal("schema not isolated")
	}
	return tx
}

func TestPostgresRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tx := postgresTx(t)
	for _, name := range []string{"011_consign_pmp_delivery", "061_delivery_risk_details", "074_channel_operations"} {
		migration, err := os.ReadFile("../../../migrations/" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 2; i++ {
			if err := tx.Exec(string(migration)).Error; err != nil {
				t.Fatal(err)
			}
		}
		if name == "011_consign_pmp_delivery" {
			if err := tx.Exec(`INSERT INTO del_pmp_risk_logs(id,order_id,risk_level,description,reported_by)
                SELECT 'legacy',id,'中风险','历史风险','reporter' FROM del_pmp_orders WHERE order_type='DELIVERY'`).Error; err != nil {
				t.Fatal(err)
			}
		}
	}
	var legacy risk
	if err := tx.Where("id=?", "legacy").Take(&legacy).Error; err != nil || legacy.Description != "历史风险" || legacy.Owner != "" || legacy.ImpactDays != nil {
		t.Fatal("迁移不应填充历史风险的责任人或工期", err)
	}
	if err := tx.Exec(`
 CREATE TEMP TABLE crm_customers(id text,name text,owner_id text,pre_sales_owner_id text,delivery_owner_id text,collaborators jsonb,is_iron_triangle boolean);
 INSERT INTO crm_customers VALUES ('test','客户','test-owner','','','[]',false),('hidden','其他','other','','','[]',false);
 CREATE TEMP TABLE com_sales_contracts(id text,customer_id text,customer_name text,project_id text,status text,owner_id text,collaborators jsonb,total_amount numeric(18,2), delivered_at timestamptz,received_amount numeric(18,2) DEFAULT 0,fulfillment_node text, progress_pct integer);
 CREATE TEMP TABLE sal_projects(id text,customer_id text,pre_sales_owner_id text,delivery_owner_id text,is_iron_triangle boolean);
 INSERT INTO sal_projects VALUES ('project','test','pre','tech',true);
 CREATE TEMP TABLE sys_users(id text,name text,status text);
 INSERT INTO sys_users VALUES ('tech','工程师','active');
 ALTER TABLE del_pmp_orders ADD COLUMN approval_status text DEFAULT 'NOT_SUBMITTED';
 CREATE TEMP TABLE com_purchase_orders(contract_id text,order_no text,status text);
 INSERT INTO com_purchase_orders VALUES ('test-c','test-c-po','待出库');
 INSERT INTO com_sales_contracts VALUES ('test-c','test','客户','','履约中','test-owner','[]',1000000,null),('hidden-c','test','客户','','履约中','other','[]',1000000,null);
 `).Error; err != nil {
		t.Fatal(err)
	}
	if err := tx.Exec(`
 ALTER TABLE com_sales_contracts ADD COLUMN title text DEFAULT '项目交付',ADD COLUMN owner_name text DEFAULT '销售', ADD COLUMN dept_id text DEFAULT 'dept';
 INSERT INTO com_sales_contracts(id,customer_id,customer_name,project_id,status,owner_id,collaborators,total_amount,fulfillment_node)
 VALUES ('auto','test','客户','project','待审批','test-owner','["partner"]',499999.99,'待审批');`).Error; err != nil {
		t.Fatal(err)
	}
	var seeds []order
	if err := tx.Order("order_type").Find(&seeds).Error; err != nil || len(seeds) != 2 {
		t.Fatalf("seeds: %d, %v", len(seeds), err)
	}
	for _, o := range seeds {
		template := newOrder(o.OrderInput, &shared.AuthUser{})
		if len(o.Checklist) != len(template.Checklist) || o.GradeLevel != template.GradeLevel {
			t.Fatalf("bad seed %s", o.ID)
		}
		for k := range template.Checklist {
			if _, ok := o.Checklist[k]; !ok {
				t.Fatalf("%s missing %s", o.ID, k)
			}
		}
	}
	features := &testFeatures{iron: true}
	u := &shared.AuthUser{ID: "test-owner", DeptID: "dept", DataScope: shared.ScopeBusinessRelated}
	router := gin.New()
	router.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(router.Group("/delivery-test"), &shared.Deps{DB: tx, Features: features, Perm: &testPermissions{}})
	call := func(method, path, body string, status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/delivery-test/delivery"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		var out struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return string(out.Data)
	}
	u.TenantID = "company-a"
	tpl := `{"serviceType":"渠道服务","stages":[{"code":"启动","label":"项目启动","checks":["通知"]}]}`
	call("PUT", "/stage-templates", tpl, 403)
	u.IsAdmin = true
	call("PUT", "/stage-templates", tpl, 200)
	call("PUT", "/stage-templates", tpl, 200)
	if !strings.Contains(call("GET", "/stage-templates", "", 200), "项目启动") {
		t.Fatal("未能回读阶段模板")
	}
	u.TenantID = "company-b"
	if call("GET", "/stage-templates", "", 200) != "[]" {
		t.Fatal("跨租户读取模板")
	}
	u.IsAdmin = false
	u.TenantID = ""
	if !strings.Contains(call("GET", "/portal-overview", "", 200), `"detailSummaryRows":[]`) {
		t.Fatal("交付门户范围错误")
	}
	if call("GET", "/orders", "", 200) != "[]" {
		t.Fatal("unexpected seed access")
	}
	deps := &shared.Deps{DB: tx, Features: features}
	call("POST", "/orders", `{"orderType":"DELIVERY","customerId":"test","customerName":"客户","contractId":"auto","serviceProviderType":"我司服务"}`, 400)
	if err := DispatchApprovedContract(tx, deps, "auto"); err == nil {
		t.Fatal("审批前不应派单")
	}
	rollback := fmt.Errorf("rollback test")
	err := tx.Transaction(func(inner *gorm.DB) error {
		if err := inner.Exec("UPDATE com_sales_contracts SET status='履约中',fulfillment_node='待采购' WHERE id='auto'").Error; err != nil {
			return err
		}
		features.disabled = true
		if err := DispatchApprovedContract(inner, deps, "auto"); err != nil {
			return err
		}
		if ok, err := hasDelivery(inner, "auto"); err != nil || ok {
			t.Fatal("关闭交付仍派单", err)
		}
		features.disabled = false
		for i := 0; i < 2; i++ {
			if err := DispatchApprovedContract(inner, deps, "auto"); err != nil {
				return err
			}
		}
		var orders []order
		if err := inner.Where("contract_id='auto'").Find(&orders).Error; err != nil || len(orders) != 1 {
			t.Fatal("重复派单或未派单", len(orders), err)
		}
		o := orders[0]
		if o.GradeLevel != "A" || !o.IsIronTriangle || o.ContractAmount != 499999.99 || o.OwnerID != u.ID || o.DeptID != "dept" || o.TechLeadID != "tech" || o.TechLeadName != "工程师" || len(o.Checklist) != 14 || len(o.KCPGates) != 4 || o.PMPStage != "启动" || o.CustomerID != "test" || o.ProjectID != "project" {
			t.Fatal("交付单与合同、项目不一致")
		}
		call("POST", "/orders", `{"orderType":"DELIVERY","customerId":"test","customerName":"客户","contractId":"auto","serviceProviderType":"我司服务"}`, 400)
		call("DELETE", "/orders/"+o.ID, "", 400)
		for _, id := range []string{"tech", "partner", "pre"} {
			u.ID = id
			call("GET", "/orders/"+o.ID, "", 200)
		}
		u.ID = "test-owner"
		return rollback
	})
	if err != rollback {
		t.Fatal(err)
	}
	if ok, err := hasDelivery(tx, "auto"); err != nil || ok {
		t.Fatal("回滚残留交付单", err)
	}
	for _, typ := range []string{"DELIVERY", "POC_TEST"} {
		features.iron = true
		scratch := call("POST", "/orders", fmt.Sprintf(`{"orderType":%q,"customerId":"test","customerName":"客户","title":"原单据","serviceProviderType":"原厂服务","collaborators":["partner"]}`, typ), 200)
		var draft struct{ ID string }
		if err := json.Unmarshal([]byte(scratch), &draft); err != nil || draft.ID == "" {
			t.Fatal(scratch)
		}
		path := "/orders/" + draft.ID
		u.ID = "partner"
		call("PUT", path, `{"title":"他人修改"}`, 403)
		call("DELETE", path, "", 403)
		u.ID = "test-owner"
		call("PUT", path, `{"title":"单据修订","serviceProviderType":"我司服务","contractAmount":500000,"pmpStage":"完成"}`, 200)
		saved := call("GET", path, "", 200)
		if !strings.Contains(saved, "单据修订") || !strings.Contains(saved, `"gradeLevel":"A"`) || !strings.Contains(saved, `"pmpStage":"启动"`) {
			t.Fatal(saved)
		}
		call("DELETE", path, "", 200)
		call("GET", path, "", 404)
		call("POST", "/orders", `{"orderType":"DELIVERY","customerId":"hidden","customerName":"客户","serviceProviderType":"我司服务"}`, 404)
		call("POST", "/orders", `{"orderType":"DELIVERY","customerId":"test","customerName":"客户","contractId":"hidden-c","serviceProviderType":"我司服务"}`, 404)
		contractID := ""
		if typ == "DELIVERY" {
			contractID = "test-c"
		}
		raw := call("POST", "/orders", fmt.Sprintf(`{"orderType":%q,"customerId":"test","customerName":"客户","serviceProviderType":"我司服务","contractId":%q,"contractAmount":1000000,"gradeLevel":"标准","ownerId":"evil","pmpStage":"完成","collaborators":["partner"]}`, typ, contractID), 200)
		var created struct{ ID, GradeLevel, OwnerID, PMPStage, ContractAmount string }
		if err := json.Unmarshal([]byte(raw), &created); err != nil || created.ID == "" || created.GradeLevel != "S" || created.OwnerID != u.ID || created.PMPStage != "启动" || created.ContractAmount != "***" {
			t.Fatalf("create: %s %v", raw, err)
		}
		base := "/orders/" + created.ID
		post := func(path, body string, status int) string { t.Helper(); return call("POST", base+path, body, status) }
		call("PUT", base+"/assign", `{"techLeadId":"tech","techLeadName":"工程师"}`, 200)
		u.ID = "other"
		call("GET", base, "", 404)
		post("/advance", "", 404)
		if call("GET", "/analytics", "", 200) != "[]" {
			t.Fatal("analytics leaked")
		}
		for _, id := range []string{"partner", "tech"} {
			u.ID = id
			if !strings.Contains(call("GET", "/orders?type="+typ, "", 200), created.ID) {
				t.Fatalf("missing access for %s", id)
			}
		}
		u.ID = "test-owner"
		if !strings.Contains(call("GET", base, "", 200), created.ID) {
			t.Fatal("missing order detail")
		}
		call("PATCH", base+"/checklist/kickoffMeeting", `{"key":"topoUploaded","checked":true}`, 400)
		post("/notify-stakeholders", `{"stakeholders":[{"name":"项目经理","email":"test@example.invalid"}]}`, 503)
		post("/checklist", `{"key":"unknown","checked":true}`, 400)
		post("/checklist", `{"key":"acceptanceSigned","checked":true}`, 400)
		post("/kcp", `{"key":"kcp4","passed":true}`, 400)
		post("/reviews", `{"timeliness":5,"recommendation":5,"problemSolving":4,"expertise":5,"attitude":5}`, 400)
		for i, stage := range stages[:len(stages)-1] {
			if len(required[typ][stage]) > 0 {
				post("/advance", "", 400)
			}
			for _, key := range required[typ][stage] {
				post("/checklist", fmt.Sprintf(`{"key":%q,"checked":true}`, key), 200)
			}
			next := stages[i+1]
			if gate := gateBefore[next]; typ == "DELIVERY" && features.iron && gate != "" {
				post("/advance", "", 400)
				post("/kcp", fmt.Sprintf(`{"key":%q,"passed":true}`, gate), 200)
			}
			if stage == "执行" {
				post("/checklist", `{"key":"kickoffMeeting","checked":false}`, 400)
				post("/kcp", `{"key":"kcp1","passed":false}`, 400)
				var r risk
				post("/risks", `{"riskLevel":"中风险","description":"无效工期","impactDays":0}`, 400)
				result := post("/risks", `{"riskLevel":"阻塞风险","description":"割接窗口尚未确认","impactDays":7,"owner":"指定负责人"}`, 200)
				if err := json.Unmarshal([]byte(result), &r); err != nil || r.ID == "" {
					t.Fatal(result)
				}
				post("/advance", "", 400)
				post("/risks", fmt.Sprintf(`{"riskId":%q,"mitigationPlan":"保留原链路"}`, r.ID), 200)
				var saved risk
				if err := tx.Where("id=?", r.ID).Take(&saved).Error; err != nil || saved.Description != "割接窗口尚未确认" || saved.ImpactDays == nil || *saved.ImpactDays != 7 || saved.Owner != "指定负责人" {
					t.Fatal("风险工期、责任人或说明未保留", err)
				}
			}
			if typ == "DELIVERY" && stage == "复核" {
				for _, status := range []string{"RUNNING", "REJECTED", "APPROVED"} {
					if err := tx.Exec("UPDATE del_pmp_orders SET approval_status=? WHERE id=?", status, created.ID).Error; err != nil {
						t.Fatal(err)
					}
					if status != "APPROVED" {
						post("/advance", "", 400)
					}
				}
			}
			if stage == "评价" {
				post("/reviews", `{"timeliness":6}`, 400)
				body := `{"timeliness":5,"recommendation":5,"problemSolving":4,"expertise":5,"attitude":5,"avgScore":1}`
				if !strings.Contains(post("/reviews", body, 200), `"avgScore":4.8`) {
					t.Fatal("invalid average")
				}
				post("/reviews", body, 400)
			}
			post("/advance", `{"fromStage":"过期"}`, 400)
			post("/advance", `{"toStage":"跳过"}`, 400)
			if next == "完成" && typ == "DELIVERY" {
				post("/advance", "", 400)
				if err := tx.Exec("UPDATE com_purchase_orders SET status='已出库' WHERE contract_id='test-c'").Error; err != nil {
					t.Fatal(err)
				}
			}
			if !strings.Contains(post("/advance", fmt.Sprintf(`{"fromStage":%q,"toStage":%q}`, stage, next), 200), next) {
				t.Fatalf("expected %s", next)
			}
		}
		post("/advance", "", 400)
		if typ == "DELIVERY" {
			var n int64
			if err := tx.Table("com_sales_contracts").Where("id='test-c' AND delivered_at IS NOT NULL AND fulfillment_node='待核销' AND progress_pct=95").Count(&n).Error; err != nil || n != 1 {
				t.Fatal("missing contract delivery", err)
			}
		}
		result := call("GET", "/orders?type="+typ, "", 200)
		if !strings.Contains(result, `"status":"failed"`) || !strings.Contains(result, `"avgScore":4.8`) {
			t.Fatal(result)
		}
		stats := call("GET", "/analytics?type="+typ, "", 200)
		if !strings.Contains(stats, `"completed":1`) || !strings.Contains(stats, `"avgScore":4.8`) || !strings.Contains(stats, `"activeRisks":1`) {
			t.Fatal(stats)
		}
	}
}

// 只使用随机测试队列，不向业务邮件队列投递。
func TestRabbitMQKickoff(t *testing.T) {
	if os.Getenv("DELIVERY_TEST_RABBITMQ") != "1" {
		t.Skip("set DELIVERY_TEST_RABBITMQ=1 for RabbitMQ")
	}
	cfg := config.Load()
	if cfg.RabbitMQVHost != "/zhonganoa" {
		t.Fatal("unexpected vhost")
	}
	conn, err := infra.ConnectRabbitMQ(cfg)
	if err != nil {
		t.Fatal("RabbitMQ connection failed")
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		t.Fatal(err)
	}
	defer ch.Close()
	id := uuid.NewString()
	queue := "zhonganoa.delivery.test." + id
	defer func() {
		if _, err := ch.QueueDelete(queue, false, false, false); err != nil {
			t.Error(err)
		}
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	rows := []stakeholder{{OrderID: "test", BatchID: id, Recipient: Recipient{Name: "测试", Email: "test@example.invalid"}}}
	if err := publishKickoff(ctx, conn, queue, rows); err != nil {
		t.Fatal(err)
	}
	msg, ok, err := ch.Get(queue, true)
	if err != nil || !ok || msg.MessageId != id || !strings.Contains(string(msg.Body), "test@example.invalid") {
		t.Fatalf("notification not received: ok=%t err=%v", ok, err)
	}
}
