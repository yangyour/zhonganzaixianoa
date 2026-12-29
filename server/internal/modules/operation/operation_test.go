package operation

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func TestNormalizeVendorBrand(t *testing.T) {
	cases := map[string]string{
		"IPG": "IP-guard", "  iP-gUaRd  ": "IP-guard", "ipguard": "IP-guard", "溢信": "IP-guard", "h3C": "华三", "新华三": "华三",
		"sAnGFor": "深信服", "Huawei": "华为", "DJI": "大疆", "tencent cloud": "腾讯云", " 阿里云 ": "阿里云", " Other ": "Other", " ": "",
	}
	for raw, want := range cases {
		if got := NormalizeVendorBrand(raw); got != want {
			t.Errorf("%q => %q, want %q", raw, got, want)
		}
	}
}

func TestExpiryBucket(t *testing.T) {
	for days, want := range map[int]string{-1: "expired", 0: "30d", 30: "30d", 31: "60d", 60: "60d", 61: "90d", 90: "90d", 91: "later"} {
		if got := expiryBucket(days); got != want {
			t.Errorf("days=%d got %s want %s", days, got, want)
		}
	}
}

func migration(t *testing.T, prefix string) string {
	t.Helper()
	paths, err := filepath.Glob("../../../migrations/" + prefix + "_*.sql")
	if err != nil || len(paths) != 1 {
		t.Fatalf("找不到唯一的 %s 迁移", prefix)
	}
	raw, err := os.ReadFile(paths[0])
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestVendorMatrixZeroAndSort(t *testing.T) {
	names := strings.Fields("深信服 华为 腾讯云 阿里云 天融信 安恒 长亭 青藤云 IP-guard 华三 思科 山石网科 科士达 闪捷 昂楷 吉大正元 派拉 大疆 瀚特云 文亭")
	seeds := regexp.MustCompile(`\('([^']+)', '([^']+)', '(\[.*?\])', (\d+)\)`).FindAllStringSubmatch(migration(t, "013"), -1)
	if len(seeds) != 20 {
		t.Fatalf("原厂数=%d", len(seeds))
	}
	rows := make([]vendor, 20)
	for i, v := range seeds {
		if v[2] != names[i] || v[4] != fmt.Sprint(i+1) {
			t.Fatal(v)
		}
		var aliases []string
		if err := json.Unmarshal([]byte(v[3]), &aliases); err != nil {
			t.Fatal(err)
		}
		for _, a := range aliases {
			if NormalizeVendorBrand(a) != v[2] {
				t.Fatalf("别名不一致 %s", a)
			}
		}
		rows[i] = vendor{Brand: v[2], SortOrder: i + 1, ContractAmount: new(float64), PipelineAmount: new(float64)}
	}
	sortMatrix(rows, "contract")
	for i, v := range rows {
		if v.Brand != names[i] || *v.ContractAmountWan != 0 || *v.PipelineAmountWan != 0 || v.CustomerCount != 0 || v.AssetCount != 0 {
			t.Fatal(v)
		}
	}
	*rows[8].ContractAmount = 12500
	*rows[9].PipelineAmount = 20000
	rows[3].CustomerCount = 2
	rows[4].AssetCount = 3
	for by, want := range map[string]string{"contract": "IP-guard", "pipeline": "华三", "customer": "阿里云", "asset": "天融信"} {
		sortMatrix(rows, by)
		if rows[0].Brand != want {
			t.Errorf("%s: %s", by, rows[0].Brand)
		}
	}
}

func TestCustomerStages(t *testing.T) {
	for _, edge := range [][2]string{{"机会分析", "机会验证"}, {"机会验证", "机会跟进"}, {"机会跟进", "机会成交"}, {"机会跟进", "机会关闭"}} {
		if !validTransition(edge[0], edge[1]) {
			t.Fatal(edge)
		}
	}
	if validTransition("机会分析", "机会成交") || validTransition("机会成交", "机会关闭") || validTransition("机会关闭", "机会分析") {
		t.Fatal("非法流转")
	}
}

func TestBuildRenewalContractNo(t *testing.T) {
	if got := buildRenewalContractNo("XF-202612-051"); got != "XSHT-XF-202612-051" {
		t.Fatalf("unexpected contract no: %s", got)
	}
	if got := buildRenewalContractNo("  RN-998  "); got != "XSHT-XF-RN-998" {
		t.Fatalf("unexpected contract no: %s", got)
	}
	if got := buildRenewalContractNo(""); !strings.HasPrefix(got, "XSHT-XF-") || len(got) <= len("XSHT-XF-") {
		t.Fatalf("expected generated suffix, got %s", got)
	}
}

func TestMatchesExpirySelection(t *testing.T) {
	if !matchesExpirySelection(-3, "已过保", "") || matchesExpirySelection(0, "已过保", "") {
		t.Fatal("已过保 filter mismatch")
	}
	if !matchesExpirySelection(15, "30天内", "") || matchesExpirySelection(-1, "30天内", "") || matchesExpirySelection(31, "30天内", "") {
		t.Fatal("30天内 filter mismatch")
	}
	if !matchesExpirySelection(45, "60天内", "") || matchesExpirySelection(61, "60天内", "") {
		t.Fatal("60天内 filter mismatch")
	}
	if !matchesExpirySelection(90, "90天内", "") || matchesExpirySelection(91, "90天内", "") {
		t.Fatal("90天内 filter mismatch")
	}
	if !matchesExpirySelection(35, "", "60d") || matchesExpirySelection(20, "", "60d") {
		t.Fatal("60d bucket mismatch")
	}
}

func TestVendorMatrixNullAmountsSort(t *testing.T) {
	rows := []vendor{
		{Brand: "深信服", SortOrder: 1, AssetCount: 2, CustomerCount: 1},
		{Brand: "华为", SortOrder: 2, AssetCount: 8, CustomerCount: 5},
		{Brand: "文亭", SortOrder: 20, AssetCount: 0, CustomerCount: 0},
	}
	sortMatrix(rows, "contract")
	if rows[0].Brand != "深信服" || rows[0].ContractAmountWan != nil || rows[0].PipelineAmountWan != nil {
		t.Fatalf("masked contract sort should preserve order & nil amounts: %+v", rows[0])
	}
	sortMatrix(rows, "asset")
	if rows[0].Brand != "华为" {
		t.Fatalf("expected 华为 first by asset, got %s", rows[0].Brand)
	}
	sortMatrix(rows, "customer")
	if rows[0].Brand != "华为" {
		t.Fatalf("expected 华为 first by customer, got %s", rows[0].Brand)
	}
}

func TestConfirmRenewalWinRouteAndValidation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	perm := testAccess{&rbac.Module{}}
	deps := &shared.Deps{Features: perm, Perm: perm}

	r := gin.New()
	var currentUser *shared.AuthUser
	r.Use(func(c *gin.Context) {
		if currentUser != nil {
			c.Set(shared.ContextUserKey, currentUser)
		}
	})
	RegisterRoutes(r.Group("/api/v1"), deps)

	call := func(path, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest("POST", "/api/v1/operations"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(rec, req)
		return rec
	}

	// 未登录拦截 401
	if rec := call("/renewals/rn-1/confirm-win", `{}`); rec.Code != 401 {
		t.Fatalf("expected 401 unauthenticated, got %d %s", rec.Code, rec.Body.String())
	}

	currentUser = &shared.AuthUser{ID: "u", Name: "负责人", DeptID: "d", DataScope: shared.ScopeBusinessRelated}

	// 非法 JSON 拦截 400
	if rec := call("/renewals/rn-1/confirm-win", `{invalid`); rec.Code != 400 {
		t.Fatalf("expected 400 bad json, got %d %s", rec.Code, rec.Body.String())
	}

	// 核验项数量非法拦截 400
	if rec := call("/renewals/rn-1/confirm-win", `{"renewalChecks":[true]}`); rec.Code != 400 {
		t.Fatalf("expected 400 invalid checks length, got %d %s", rec.Code, rec.Body.String())
	}

	// 负数金额拦截 400
	if rec := call("/renewals/rn-1/confirm-win", `{"renewalChecks":[true,true],"amount":-50}`); rec.Code != 400 {
		t.Fatalf("expected 400 negative amount, got %d %s", rec.Code, rec.Body.String())
	}
}

type restrictedSalesAccess struct {
	*rbac.Module
	featureEnabled bool
}

func (a restrictedSalesAccess) IsEnabled(context.Context, string) bool { return a.featureEnabled }
func (a restrictedSalesAccess) HasAction(_ context.Context, _ *shared.AuthUser, _, _ string) bool {
	return false
}

func TestVendorMatrixSalesReadAccess(t *testing.T) {
	gin.SetMode(gin.TestMode)

	build := func(enabled bool, user *shared.AuthUser) *gin.Engine {
		perm := restrictedSalesAccess{Module: &rbac.Module{}, featureEnabled: enabled}
		deps := &shared.Deps{Features: perm, Perm: perm}
		r := gin.New()
		r.Use(func(c *gin.Context) {
			if user != nil {
				c.Set(shared.ContextUserKey, user)
			}
		})
		RegisterRoutes(r.Group("/api/v1"), deps)
		return r
	}

	salesUser := &shared.AuthUser{ID: "user:wanghy", Name: "王海洋", DeptID: "dept:sales-1", DataScope: shared.ScopeBusinessRelated}

	// 1. 未登录返回 401
	rec := httptest.NewRecorder()
	build(true, nil).ServeHTTP(rec, httptest.NewRequest("GET", "/api/v1/operations/vendor-matrix", nil))
	if rec.Code != 401 {
		t.Fatalf("expected 401 unauthenticated, got %d %s", rec.Code, rec.Body.String())
	}

	// 2. 特性关闭时返回 403
	rec = httptest.NewRecorder()
	build(false, salesUser).ServeHTTP(rec, httptest.NewRequest("GET", "/api/v1/operations/vendor-matrix", nil))
	if rec.Code != 403 {
		t.Fatalf("expected 403 when feature disabled, got %d %s", rec.Code, rec.Body.String())
	}

	// 3. 普通销售无 operation.brandMatrix:view 权限仍可放行进入 vendorMatrix 只读脱敏处理器（传非法 sortBy 到达 handler 校验返回 400 而非 403）
	rec = httptest.NewRecorder()
	build(true, salesUser).ServeHTTP(rec, httptest.NewRequest("GET", "/api/v1/operations/vendor-matrix?sortBy=invalid", nil))
	if rec.Code != 400 {
		t.Fatalf("expected 400 from vendorMatrix handler (bypassing 403), got %d %s", rec.Code, rec.Body.String())
	}

	// 4. 写接口 brand-actions 依然严格受 RBAC 保护返回 403
	rec = httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/api/v1/operations/brand-actions", strings.NewReader(`{"actionType":"lead","items":[{"id":"a0"}]}`))
	req.Header.Set("Content-Type", "application/json")
	build(true, salesUser).ServeHTTP(rec, req)
	if rec.Code != 403 {
		t.Fatalf("expected 403 for brand-actions without convert perm, got %d %s", rec.Code, rec.Body.String())
	}
}

type testAccess struct{ *rbac.Module }

func (testAccess) IsEnabled(context.Context, string) bool { return true }
func (testAccess) HasAction(_ context.Context, u *shared.AuthUser, resource, action string) bool {
	return resource != "field" || u.ID == "u"
}

// 显式启用真实 PostgreSQL 和 Redis 验证。所有 DDL、业务写入均在独立 schema 内回滚。
func TestOperationPostgres(t *testing.T) {
	if os.Getenv("OPERATION_TEST_PG") != "1" {
		t.Skip("设置 OPERATION_TEST_PG=1 运行隔离集成测试")
	}
	cfg := config.Load()
	cfg.AppEnv = "test"
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.RedisDB != 6 {
		t.Fatal("请检查测试库配置")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("测试库连接失败")
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx := db.Begin()
	if tx.Error != nil {
		t.Fatal(tx.Error)
	}
	defer tx.Rollback()
	exec := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := "be13_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	exec("CREATE SCHEMA " + schema)
	exec("SET LOCAL search_path TO " + schema)
	for _, prefix := range []string{"001", "006", "007", "008", "010"} {
		sql := migration(t, prefix)
		// 只使用依赖表结构，移除各模块的演示数据。
		ddl := regexp.MustCompile(`(?m)^(INSERT INTO|WITH )`).Split(sql, 2)[0]
		exec(ddl)
	}
	exec(strings.SplitN(migration(t, "012"), ";", 2)[0])
	exec(migration(t, "013"))
	exec(migration(t, "013"))
	exec(migration(t, "021"))
	exec(migration(t, "021"))
	exec(migration(t, "004"))
	exec(migration(t, "038"))
	exec(migration(t, "038"))
	exec(migration(t, "039"))
	exec(migration(t, "039"))
	exec(migration(t, "074"))
	cfg.RedisKeyPrefix = "zhonganoa:" + schema + ":"
	client, err := infra.ConnectRedis(cfg)
	if err != nil {
		t.Fatal("Redis 连接失败")
	}
	defer client.Close()
	perm := testAccess{&rbac.Module{}}
	deps := &shared.Deps{DB: tx, Cfg: cfg, Redis: client, Features: perm, Perm: perm}
	u := &shared.AuthUser{ID: "u", Name: "负责人", DeptID: "d", DataScope: shared.ScopeBusinessRelated}
	s := service{deps}
	rows, err := s.matrix(tx, u, "contract")
	if err != nil || len(rows) != 20 {
		t.Fatalf("空矩阵 %v %d", err, len(rows))
	}
	for i, r := range rows {
		if r.SortOrder != i+1 || *r.ContractAmount != 0 || *r.PipelineAmount != 0 || r.CustomerCount != 0 || r.AssetCount != 0 {
			t.Fatal(r)
		}
	}
	exec(`INSERT INTO sys_users(id,username,password_hash,name) VALUES ('u','u','test','负责人');
 INSERT INTO crm_customers(id,code,name,normalized_name,owner_id) VALUES ('c','C','客户','c','u'),('other','O','其他','o','x');
 INSERT INTO crm_customer_assets(id,customer_id,customer_name,contract_no,vendor_brand,product_model,sn_code,quantity,service_start,service_end,owner_id,dept_id)
 SELECT 'a'||n,'c','客户','HT','ipg','M','SN'||n,2,current_date-10,current_date+n,'u','d'
 FROM unnest(ARRAY[-1,0,30,31,60,61,90,91]) AS t(n);
 INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,brand,contract_mode,total_amount,status)
 VALUES ('s','S','合同','p','c','客户','u','负责人','d','IP-guard','自产',123.45,'履约中'),
 ('s2','S2','未生效','p','c','客户','u','负责人','d','IPG','自产',999,'待审批'),
 ('s3','S3','其他','p','other','其他','x','其他','d','IPG','自产',999,'已完成');
 INSERT INTO sal_projects(id,project_no,name,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,vendor_brands_json,stage)
 VALUES ('p','P','商机','客户','u','负责人','d','业务部',200,'常规','["IPG","H3C"]','2-1'),
 ('p2','P2','丢单','客户','u','负责人','d','业务部',999,'常规','["IPG"]','lost'),
 ('p3','P3','在途','客户','u','负责人','d','业务部',35,'常规','["IPG"]','1-1');
 INSERT INTO sal_project_products(id,project_id,vendor_brand,product_model,quantity,unit_price,subtotal)
 VALUES ('i','p','ipg','M',1,80,80),('j','p','H3C','N',1,120,120)`)
	rows, err = s.matrix(tx, u, "contract")
	if err != nil {
		t.Fatal(err)
	}
	v := rows[0]
	if v.Brand != "IP-guard" || *v.ContractAmount != 123.45 || *v.PipelineAmount != 115 || v.CustomerCount != 1 || v.AssetCount != 14 || v.ExpiringAssetCount != 12 || rows[1].Brand != "华三" || *rows[1].PipelineAmount != 120 {
		t.Fatalf("聚合错误 %+v", v)
	}

	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(r.Group("/operations-test"), deps)
	call := func(method, path, body string, want int) map[string]any {
		t.Helper()
		rec := httptest.NewRecorder()
		base := "/operations-test/operations"
		if strings.HasPrefix(path, "/operation/") {
			base = "/operations-test"
		}
		req := httptest.NewRequest(method, base+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body.String())
		}
		var env struct {
			Data any `json:"data"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
			t.Fatal(err)
		}
		data, _ := env.Data.(map[string]any)
		return data
	}
	exec("UPDATE crm_customer_assets SET owner_id='previous' WHERE id='a30'")
	ctx := context.Background()
	key := deps.RedisKey("cron:renewal_lock")
	if err := client.Set(ctx, key, "other", time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	defer client.Del(ctx, key)
	call("POST", "/renewals/generate", "", 409)
	if client.Get(ctx, key).Val() != "other" {
		t.Fatal("释放了其他实例持有的锁")
	}
	client.Del(ctx, key)
	if call("POST", "/renewals/generate", "", 200)["createdCount"] != float64(6) {
		t.Fatal("派生数不正确")
	}
	if n, err := GenerateRenewals(ctx, deps); err != nil || n != 0 {
		t.Fatalf("重复派生 %d %v", n, err)
	}
	exec("SAVEPOINT marketing_actions")
	exec(`CREATE TABLE srv_inspections(id text,customer_id text,customer_name text,sn_code text,scheduled_date date,engineer_name text,title text,status text);
 CREATE TABLE srv_msp_synced_tickets(id text,external_ticket_id text,customer_id text,customer_name text,synced_at timestamptz,engineer_name text,work_hours numeric,title text,status text);`)
	exec(migration(t, "077"))
	exec(`INSERT INTO srv_msp_synced_tickets(id,external_ticket_id,customer_id,customer_name,contract_no,actual_man_days,service_mode,title,status,synced_at)
 VALUES('m1','M1','c','客户','HT',0.5,'远程','技术支持','已闭环',now()),('m2','M2','other','其他','HT',1,'上门','其他客户','已闭环',now())`)
	list := call("GET", "/operation/renewals", "", 200)["items"].([]any)
	if len(list) != 6 {
		t.Fatal("续费营销列表未按权限返回")
	}
	keyID := list[0].(map[string]any)["id"].(string)
	prefix := "/operation/renewals/" + keyID
	if list[0].(map[string]any)["serviceCount"] != float64(1) || len(call("GET", prefix+"/detail-tabs", "", 200)["serviceRecords"].([]any)) != 1 {
		t.Fatal("服务次数与客户范围不符")
	}
	for range 2 {
		if call("POST", prefix+"/sub-step", `{"stepKey":"bomSynced","checked":true}`, 200)["coverageCount"] != float64(1) {
			t.Fatal("清单重复计数")
		}
	}
	call("POST", prefix+"/sub-step", `{"stepKey":"contractSigned","checked":true}`, 400)
	call("POST", prefix+"/sub-step", `{"action":"mark_lost","lostType":"价格偏高","lostContactName":"李","lostRemark":"预算不足"}`, 200)
	call("POST", prefix+"/sub-step", `{"action":"reactivate"}`, 200)
	if len(call("GET", prefix+"/detail-tabs", "", 200)["followLogs"].([]any)) < 3 {
		t.Fatal("缺少跟进日志")
	}
	exec(`CREATE TABLE sal_price_approvals(id text,approval_no text,project_id text,created_at timestamptz,owner_id text,status text,sales_total numeric);
 CREATE TABLE sal_price_approval_items(approval_id text,quantity int,list_price numeric);
 INSERT INTO sal_price_approvals VALUES('price1','P1','p',now(),'u','approved',90);
 INSERT INTO sal_price_approval_items VALUES('price1',2,50);
 UPDATE op_renewal_projects SET orig_contract_no='S' WHERE customer_id='c'`)
	prices := call("GET", prefix+"/detail-tabs", "", 200)["priceApprovals"].([]any)
	if len(prices) != 1 || prices[0].(map[string]any)["discountRate"] != "90.0%" {
		t.Fatal("价格审批未关联")
	}
	exec("ROLLBACK TO SAVEPOINT marketing_actions")
	exec("SAVEPOINT long_notice")
	exec(`CREATE TABLE sys_configs(config_key text PRIMARY KEY,config_value text);
 INSERT INTO sys_configs VALUES ('operation.renewal.notice_days','120')`)
	if n, err := GenerateRenewals(ctx, deps); err != nil || n != 1 {
		t.Fatal("未覆盖第 91 天", n, err)
	}
	extended, err := s.matrix(tx, u, "contract")
	if err != nil || len(extended) == 0 || extended[0].ExpiringAssetCount != 14 {
		t.Fatal("原厂矩阵提醒范围不符", err)
	}
	exec("ROLLBACK TO SAVEPOINT long_notice")
	var snapshots int64
	if err := tx.Table("op_renewal_items i").Joins("JOIN op_renewal_projects r ON r.id=i.renewal_id").Where("r.owner_id='u' AND i.quantity=2").Count(&snapshots).Error; err != nil || snapshots != 6 {
		t.Fatalf("renewal snapshot/owner: %d (%v)", snapshots, err)
	}
	if client.Exists(ctx, key).Val() != 0 {
		t.Fatal("锁未释放")
	}
	for bucket, count := range map[string]float64{"30d": 2, "60d": 2, "90d": 2, "expired": 0} {
		if call("GET", "/renewals?expiryBucket="+bucket, "", 200)["total"] != count {
			t.Fatal(bucket)
		}
	}
	var id string
	if err := tx.Raw("SELECT id FROM op_renewal_projects WHERE asset_id='a30' AND target_year=extract(year FROM service_end)").Scan(&id).Error; err != nil || id == "" {
		t.Fatal("目标年度错误")
	}
	call("PATCH", "/renewals/"+id, `{"amount":88,"snCode":"SN-NEW","linkedContractCode":"HT-NEW","expiryDate":"2027-01-03","progress":30}`, 200)
	items := call("GET", "/renewals/"+id+"/items", "", 200)["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["snCode"] != "SN30" {
		t.Fatal("renewal source lost")
	}
	var saved renewal
	if err := tx.Table("op_renewal_projects").Select("sn_code,orig_contract_no,estimated_amount,stage,service_end::text AS service_end").Where("id=?", id).Take(&saved).Error; err != nil || saved.SNCode != "SN-NEW" || saved.OrigContractNo != "HT-NEW" || *saved.EstimatedAmount != 88 || saved.Stage != "初谈摸底" || saved.ServiceEnd != "2027-01-03" {
		t.Fatal(saved, err)
	}
	call("PATCH", "/renewals/"+id, `{"progress":100}`, 400)
	call("PATCH", "/renewals/"+id, `{"stage":"已签约"}`, 400)
	call("PATCH", "/renewals/"+id, `{"expiryDate":"2027-02-30"}`, 400)
	call("PATCH", "/renewals/"+id, `{"winStatus":"必签","stage":"报价","estimatedAmount":100,"progress":60,"renewalChecks":[true,false],"extra":"下周回访"}`, 200)
	pools := call("GET", "/renewals", "", 200)["pools"].(map[string]any)
	if len(pools) != 3 || pools["必签"].(map[string]any)["amount"] != float64(100) {
		t.Fatal(pools)
	}
	board := pools["必签"].(map[string]any)["items"].([]any)[0].(map[string]any)
	if board["progress"] != float64(60) || board["extra"] != "下周回访" || board["renewalChecks"].([]any)[0] != true {
		t.Fatal(board)
	}
	exec("UPDATE op_renewal_projects SET service_end=current_date-1 WHERE asset_id='a0'")
	if call("GET", "/renewals?expiryBucket=expired", "", 200)["total"] != float64(1) {
		t.Fatal("已过保未归类")
	}
	boardResp := call("GET", "/renewals/board?expiryFilter=60天内", "", 200)
	if _, ok := boardResp["items"].([]any); !ok {
		t.Fatal("board items missing", boardResp)
	}
	if counts, ok := boardResp["expiryCounts"].(map[string]any); !ok || counts["expired"] != float64(1) {
		t.Fatal("board expiryCounts invalid", boardResp)
	}
	exec("SAVEPOINT history")
	exec("INSERT INTO op_renewal_projects(id,renewal_no,asset_id,target_year,customer_id,customer_name,vendor_brand,service_end,owner_id,owner_name,dept_id,stage,estimated_amount) SELECT 'past','XF-past',asset_id,target_year-1,customer_id,customer_name,vendor_brand,service_end-365,owner_id,owner_name,dept_id,'已签约',79.65 FROM op_renewal_projects WHERE win_status='必签'")
	withHistory := call("GET", "/renewals/board?pool=必签", "", 200)["items"].([]any)[0].(map[string]any)
	if withHistory["lastYearPremium"] != float64(79.65) || withHistory["renewCount"] != float64(2) {
		t.Fatal("上期保费与次数错误", withHistory)
	}
	exec("ROLLBACK TO SAVEPOINT history")
	// confirm-win：未完成双项核验拦截 400，补齐双项核验后落库 200 且幂等不重复生成合同
	call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,false]}`, 400)
	call("PATCH", "/renewals/"+id, `{"amount":0}`, 200)
	call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,true]}`, 400)
	call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,true],"amount":0.003}`, 400)
	call("PATCH", "/renewals/"+id, `{"amount":3.141}`, 400)
	call("PATCH", "/renewals/"+id, `{"amount":100.05}`, 200)
	call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,true],"amount":0}`, 400)
	// A failed approval start rolls back the contract, its lines and the renewal state.
	exec("SAVEPOINT before_approval")
	exec("CREATE FUNCTION reject_start() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$; CREATE TRIGGER reject_start BEFORE INSERT ON wf_instances FOR EACH ROW EXECUTE FUNCTION reject_start()")
	call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,true],"amount":128000}`, 500)
	var count int64
	if err := tx.Table("com_sales_contracts").Where("project_id=?", id).Count(&count).Error; err != nil || count != 0 {
		t.Fatal("orphan contract", err, count)
	}
	if err := tx.Table("op_renewal_projects").Where("id=? AND stage='已签约'", id).Count(&count).Error; err != nil || count != 0 {
		t.Fatal("renewal committed without workflow", err, count)
	}
	exec("ROLLBACK TO SAVEPOINT before_approval")
	winData := call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,true],"amount":128000}`, 200)
	if winData["progress"] != float64(100) || winData["winStatus"] != "必签" || winData["stage"] != "已签约" || winData["contractCode"] == "" {
		t.Fatal("confirm-win response mismatch", winData)
	}
	// 幂等重复确认仍返回 200 且只存在一份续约合同
	call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,true]}`, 200)
	confirmed := call("GET", "/renewals/board?pool=必签", "", 200)["items"].([]any)[0].(map[string]any)
	if confirmed["renewalContractCode"] != winData["contractCode"] || confirmed["amount"] != float64(128000) || confirmed["lastYearPremium"] != nil {
		t.Fatal("续费看板未回读成交金额和真实续约合同", confirmed)
	}
	retry := call("POST", "/renewals/"+id+"/confirm-win", `{"amount":98765}`, 200)
	if winData["workflowId"] == "" || retry["workflowId"] != winData["workflowId"] || retry["contractCode"] != winData["contractCode"] || retry["confirmedAt"] != winData["confirmedAt"] {
		t.Fatal("重复确认改变合同", retry)
	}
	call("PATCH", "/renewals/"+id, `{"status":"参与","progress":20}`, 409)
	call("PATCH", "/renewals/"+id, `{"extra":"跟进完成"}`, 200)
	var amount float64
	if err := tx.Table("op_renewal_projects").Where("id=?", id).Select("estimated_amount").Scan(&amount).Error; err != nil || amount != 128000 {
		t.Fatal(amount, err)
	}
	var renewContractCount int64
	if err := tx.Table("com_sales_contracts").Where("contract_no=?", winData["contractCode"]).Count(&renewContractCount).Error; err != nil || renewContractCount != 1 {
		t.Fatalf("expected 1 renewal contract, got %d (%v)", renewContractCount, err)
	}
	var bound int64
	if err := tx.Raw(`SELECT count(*) FROM com_sales_contracts c JOIN wf_instances w ON w.related_biz_id=c.id
       JOIN com_sales_contract_items i ON i.contract_id=c.id
       WHERE c.contract_no=? AND c.status='待审批' AND w.status='RUNNING' AND i.quantity*i.unit_price=c.total_amount
       AND w.amount=c.total_amount AND w.id=?`, winData["contractCode"], winData["workflowId"]).Scan(&bound).Error; err != nil || bound != 1 {
		t.Fatalf("missing renewal approval or lines: %d %v", bound, err)
	}
	// Only the previously active contract and eight assets belong in the matrix before approval.
	if got := call("GET", "/vendor-matrix?brand=ipg&sortBy=pipeline", "", 200)["detailRows"].([]any); len(got) != 9 {
		t.Fatal(got)
	}
	call("POST", "/brand-actions", `{"actionType":"lead","items":[{"id":"a0"},{"id":"unknown"}]}`, 404)
	for action, table := range map[string]string{"ticket": "srv_tickets_400", "lead": "sal_leads", "operate": "op_customer_operations"} {
		data := call("POST", "/brand-actions", `{"actionType":"`+action+`","items":[{"id":"a0"},{"id":"a0"},{"sourceType":"contract","id":"s"}]}`, 200)
		var n int64
		if err := tx.Table(table).Where("customer_id='c' AND vendor_brand='IP-guard'").Count(&n).Error; err != nil || n != 2 || data["processedCount"] != float64(2) {
			t.Fatal(action, n, err)
		}
	}
	var sn string
	if err := tx.Raw("SELECT sn_code FROM srv_tickets_400 WHERE sn_code<>''").Scan(&sn).Error; err != nil || sn != "SN0" {
		t.Fatal("设备 SN 未写入工单", sn)
	}
	first := call("POST", "/brand-actions", `{"actionType":"lead","idempotencyKey":"retry","items":[{"id":"a0"},{"id":"a30"}]}`, 200)
	retryAction := call("POST", "/brand-actions", `{"actionType":"lead","idempotencyKey":"retry","items":[{"id":"a30"},{"id":"a0"},{"id":"a0"}]}`, 200)
	if fmt.Sprint(first["createdIds"]) != fmt.Sprint(retryAction["createdIds"]) {
		t.Fatal("retry duplicated leads")
	}
	call("POST", "/brand-actions", `{"actionType":"lead","idempotencyKey":"retry","items":[{"id":"a30"}]}`, 409)
	newOp := call("POST", "/customer-operations", `{"customerId":"c","title":"终端续保","brand":"ipg","amount":800}`, 200)
	p := "/customer-operations/" + newOp["id"].(string)
	call("PATCH", p, `{"title":"续保核对","amount":900}`, 200)
	call("PATCH", p+"/stage", `{"stage":"机会验证","note":"已回访","progress":45}`, 200)
	var opRow customerOp
	if err := tx.Table("op_customer_operations").Where("id=?", newOp["id"]).Take(&opRow).Error; err != nil || opRow.Note != "已回访" || opRow.Title != "续保核对" || opRow.Progress == nil || *opRow.Progress != 45 || *opRow.EstimatedAmount != 900 || opRow.VendorBrand != "IP-guard" {
		t.Fatal(opRow, err)
	}
	call("PATCH", p+"/stage", `{"stage":"机会跟进","progress":100}`, 400)
	matrix := call("GET", "/vendor-matrix?sourceType=productOp&brand=ipg", "", 200)
	if len(matrix["detailRows"].([]any)) != 3 || matrix["summary"].(map[string]any)["totalCustomers"] != float64(1) {
		t.Fatal(matrix)
	}
	call("POST", "/brand-actions", `{"actionType":"lead","items":[{"sourceType":"productOp","id":"`+newOp["id"].(string)+`"}]}`, 200)
	op := call("POST", "/customer-ops", `{"customerId":"c","title":"二次经营","vendorBrand":"H3C"}`, 200)
	path := "/customer-ops/" + op["id"].(string)
	call("PATCH", path, `{"stage":"机会成交"}`, 400)
	for _, stage := range []string{"机会验证", "机会跟进", "机会成交"} {
		call("PATCH", path, `{"stage":"`+stage+`"}`, 200)
	}
	call("GET", "/customer-ops", "", 200)
	u.ID = "x"
	call("GET", "/renewals/"+id+"/items", "", 404)
	call("PATCH", p, `{"note":"越权"}`, 404)
	call("PATCH", "/renewals/"+id, `{"amount":9}`, 403)
	if call("GET", "/renewals", "", 200)["total"] != float64(0) {
		t.Fatal("越权读取")
	}
	call("PATCH", "/renewals/"+id, `{"winStatus":"可控"}`, 404)
	call("POST", "/renewals/"+id+"/confirm-win", `{"renewalChecks":[true,true]}`, 404)
	call("POST", "/brand-actions", `{"actionType":"ticket","items":[{"id":"a0"}]}`, 404)
	masked := call("GET", "/vendor-matrix", "", 200)["vendors"].([]any)
	for _, v := range masked {
		if v.(map[string]any)["contractAmount"] != nil {
			t.Fatal("未隐藏金额")
		}
	}
	testRebateRoutes(t, deps, exec)
}

func TestRenewalSchedule(t *testing.T) {
	now := time.Date(2026, 12, 31, 17, 59, 0, 0, time.UTC)
	first := nextRenewalScan(now)
	if first.Sub(now) != time.Minute || first.Hour() != 2 || nextRenewalScan(first).Sub(first) != 24*time.Hour {
		t.Fatal("unexpected China time", first)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	RunRenewalSchedule(ctx, nil)
	if n, err := GenerateRenewals(ctx, &shared.Deps{Features: restrictedSalesAccess{}}); n != 0 || err != nil {
		t.Fatal("disabled schedule touched storage")
	}
}
