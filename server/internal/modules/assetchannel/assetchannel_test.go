package assetchannel

import (
	"context"
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func TestCustomerGrouping(t *testing.T) {
	today := time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC)
	rows := []Asset{
		{CustomerID: "a", CustomerName: "甲", VendorBrand: "IPG", Quantity: 10, ServiceEnd: "2027-12-26"},
		{CustomerID: "b", CustomerName: "乙", VendorBrand: "华三", Quantity: 4, ServiceEnd: "2026-12-25"},
		{CustomerID: "a", CustomerName: "甲", VendorBrand: "H3C", Quantity: 2, ServiceEnd: "2027-01-01"},
		{CustomerID: "a", CustomerName: "甲", VendorBrand: "IP-guard", Quantity: 1, ServiceEnd: "2027-05-01"},
	}
	groups := groupAssets(rows, today, "", "", 90)
	if len(groups) != 2 || len(groups[0].Items) != 3 || groups[0].TotalUnits != 13 || groups[1].TotalUnits != 4 ||
		groups[0].NearestExpiry != "2027-01-01" || !slices.Equal(groups[0].Brands, []string{"IP-guard", "华三"}) ||
		groups[0].WarrantySummary["expiring90"] != 2 || groups[0].WarrantySummary["active"] != 11 || groups[1].WarrantySummary["expired"] != 4 {
		t.Fatalf("客户聚合有误: %+v", groups)
	}
	filtered := groupAssets(rows, today, "H3C", "expiring90", 90)
	if len(filtered) != 1 || filtered[0].CustomerID != "a" || filtered[0].TotalUnits != 2 || len(filtered[0].Items) != 1 {
		t.Fatalf("交叉筛选有误: %+v", filtered)
	}
}

func TestWarrantyCalendarBoundaries(t *testing.T) {
	today := businessDay(time.Date(2028, 2, 28, 16, 1, 0, 0, time.UTC))
	if today.Format(time.DateOnly) != "2028-02-29" {
		t.Fatal(today)
	}
	for _, tc := range []struct {
		days   int
		status string
	}{{-1, "expired"}, {0, "expiring90"}, {1, "expiring90"}, {90, "expiring90"}, {91, "active"}} {
		a := Asset{ServiceStart: "2027-01-01", ServiceEnd: Date(today.AddDate(0, 0, tc.days).Format(time.DateOnly))}
		got := warranty(a, today, 90)
		if got.RemainingDays != tc.days || got.WarrantyStatus != tc.status || got.InWarranty != (tc.days >= 0) {
			t.Errorf("剩余 %d 天: %+v", tc.days, got)
		}
	}
	if warranty(Asset{ServiceStart: "2028-03-01", ServiceEnd: "2028-12-31"}, today, 90).InWarranty {
		t.Fatal("尚未起保")
	}
}

func TestBrandAliases(t *testing.T) {
	if got := brands([]string{" ipg ", "IP-guard", "h3c", "华三", "长亭"}); !slices.Equal(got, []string{"IP-guard", "华三", "长亭"}) {
		t.Fatal(got)
	}
}

func TestAnalyticsExtrasSummary(t *testing.T) {
	now := time.Date(2026, 12, 26, 12, 0, 0, 0, china)
	recent := now.AddDate(0, 0, -3)
	overdue := now.AddDate(0, 0, -25)
	rows := []partner{
		{
			Record:       Record{ID: "chn-001", OwnerID: "user:wanghy"},
			Code:         "QD-001",
			Name:         "深圳南岭数通有限公司",
			Level:        "金牌总代",
			Region:       "华南大区",
			CreditLimit:  "3000000",
			AnnualOutput: "12560000",
			LastVisitAt:  &recent,
			Brands:       []string{"华为", "H3C"},
			Status:       "合作中",
		},
		{
			Record:       Record{ID: "chn-002", OwnerID: "user:fangm"},
			Code:         "QD-002",
			Name:         "杭州云堤信息技术有限公司",
			Level:        "核心银牌",
			Region:       "华东大区",
			CreditLimit:  "1500000",
			AnnualOutput: "5320000",
			LastVisitAt:  &overdue,
			Brands:       []string{"深信服"},
			Status:       "预警跟进",
		},
	}
	sum, trend, partnerRows := buildAnalyticsExtras(rows, "ALL", now, operation.CRMRule{ChannelInactiveWarnDays: 14})
	if sum.PartnerCount != 2 || sum.ActivePartnerCount != 1 || sum.OverdueCount != 1 {
		t.Fatalf("unexpected counts: %+v", sum)
	}
	if sum.TotalActual != 1788 || sum.TotalTarget <= 0 || sum.AttainmentRate <= 0 {
		t.Fatalf("unexpected yuan->wan totals: %+v", sum)
	}
	if len(trend) != 6 || len(partnerRows) != 2 || partnerRows[0].Tier != "金牌总代" || partnerRows[0].CreditLevel != "AAA" {
		t.Fatalf("unexpected trend/partnerRows: %+v %+v", trend, partnerRows)
	}
}

func TestConfiguredChannelRules(t *testing.T) {
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	last := now.AddDate(0, 0, -8)
	rules := operation.CRMRule{ChannelInactiveWarnDays: 7, ChannelRebateRates: []operation.ChannelRate{{Level: "金牌总代", RebatePct: 7.25, DefaultTargetWan: 88}}}
	sum, _, rows := buildAnalyticsExtras([]partner{{Level: "金牌总代", LastVisitAt: &last}}, "ALL", now, rules)
	if sum.OverdueCount != 1 || rows[0].RebateRate != "7.25%" || rows[0].Target != 88 {
		t.Fatal(sum, rows)
	}
	if partnerRebateRate("核心银牌", nil) != "5.0%" {
		t.Fatal("银牌返点回落错误")
	}
}

type denied struct{ shared.PermissionEnforcer }

func (denied) HasAction(_ context.Context, _ *shared.AuthUser, resource, action string) bool {
	return resource != "data" || action != "export"
}

func router(deps *shared.Deps, u *shared.AuthUser) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	RegisterRoutes(r.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) }), deps)
	return r
}

func request(t *testing.T, r *gin.Engine, method, path, body string, want int) string {
	t.Helper()
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body)))
	if w.Code != want {
		t.Fatalf("%s %s: 期望 %d，收到 %d %s", method, path, want, w.Code, w.Body.String())
	}
	return w.Body.String()
}

type phonePolicy struct{ shared.PermissionEnforcer }

func (phonePolicy) MaskPhone(u *shared.AuthUser, phone string) string {
	if u.IsAdmin {
		return phone
	}
	return phone[:3] + "****" + phone[7:]
}

func TestChannelPhoneMask(t *testing.T) {
	s := service{&shared.Deps{Perm: phonePolicy{}}}
	p := partner{ContactPhone: "13800001001"}
	if got := s.partnerView(&shared.AuthUser{ID: "sales"}, p).ContactPhone; got != "138****1001" {
		t.Fatal(got)
	}
	if got := s.partnerView(&shared.AuthUser{ID: "admin", IsAdmin: true}, p).ContactPhone; got != "13800001001" {
		t.Fatal(got)
	}
}

type enabledFeatures struct{ shared.FeatureChecker }

func (enabledFeatures) IsEnabled(context.Context, string) bool { return true }

func TestExportDeniedBeforeQuery(t *testing.T) {
	r := router(&shared.Deps{Perm: denied{}, Features: enabledFeatures{}}, &shared.AuthUser{ID: "sales", Permissions: []string{"data:export"}})
	request(t, r, "GET", "/channels/export", "", 403)
	request(t, r, "GET", "/assets/export", "", 403)
}

type scopedMasterEditor struct{ shared.PermissionEnforcer }

func (m scopedMasterEditor) HasAction(ctx context.Context, u *shared.AuthUser, resource, action string) bool {
	if (resource == "commerce.product" || resource == "commerce.supplier") && (action == "edit" || action == "delete") {
		return true
	}
	return m.PermissionEnforcer.HasAction(ctx, u, resource, action)
}

type auditLog []string

func (a *auditLog) Record(_ context.Context, _ *shared.AuthUser, _, action, _ string, _ map[string]any, _ string) {
	*a = append(*a, action)
}

// 显式启用实库验证，所有 DDL 和业务数据随外层事务回滚。
func TestPostgres(t *testing.T) {
	if os.Getenv("M06_TEST_POSTGRES") != "1" {
		t.Skip("设置 M06_TEST_POSTGRES=1 运行 OA 库集成测试")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("仅限 OA 专用库和账号")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)}).Begin()
	defer tx.Rollback()
	exec := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := fmt.Sprintf("be7_test_%d", time.Now().UnixNano())
	exec("CREATE SCHEMA " + schema)
	exec("SET LOCAL search_path TO " + schema)
	for _, name := range []string{"001_auth_sessions", "002_edition_rbac", "003_org_dict_audit", "006_crm_customers_360", "007_assets_channels_master", "007_assets_channels_master", "020_asset_details", "020_asset_details", "035_product_invoice_name", "035_product_invoice_name", "074_channel_operations"} {
		raw, err := os.ReadFile("../../../migrations/" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		exec(string(raw))
	}
	var audits auditLog
	deps := &shared.Deps{DB: tx, Audit: &audits}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}
	u := &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}, DeptID: "dept:sales-1"}
	r := router(deps, u)
	get := func(path string) string { return request(t, r, "GET", path, "", 200) }
	check := func(body string, parts ...string) {
		t.Helper()
		for _, p := range parts {
			if !strings.Contains(body, p) {
				t.Fatalf("缺少 %s: %s", p, body)
			}
		}
	}

	for _, path := range []string{"/channels", "/channels/export", "/channels/analytics"} {
		request(t, r, "GET", path, "", 403)
	}
	request(t, r, "POST", "/channels", "{}", 403)
	// A stale database flag must not reopen frozen routes.
	exec("UPDATE sys_edition_config SET enabled_features=jsonb_set(enabled_features,'{basics.channel}','true')")
	request(t, r, "GET", "/channels", "", 403)
	// Exercise legacy handlers in this isolated fixture only. Production gates stay closed.
	deps.Features = enabledFeatures{deps.Features}
	t.Run("渠道列表与导出脱敏", func(t *testing.T) {
		for _, path := range []string{"/channels", "/channels/export"} {
			body := get(path)
			check(body, "138****1001")
			if strings.Contains(body, "13800001001") || strings.Contains(body, "QD-002") {
				t.Fatal("手机号或同级数据泄露")
			}
		}
	})
	check(get("/assets/grouped-by-customer?vendorBrand=IPG&keyword=25087&warrantyStatus=expired"), "IP-guard", `"totalUnits":100`)
	t.Run("AssetFormUpsert", func(t *testing.T) {
		body := request(t, r, "POST", "/assets", `{"id":"ast-1798112345678-1","customerName":"深圳市思乐数据技术有限公司","productName":"交换机","spec":"S1","brand":"H3C","qty":2,"snCode":"FORM-1","contractCode":"XS-1","contractName":"维保合同","serviceStart":"2026-01-01","serviceEnd":"2027-01-01"}`, 200)
		var result struct{ Data Asset }
		if json.Unmarshal([]byte(body), &result) != nil || result.Data.ID == "" || result.Data.Quantity != 2 {
			t.Fatal(body)
		}
		request(t, r, "POST", "/assets", fmt.Sprintf(`{"id":%q,"serviceEnd":"2028-01-01"}`, result.Data.ID), 200)
		check(get("/assets/sn-lookup?q=FORM-1"), result.Data.ID, "交换机", "S1", "华三", "XS-1", "维保合同", "2028-01-01")
		request(t, r, "POST", "/assets", `{"id":"ast-004","serviceEnd":"2030-01-01"}`, 404)
		request(t, r, "PUT", "/assets/"+result.Data.ID, `{"customerId":"crm:002085"}`, 400)
	})
	t.Run("ConfiguredWarranty", func(t *testing.T) {
		exec("SAVEPOINT warranty")
		defer exec("ROLLBACK TO SAVEPOINT warranty")
		exec(`CREATE TABLE sys_configs(config_key text PRIMARY KEY,config_value text);
 INSERT INTO sys_configs VALUES ('operation.renewal.notice_days','120');
 UPDATE crm_customer_assets SET service_start=current_date-1,service_end=current_date+120 WHERE sn_code='FORM-1'`)
		check(get("/assets/sn-lookup?q=FORM-1"), `"warrantyStatus":"expiring90"`)
		check(get("/assets/grouped-by-customer?warrantyStatus=expiring90"), "FORM-1")
		exec("UPDATE sys_configs SET config_value='119'")
		check(get("/assets/sn-lookup?q=FORM-1"), `"warrantyStatus":"active"`)
	})
	t.Run("CustomerRename", func(t *testing.T) {
		exec("SAVEPOINT rename_customer")
		defer exec("ROLLBACK TO SAVEPOINT rename_customer")
		exec("UPDATE crm_customers SET name='更名后的客户' WHERE id='crm:002082'")
		check(get("/assets/grouped-by-customer?keyword=更名后的客户"), "FORM-1", "SF-AF-26016", "更名后的客户", "crm:002082")
		check(get("/assets/sn-lookup?q=FORM-1"), "更名后的客户")
		check(get("/assets/grouped-by-customer?keyword=维保合同"), "FORM-1")
	})
	t.Run("ScopedAssetCSV", func(t *testing.T) {
		body := get("/assets/export?brand=H3C&keyword=FORM-1")
		check(body, "FORM-1", "维保合同", "华三")
		if strings.Contains(body, "SF-AF-26016") || strings.Contains(get("/assets/export"), "GW-HQ-01") {
			t.Fatal("asset scope or filter ignored")
		}
		request(t, r, "GET", "/assets/export?warrantyStatus=unknown", "", 400)
		request(t, r, "DELETE", "/master/products/prd-001", "", 403)
	})
	start := time.Now()
	check(get("/assets/sn-lookup?q=GW-SL-01"), "SF-AF-26016", `"remainingDays":90`, `"inWarranty":true`)
	t.Logf("网关 ID 反查含权限检查 %s", time.Since(start))
	start = time.Now()
	check(get("/assets/sn-lookup?q=SF-AF-26016"), "GW-SL-01")
	t.Logf("SN 反查含权限检查 %s", time.Since(start))
	request(t, r, "GET", "/assets/sn-lookup?q=GW-HQ-01", "", 404)
	request(t, r, "GET", "/assets/sn-lookup?q=SF-AF", "", 404)
	t.Run("LookupScopedBeforeAmbiguity", func(t *testing.T) {
		exec("SAVEPOINT sn_ambiguity")
		defer exec("ROLLBACK TO SAVEPOINT sn_ambiguity")
		// 对方设备网关号与本人设备 SN 相同，先执行权限过滤，再判断是否歧义。
		exec("UPDATE crm_customer_assets SET gateway_id='SF-AF-26016' WHERE id='ast-004'")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/assets/sn-lookup?q=SF-AF-26016", nil))
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || !strings.Contains(w.Body.String(), "ast-002") || strings.Contains(w.Body.String(), "ast-004") {
			t.Fatal("SN scope or cache policy failed")
		}
		admin := router(deps, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
		request(t, admin, "GET", "/assets/sn-lookup?q=SF-AF-26016", "", 409)
	})
	t.Run("UnavailableDatabase", func(t *testing.T) {
		// 独立禁用此测试副本的数据库会话，既不关连接池也不影响其他请求。
		offline := *deps
		offline.DB = tx.Session(&gorm.Session{})
		offline.DB.AddError(driver.ErrBadConn)
		offline.Features = enabledFeatures{}
		admin := router(&offline, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
		for _, path := range []string{"/assets/sn-lookup?q=SF-AF-26016", "/assets/grouped-by-customer", "/master/products", "/master/suppliers"} {
			raw := request(t, admin, "GET", path, "", 500)
			if !strings.Contains(raw, `"data":null`) || strings.Contains(raw, "SF-AF-26016") {
				t.Fatal("断线时不应返回业务数据", path)
			}
		}
		request(t, admin, "POST", "/master/products", `{"model":"offline-test","brand":"华为"}`, 500)
		if strings.Contains(request(t, router(deps, &shared.AuthUser{ID: "user:admin", IsAdmin: true}), "GET", "/master/products?keyword=offline-test", "", 200), "offline-test") {
			t.Fatal("断线写入未回滚")
		}
	})
	request(t, r, "POST", "/channels/chn-001/follow-ups", `{"content":"确认授权续期"}`, 200)
	request(t, r, "POST", "/channels/chn-002/follow-ups", `{"content":"越权"}`, 404)
	check(get("/channels/analytics"), "华南大区", "华三", "active", "6280000")
	exec("UPDATE crm_customers SET owner_id='user:fangm' WHERE id='crm:002082'")
	request(t, r, "GET", "/assets/sn-lookup?q=GW-SL-01", "", 404)
	request(t, r, "POST", "/assets", `{"customerId":"crm:002082","snCode":"denied"}`, 404)
	u.ID = "user:fangm"
	request(t, r, "GET", "/assets/export", "", 403)
	check(get("/assets/sn-lookup?q=GW-SL-01"), "SF-AF-26016")
	request(t, r, "GET", "/channels/export", "", 403)
	u.ID = "user:lijh"
	u.RoleIDs = []string{"role:presales"}
	check(get("/assets/sn-lookup?q=GW-HQ-01"), "TOP-NG-26052")
	u.ID = "user:chenzy"
	u.RoleIDs = []string{"role:director"}
	u.IsDeptLead = true
	check(get("/channels/export"), "13800001001")
	t.Run("ChannelWorkspace", func(t *testing.T) {
		exec("SAVEPOINT channel_workspace")
		defer exec("ROLLBACK TO SAVEPOINT channel_workspace")
		check(request(t, r, "PUT", "/channels/chn-001/targets", `{"year":2026,"annualTarget":100,"oppTarget":13,"newSignTarget":30}`, 200), `"annualTarget":100`, `"Q4":30`)
		request(t, r, "PUT", "/channels/chn-001/targets", `{"annualTarget":-1}`, 400)
		request(t, r, "POST", "/channels/batch-action", `{"action":"batch_update","channelIds":["chn-001","missing"],"level":"原厂-钻石"}`, 404)
		if strings.Contains(get("/channels?keyword=QD-001"), "原厂-钻石") {
			t.Fatal("批量更新未回滚")
		}
		request(t, r, "POST", "/channels/batch-action", `{"action":"batch_update","channelIds":["chn-001"],"level":"原厂-钻石","tierGroup":"高价值渠道"}`, 200)
		check(get("/channels?level=原厂-钻石"), "高价值渠道")
		check(get("/channels/tree-facets"), "原厂-钻石")
		exec(`CREATE TABLE sal_projects(id text,channel_id text,expected_amount numeric,created_at timestamptz,owner_id text,dept_id text,pre_sales_owner_id text,delivery_owner_id text,collaborators jsonb);
        INSERT INTO sal_projects VALUES('test','chn-001',90000,'2026-01-01','user:chenzy','dept:sales-1','','','[]');
        CREATE TABLE com_sales_contracts(project_id text, total_amount numeric,created_at timestamptz,sealed_at timestamptz,status text,owner_id text,dept_id text,collaborators jsonb);
        INSERT INTO com_sales_contracts VALUES('test',100000,'2026-02-01',null,'已完成','user:chenzy','dept:sales-1','[]');
        CREATE TABLE com_project_loans(id text,tenant_id text,payload jsonb,owner_id text,collaborators jsonb);
        CREATE TABLE del_pmp_orders(project_id text,owner_id text,dept_id text,tech_lead_id text,collaborators jsonb);`)
		check(get("/channels/operations-board?year=2026&period=Q1"), `"revenueTarget":20`)
		request(t, r, "POST", "/channels/chn-001/briefings", `{"senderName":"陈工","targetAmount":350}`, 200)
		request(t, r, "PUT", "/channels/chn-001/customer-relation", `{"customerId":"nonexistent","opsStatus":"在营","relationStrength":"常规合作"}`, 404)
		request(t, r, "POST", "/channels/batch-action", `{"action":"to_sea","channelIds":["chn-001"],"reason":"暂停"}`, 200)
		check(get("/channels?viewScope=public_sea"), "暂停", `"isPublicSea":true`)
	})
	request(t, r, "POST", "/channels/handover", `{"channelIds":["chn-001","missing"],"toOwnerId":"user:fangm"}`, 404)
	check(get("/channels?keyword=QD-001"), "user:wanghy")
	if slices.Contains(audits, "channel.handover") {
		t.Fatal("失败交接写入审计")
	}
	request(t, r, "POST", "/channels/handover", `{"channelIds":["chn-001","chn-003"],"toOwnerId":"user:fangm"}`, 200)
	check(get("/channels?keyword=QD-001"), "user:fangm")
	var count int64
	if err := tx.Model(&handoverLog{}).Where("from_owner_id = ? AND to_owner_id = ?", "user:wanghy", "user:fangm").Count(&count).Error; err != nil || count != 2 || !slices.Contains(audits, "channel.handover") {
		t.Fatalf("交接日志错误 %d %v %v", count, audits, err)
	}

	u.IsAdmin = true
	t.Run("MasterFormRoundTrip", func(t *testing.T) {
		for _, tc := range []struct{ path, create, expected string }{
			{"/master/products", `{"id":"prd-1798112345678","brand":"H3C","name":"测试设备","code":"M06-P","model":"S2","spec":"测试规格","invoiceName":"设备费","listPrice":123,"createdAt":"2026-12-26"}`, `"invoiceName":"设备费"`},
			{"/master/suppliers", `{"id":"sup-1798112345678","code":"M06-S","name":"测试公司","brandLines":["H3C"],"createdAt":"2026-12-26"}`, `"brandLines":["华三"]`},
		} {
			var result struct{ Data Record }
			raw := request(t, r, "POST", tc.path, tc.create, 200)
			if json.Unmarshal([]byte(raw), &result) != nil || result.Data.ID == "" {
				t.Fatal(raw)
			}
			id := result.Data.ID
			if tc.path == "/master/products" {
				check(raw, `"brand":"华三"`, `"vendorBrand":"华三"`)
			}
			edit := fmt.Sprintf(`{"id":%q,"name":"修改后","createdAt":"2026-12-26"}`, id)
			other := router(deps, &shared.AuthUser{ID: "user:fangm", RoleIDs: []string{"role:sales"}})
			request(t, other, "POST", tc.path, edit, 403)
			editorDeps := *deps
			editorDeps.Perm = scopedMasterEditor{deps.Perm}
			editor := router(&editorDeps, &shared.AuthUser{ID: "user:fangm", RoleIDs: []string{"role:sales"}})
			request(t, editor, "POST", tc.path, edit, 404)
			request(t, editor, "DELETE", tc.path+"/"+id, "", 404)
			request(t, r, "PUT", tc.path+"/"+id, `{"status":"全部"}`, 400)
			check(request(t, r, "POST", tc.path, edit, 200), id, tc.expected)
			check(get(tc.path+"?status=全部&keyword=修改后"), id, tc.expected)
			request(t, r, "DELETE", tc.path+"/"+id, "", 200)
			request(t, r, "DELETE", tc.path+"/"+id, "", 404)
		}
	})
	for _, tc := range []struct{ path, create, update, want string }{
		{"/assets", `{"customerId":"crm:002082","customerName":"甲","productModel":"AF","vendorBrand":"IPG","snCode":"S1","serviceStart":"2026-01-01","serviceEnd":"2027-10-01"}`, `{"quantity":3}`, `"quantity":3`},
		{"/channels", `{"code":"NEW","name":"新渠道","region":"华南大区","level":"认证伙伴","brands":["H3C"]}`, `{"creditLimit":123.45}`, `"creditLimit":123.45`},
		{"/master/suppliers", `{"code":"SUP","name":"新供应商","brandLines":["IPG"]}`, `{"status":"停用"}`, "停用"},
		{"/master/products", `{"vendorBrand":"H3C","category":"交换机","model":"S1","listPrice":123.45,"isStrategic":true}`, `{"isStrategic":false,"listPrice":0}`, `"isStrategic":false`},
	} {
		body := request(t, r, "POST", tc.path, tc.create, 200)
		var result struct{ Data Record }
		if json.Unmarshal([]byte(body), &result) != nil || result.Data.ID == "" {
			t.Fatal(body)
		}
		check(request(t, r, "PUT", tc.path+"/"+result.Data.ID, tc.update, 200), tc.want)
		path := tc.path
		if path == "/assets" {
			path += "/grouped-by-customer"
		}
		check(get(path), result.Data.ID, tc.want)
	}
	a := Asset{Record: Record{OwnerID: "user:wanghy", DeptID: "dept:sales-1"}, SNCode: "OUT-1", CustomerID: "crm:002082", CustomerName: "甲", ProductModel: "S1", VendorBrand: "H3C", Quantity: 1, ContractNo: "XS-001", ServiceStart: "2026-12-01", ServiceEnd: "2027-12-01"}
	exec("SAVEPOINT outbound")
	for _, end := range []Date{"2027-12-01", "2028-12-01"} {
		a.ServiceEnd = end
		if err := UpsertAssetFromOutbound(tx, a); err != nil {
			t.Fatal(err)
		}
	}
	a.CustomerID = "other"
	if err := UpsertAssetFromOutbound(tx, a); err == nil {
		t.Fatal("跨客户覆盖 SN")
	}
	check(get("/assets/sn-lookup?q=OUT-1"), "2028-12-01", "华三", `"customerId":"crm:002082"`)
	exec("ROLLBACK TO SAVEPOINT outbound")
	request(t, r, "GET", "/assets/sn-lookup?q=OUT-1", "", 404)
}
