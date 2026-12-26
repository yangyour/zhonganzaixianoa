package analytics

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func router(deps *shared.Deps, u *shared.AuthUser) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	RegisterRoutes(r.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) }), deps)
	return r
}

func request(t *testing.T, r *gin.Engine, method, path, body string, status int) []byte {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != status {
		t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, status, w.Body)
	}
	return w.Body.Bytes()
}

func decode[T any](t *testing.T, b []byte) T {
	t.Helper()
	var x struct {
		Data T `json:"data"`
	}
	if err := json.Unmarshal(b, &x); err != nil {
		t.Fatal(err)
	}
	return x.Data
}

func TestQuarterRatios(t *testing.T) {
	r := router(&shared.Deps{}, &shared.AuthUser{ID: "admin", IsAdmin: true})
	for _, body := range []string{`{"q1":20,"q2":25,"q3":25,"q4":29}`, `{"q1":20,"q2":25,"q3":25,"q4":31}`, `{"q1":-1,"q2":25,"q3":25,"q4":51}`} {
		request(t, r, "PUT", "/targets/quarter-ratios", body, 400)
	}
	if !(ratios{2026, 20, 25, 25, 30}).valid() {
		t.Fatal("100% rejected")
	}
}

func TestTemplateWeights(t *testing.T) {
	r := router(&shared.Deps{}, &shared.AuthUser{ID: "admin", IsAdmin: true})
	for _, w := range []int{39, 41, -1, 0} {
		body := fmt.Sprintf(`{"name":"销售","items":[{"metricCode":"A","weight":60,"target":1},{"metricCode":"B","weight":%d,"target":1}]}`, w)
		request(t, r, "POST", "/kpi/templates", body, 400)
	}
	if !validItems([]item{{MetricCode: "A", Weight: 60, Target: 1}, {MetricCode: "B", Weight: 40, Target: 1}}) {
		t.Fatal("valid template rejected")
	}
}

func TestCoverageAndZero(t *testing.T) {
	for _, tc := range []struct {
		target, signed, must, gap, coverage float64
		alert                               bool
	}{
		{0.2, 0, 0.3, 0.2, 1.5, false}, {100, 60, 59, 40, 1.475, true}, {100, 60, 60, 40, 1.5, false}, {100, 60, 61, 40, 1.525, false},
		{100, 100, 60, 0, 0, false}, {0, 0, 0, 0, 0, false}, {10, 12, 0, 0, 0, false},
	} {
		p := progress{TotalTargetWan: tc.target, SignedWan: tc.signed, MustWinWan: tc.must}
		p.calculate()
		if p.GapWan != tc.gap || p.MustWinCoverage != tc.coverage || p.IsCoverageAlert != tc.alert {
			t.Fatalf("%+v => %+v", tc, p)
		}
		if _, err := json.Marshal(p); err != nil {
			t.Fatal(err)
		}
	}
}

func TestCalibrationPreservesEvidence(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	conn, _ := db.DB()
	defer conn.Close()
	for _, sql := range []string{
		"CREATE TABLE sys_users (id text PRIMARY KEY)",
		"INSERT INTO sys_users VALUES ('sales')",
		"CREATE TABLE kpi_evaluations(id text,user_id text,system_actual_value numeric,calibrated_score numeric,calibration_reason text,evidence_records text)",
		"INSERT INTO kpi_evaluations VALUES ('e','sales',123.45,NULL,NULL,'[1]')",
	} {
		if err = db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	u := &shared.AuthUser{ID: "lead", IsAdmin: true}
	r := router(&shared.Deps{DB: db}, u)
	path := "/kpi/evaluations/e/calibrate"
	request(t, r, "POST", path, `{"calibrated_score":80,"calibration_reason":" "}`, 400)
	request(t, r, "POST", path, `{"calibrated_score":0,"calibration_reason":"复核","system_actual_value":999,"evidence_records":[]}`, 200)
	request(t, r, "POST", path, `{"calibratedScore":85.5,"note":"主管复核确认"}`, 200)
	var row evaluation
	if err = db.Table("kpi_evaluations").Take(&row).Error; err != nil {
		t.Fatal(err)
	}
	if row.SystemActualValue != 123.45 || row.Snapshot != "[1]" || row.CalibratedScore == nil || *row.CalibratedScore != 85.5 || *row.CalibrationReason != "主管复核确认" {
		t.Fatalf("%+v", row)
	}
	u.IsAdmin = false
	request(t, r, "POST", path, `{"calibrated_score":88,"calibration_reason":"复核"}`, 403)
}

func TestIndicatorsAliasAndCodeMapping(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	conn, _ := db.DB()
	defer conn.Close()
	for _, sql := range []string{
		"CREATE TABLE kpi_metric_definitions (code text PRIMARY KEY, name text, unit text, builtin boolean)",
		"INSERT INTO kpi_metric_definitions VALUES ('KPI_CONTRACT_SIGNED','合同签约额','元',1)",
	} {
		if err = db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	r := router(&shared.Deps{DB: db}, &shared.AuthUser{ID: "admin", IsAdmin: true})
	m1 := decode[[]metric](t, request(t, r, "GET", "/kpi/metrics", "", 200))
	m2 := decode[[]metric](t, request(t, r, "GET", "/kpi/indicators", "", 200))
	if len(m1) != 1 || len(m2) != 1 || m1[0].Code != m2[0].Code {
		t.Fatalf("metrics vs indicators mismatch: %+v / %+v", m1, m2)
	}
	if canonicalMetricCode("KPI_SALES_SIGN") != "KPI_CONTRACT_SIGNED" {
		t.Fatal("alias mapping failed")
	}
	s, e := resolveEvidencePeriod("", "", "2026 Q4")
	if s != "2026-10-01" || e != "2026-12-31" {
		t.Fatalf("unexpected Q4 period: %s..%s", s, e)
	}
}

func TestBuildRealtimeDeptStats(t *testing.T) {
	rows := []progressRecord{
		{SourceType: "project", Stage: "3-2", Department: "销售一部（政企与制造）", Progress: 70},
		{SourceType: "project", Stage: "3-3", Department: "销售一部（政企与制造）", Progress: 90},
		{SourceType: "project", Stage: "2-1", Department: "销售一部（政企与制造）", Progress: 40},
		{SourceType: "contract", Stage: "履约中", Department: "销售一部（政企与制造）", Progress: 88},
		{SourceType: "delivery", Stage: "执行", Department: "销售一部（政企与制造）", Progress: 50},
	}
	for i := range rows {
		rows[i].Department = resolveProgressRowDept(rows[i])
	}
	stats := buildRealtimeDeptStats(rows, map[string]int{"售后服务中心": 91})
	if len(stats) != 6 {
		t.Fatalf("expected 6 core departments, got %d: %+v", len(stats), stats)
	}
	byDept := map[string]realtimeDeptStat{}
	for _, s := range stats {
		byDept[s.Department] = s
	}
	if byDept["销售一部"].AvgProgress != 80 || byDept["销售一部"].Count != 2 {
		t.Fatalf("unexpected 销售一部 stat: %+v", byDept["销售一部"])
	}
	if byDept["售前方案部"].AvgProgress != 40 || byDept["售前方案部"].Count != 1 {
		t.Fatalf("unexpected 售前方案部 stat: %+v", byDept["售前方案部"])
	}
	if byDept["商务中心"].AvgProgress != 88 || byDept["商务中心"].Count != 1 {
		t.Fatalf("unexpected 商务中心 stat: %+v", byDept["商务中心"])
	}
	if byDept["交付工程部"].AvgProgress != 50 || byDept["交付工程部"].Count != 1 {
		t.Fatalf("unexpected 交付工程部 stat: %+v", byDept["交付工程部"])
	}
	if byDept["售后服务中心"].AvgProgress != 91 || byDept["销售二部"].AvgProgress != 0 {
		t.Fatalf("quiet departments must use real data or zero: %+v", stats)
	}

	emptyStats := buildRealtimeDeptStats(nil, nil)
	if len(emptyStats) != 6 {
		t.Fatalf("expected 6 core departments on empty input, got %d", len(emptyStats))
	}
	for _, s := range emptyStats {
		if s.AvgProgress != 0 || s.Count != 0 {
			t.Fatalf("empty input should not fabricate progress: %+v", s)
		}
	}
}

func TestSummarizeCustomerOpConsistency(t *testing.T) {
	rows := []customerOpRawRow{
		{ID: "c1", Name: "客户1", Industry: "信息技术", Tier: "明星客户", OutputY1Wan: 300, IsRepeat: true, ProjectCount: 1},
		{ID: "c2", Name: "客户2", Industry: "半导体", Tier: "金牛客户", ContractWan: 200, RenewWan: 40, IsRepeat: true},
		{ID: "c3", Name: "客户3", Industry: "汽车制造", Tier: "金牛客户", OutputY1Wan: 150, IsRepeat: false},
		{ID: "c4", Name: "客户4", Industry: "金融", Tier: "潜力客户", OutputY1Wan: 100, IsRepeat: true},
		{ID: "c5", Name: "客户5", Industry: "互联网", Tier: "潜力客户", OutputY1Wan: 80, IsRepeat: true},
		{ID: "c6", Name: "客户6", Industry: "医疗", Tier: "常规客户", OutputY1Wan: 60, IsRepeat: false},
		{ID: "c7", Name: "客户7", Industry: "能源", Tier: "常规客户", OutputY1Wan: 50, IsRepeat: true},
		{ID: "c8", Name: "客户8", Industry: "教育", Tier: "常规客户", OutputY1Wan: 40, IsRepeat: false},
		{ID: "c9", Name: "客户9", Industry: "物流", Tier: "常规客户", OutputY1Wan: 20, IsRepeat: false},
	}
	sum := summarizeCustomerOp(rows)
	if sum.TotalOutputWan != 1000 {
		t.Fatalf("expected total 1000, got %v", sum.TotalOutputWan)
	}
	if roundOneDecimal(sum.RepeatAmtWan+sum.NewAmtWan+sum.RenewAmtWan) != sum.TotalOutputWan {
		t.Fatalf("structure sum mismatch: repeat=%v new=%v renew=%v total=%v", sum.RepeatAmtWan, sum.NewAmtWan, sum.RenewAmtWan, sum.TotalOutputWan)
	}
	tierTotal := 0.0
	for _, ts := range sum.TierStats {
		tierTotal = roundOneDecimal(tierTotal + ts.SumWan)
	}
	if tierTotal != sum.TotalOutputWan {
		t.Fatalf("tier total %v != total output %v", tierTotal, sum.TotalOutputWan)
	}
	if len(sum.Top8) != 8 || sum.Top8[0].SharePct != 30 {
		t.Fatalf("top8 share should divide by full totalOutputWan (1000), got %+v", sum.Top8[0])
	}
}

type switches map[string]bool

func (s switches) IsEnabled(_ context.Context, key string) bool { return !s[key] }
func (s switches) RequireFeature(string) gin.HandlerFunc        { return nil }

// 所有迁移和造数仅在私有事务的随机 schema 运行，结束时整体回滚。
func postgresDB(t *testing.T) *gorm.DB {
	t.Helper()
	if os.Getenv("ANALYTICS_TEST_POSTGRES") != "1" {
		t.Skip("set ANALYTICS_TEST_POSTGRES=1 for PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGUser != "zhonganoa_app" || cfg.PGDatabase != "zhonganoa" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" {
		t.Fatal("unexpected database")
	}
	base, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	db := base.Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Error)}).Begin()
	t.Cleanup(func() { db.Rollback(); conn, _ := base.DB(); conn.Close() })
	schema := "analytics_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if err = db.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}
	if err = db.Exec("SET LOCAL search_path TO " + schema).Error; err != nil {
		t.Fatal(err)
	}
	for _, n := range []int{1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 14, 21, 21} {
		files, _ := filepath.Glob(fmt.Sprintf("../../../migrations/%03d_*.sql", n))
		if len(files) == 0 && n >= 11 && n <= 13 {
			continue
		}
		if len(files) != 1 {
			t.Fatal(n, files)
		}
		raw, err := os.ReadFile(files[0])
		if err != nil {
			t.Fatal(err)
		}
		if err = db.Exec(string(raw)).Error; err != nil {
			t.Fatal(n, err)
		}
	}
	return db
}

func TestPostgresAnalytics(t *testing.T) {
	db := postgresDB(t)
	flags := switches{}
	r := router(&shared.Deps{DB: db, Features: flags}, &shared.AuthUser{ID: "admin", IsAdmin: true})
	get := func(path string) []byte { t.Helper(); return request(t, r, "GET", path, "", 200) }
	request(t, r, "PUT", "/targets/quarter-ratios", `{"year":2026,"q1":10,"q2":20,"q3":30,"q4":40}`, 200)
	if decode[ratios](t, get("/targets/quarter-ratios?year=2026")).Q1 != 10 {
		t.Fatal("quarter update")
	}
	request(t, r, "PUT", "/targets/sales-sandbox", `{"year":2026,"ownerId":"user:wanghy","productTargetWan":100,"renewTargetWan":60,"strategicTargetWan":40,"brandTargets":[{"brand":"华为","targetWan":20}]}`, 200)
	data := decode[struct {
		Rows         []sandboxRow
		PeriodFactor float64
	}](t, get("/targets/sales-sandbox?year=2026&period=Q1"))
	if data.PeriodFactor != 0.1 || len(data.Rows) < 2 || data.Rows[1].Progress.TotalTargetWan != 20 || len(data.Rows[1].Record.BrandTargets) != 1 {
		t.Fatalf("%+v", data)
	}
	get("/analytics/realtime-progress")
	get("/analytics/command-screen")
	request(t, r, "PUT", "/targets/ka-clients", `{"customerId":"crm:002082","annualTarget":500}`, 200)
	ka := decode[[]kaClient](t, get("/targets/ka-clients"))
	if len(ka) == 0 || ka[0].AnnualTarget != 500 {
		t.Fatalf("%+v", ka)
	}
	matrix := decode[struct {
		Total  node
		Rows   []node
		Brands []string
	}](t, get("/analytics/bi-matrix?year=2026&brand=华为"))
	if len(matrix.Brands) != 1 || matrix.Total.Total.TargetWan != 120 || len(matrix.Rows[0].Children[0].Children) != 2 {
		t.Fatalf("%+v", matrix)
	}
	defs := decode[[]metric](t, get("/kpi/metrics"))
	if len(defs) != 17 {
		t.Fatal(len(defs))
	}
	tpl := template{Name: "销售"}
	for i, d := range defs {
		w := 5
		if i < 15 {
			w = 6
		}
		tpl.Items = append(tpl.Items, item{MetricCode: d.Code, Target: 100, Weight: w, Capped: true})
	}
	body, _ := json.Marshal(tpl)
	saved := decode[template](t, request(t, r, "POST", "/kpi/templates", string(body), 200))
	if len(decode[template](t, get("/kpi/templates/"+saved.ID)).Items) != 17 {
		t.Fatal("items")
	}
	rows := decode[[]evaluation](t, request(t, r, "POST", "/kpi/templates/"+saved.ID+"/dispatch", `{"userIds":["user:wanghy","user:fangm"],"periodStart":"2026-01-01","periodEnd":"2026-12-31"}`, 200))
	if len(rows) != 34 {
		t.Fatal(len(rows))
	}
	var orig evaluation
	for _, v := range rows {
		if v.MetricCode == "KPI_CONTRACT_SIGNED" && v.UserID == "user:wanghy" {
			orig = v
		}
	}
	if err := db.Exec(`INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,contract_mode,total_amount,sealed,sealed_at,brand)
 VALUES ('proof','proof','签章','p','crm:002082','客户','user:wanghy','王海洋','dept:sales-1','自产',888,true,'2026-12-31 23:59:59+08','华为')`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Transaction(func(tx *gorm.DB) error {
		return tx.Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)}).Exec("UPDATE kpi_evaluations SET system_actual_value=system_actual_value+1 WHERE id=?", orig.ID).Error
	}); err == nil || !strings.Contains(err.Error(), "23514") {
		t.Fatalf("missing snapshot protection: %v", err)
	}
	path := "/kpi/evaluations/" + orig.ID
	request(t, r, "POST", path+"/calibrate", `{"calibrated_score":98,"calibration_reason":"核验","system_actual_value":0}`, 200)
	live := decode[evaluation](t, get(path+"/evidence"))
	if live.ActualValue != orig.SystemActualValue+888 || live.SystemActualValue != orig.SystemActualValue || len(live.EvidenceRecords) == 0 {
		t.Fatalf("%+v / %+v", orig, live)
	}
	if len(decode[[]evaluation](t, get("/kpi/evaluations?userId=user:wanghy"))) != 17 {
		t.Fatal("scope")
	}
	self := router(&shared.Deps{DB: db, Features: flags}, &shared.AuthUser{ID: "user:fangm"})
	request(t, self, "GET", path+"/evidence", "", 404)
	if err := db.Exec(`INSERT INTO syn_daily_reports(id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,plan_content,status)
 VALUES ('visit','2026-05-01','2026-05','user:wanghy','王海洋','dept:sales-1','销售','客户拜访','现场上门','上门核查','已闭环'),
 ('visit-2','2026-05-01','2026-05','user:wanghy','王海洋','dept:sales-1','销售','客户拜访','现场上门','同日复核','已闭环'),
 ('visit-3','2026-05-02','2026-05','user:wanghy','王海洋','dept:sales-1','销售','客户拜访','现场上门','未结束','跟进中')`).Error; err != nil {
		t.Fatal(err)
	}
	for _, row := range rows {
		if row.MetricCode == "KPI_ONSITE_VISITS" && row.UserID == "user:wanghy" {
			e := decode[evaluation](t, get("/kpi/evaluations/"+row.ID+"/evidence"))
			if e.ActualValue != row.SystemActualValue+1 {
				t.Fatal("missing live visit", e)
			}
		}
	}
	flags["commerce.salesContract"] = true
	if e := decode[evaluation](t, get(path+"/evidence")); e.ActualValue != 0 || e.SystemActualValue != 0 || len(e.EvidenceRecords) > 0 {
		t.Fatal(e)
	}
	get("/analytics/command-screen")
	flags["commerce.salesContract"] = false
	if err := db.Exec(`INSERT INTO crm_customers(id,code,name,normalized_name,owner_id,annual_target)
 SELECT 'bench'||n,'bench'||n,'客户'||n,'bench'||n,'user:wanghy',500 FROM generate_series(1,1100) n;
 INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,expected_sign_date,risk_type,win_status)
 SELECT 'p'||n,'p'||n,'项目','bench'||n,'客户','user:wanghy','王海洋','dept:sales-1','销售',100,current_date,'正常','必签' FROM generate_series(1,1100) n;
 INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,contract_mode,total_amount,sealed,sealed_at,brand)
 SELECT 'bench'||n,'bench'||n,'签章','p'||n,'bench'||n,'客户','user:wanghy','王海洋','dept:sales-1','自产',100,true,now(),'品牌'||(n%20) FROM generate_series(1,1100) n;`).Error; err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/targets/ka-clients", "/analytics/bi-matrix"} {
		get(path)
		samples := make([]time.Duration, 100)
		for i := range samples {
			start := time.Now()
			get(path)
			samples[i] = time.Since(start)
		}
		sort.Slice(samples, func(i, j int) bool { return samples[i] < samples[j] })
		t.Logf("%s 1100 customers/projects/contracts, 100 sequential uncached requests, P99 %s", path, samples[98])
	}
	if err := db.Exec("DROP TABLE com_sales_contracts CASCADE").Error; err != nil {
		t.Fatal(err)
	}
	get("/analytics/command-screen")
}

// 真实 Redis 使用独立随机前缀，快照三秒后自动过期。
func TestRedisScope(t *testing.T) {
	if os.Getenv("ANALYTICS_TEST_REDIS") != "1" {
		t.Skip("set ANALYTICS_TEST_REDIS=1 for Redis")
	}
	db := postgresDB(t)
	cfg := config.Load()
	if cfg.RedisAddr != "127.0.0.1:12070" || cfg.RedisDB != 6 || cfg.RedisKeyPrefix != "zhonganoa:" {
		t.Fatal("unexpected Redis configuration")
	}
	cfg.RedisKeyPrefix += "bi_cache:test:" + uuid.NewString() + ":"
	cache := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPassword, DB: cfg.RedisDB})
	defer cache.Close()
	u := &shared.AuthUser{ID: "user:wanghy", IsAdmin: true}
	deps := &shared.Deps{DB: db, Cfg: cfg, Redis: cache}
	r := router(deps, u)
	ctx := context.Background()
	if err := cache.Ping(ctx).Err(); err != nil {
		t.Fatal(err)
	}
	path := "/analytics/bi-matrix?year=2026&brand=华为"
	get := func() float64 {
		return decode[struct{ Total node }](t, request(t, r, "GET", path, "", 200)).Total.Total.TargetWan
	}
	if get() != 200 {
		t.Fatal("unexpected company target")
	}
	if err := db.Exec("UPDATE tgt_sales_product_lines SET target_wan=80 WHERE brand='华为'").Error; err != nil {
		t.Fatal(err)
	}
	if get() != 200 {
		t.Fatal("expected a BI cache hit")
	}
	u.IsAdmin = false
	if get() != 80 {
		t.Fatal("company cache leaked into personal view")
	}
	u.IsAdmin = true
	request(t, r, "PUT", "/targets/sales-sandbox", `{"year":2026,"ownerId":"user:wanghy","productTargetWan":100,"brandTargets":[{"brand":"华为","targetWan":70}]}`, 200)
	defer cache.Del(ctx, deps.RedisKey("bi_cache:revision"))
	if get() != 150 {
		t.Fatal("cache not invalidated after update")
	}
}

func TestAdminKPIAndReportContracts(t *testing.T) {
	db := postgresDB(t)
	deps := &shared.Deps{DB: db, Features: switches{}}
	r := router(deps, &shared.AuthUser{ID: "user:admin", Name: "主管", IsAdmin: true})
	self := router(deps, &shared.AuthUser{ID: "user:wanghy"})
	get := func(path string) []byte { t.Helper(); return request(t, r, "GET", path, "", 200) }
	path := "/targets/ka-clients/crm:002082"
	request(t, r, "PUT", path, `{"customerId":"other","annualTargetWan":3}`, 400)
	request(t, r, "PUT", path, `{"annualTargetWan":32,"quarterTargetWan":7}`, 200)
	request(t, r, "PUT", path, `{"annualTargetWan":35}`, 200)
	clients := decode[[]kaClient](t, get("/targets/ka-clients"))
	request(t, self, "GET", "/targets/ka-clients", "", 200)
	request(t, self, "GET", "/kpi/evaluations/live/evidence?metricCode=KPI_GROSS_PROFIT", "", 403)
	if len(clients) == 0 || clients[0].AnnualTarget != 350000 || clients[0].QuarterTargetWan == nil || *clients[0].QuarterTargetWan != 7 {
		t.Fatal("KA quarterly target missing")
	}
	if len(decode[[]kaClient](t, get("/targets/ka-clients?keyword=不存在的档案"))) != 0 {
		t.Fatal("KA keyword ignored")
	}
	request(t, self, "PUT", path, `{"annualTargetWan":32}`, 403)
	request(t, r, "PUT", "/targets/quarter-ratios", `{"q1":20,"q2":20,"q3":20,"q4":20}`, 400)

	// 自定义指标与模板完整往返，包括 false、零基线和来源。
	metricBody := `{"code":"CUSTOM_REPORTS","name":"日报数","unit":"次","category":"过程行为类","defaultCapped":false,"defaultTarget":10,"defaultBaseline":0,"defaultWeight":15,"behaviorSourceTable":"dailyReports","desc":"日报单数"}`
	request(t, self, "POST", "/kpi/metrics", metricBody, 403)
	request(t, r, "POST", "/kpi/indicators", metricBody, 200)
	mp := "/kpi/metrics/CUSTOM_REPORTS"
	request(t, r, "PUT", mp, strings.Replace(metricBody, "日报数", "日报计数", 1), 200)
	metricRow := decode[metric](t, get(mp))
	if metricRow.Name != "日报计数" || metricRow.DefaultCapped == nil || *metricRow.DefaultCapped || metricRow.DefaultBaseline == nil || *metricRow.DefaultBaseline != 0 || metricRow.Description != "日报单数" {
		t.Fatal(metricRow)
	}
	request(t, r, "DELETE", "/kpi/metrics/KPI_CONTRACT_SIGNED", "", 404)
	request(t, r, "POST", "/kpi/metrics", `{"code":"KPI_SALES_SIGN","name":"覆盖别名"}`, 400)
	tplBody := `{"name":"日报考核","cycle":"季度","targetRole":"客户经理","items":[{"metricCode":"CUSTOM_REPORTS","weight":100,"target":10,"baseline":3,"capped":false}]}`
	tpl := decode[template](t, request(t, r, "POST", "/kpi/templates", tplBody, 200))
	tp := "/kpi/templates/" + tpl.ID
	request(t, r, "PUT", tp, strings.Replace(tplBody, "日报考核", "报告考核", 1), 200)
	saved := decode[template](t, get(tp))
	if saved.Name != "报告考核" || len(saved.Items) != 1 || saved.Items[0].Baseline == nil || *saved.Items[0].Baseline != 3 {
		t.Fatal(saved)
	}
	request(t, self, "DELETE", tp, "", 403)
	request(t, r, "DELETE", tp, "", 200)
	request(t, r, "DELETE", mp, "", 200)
	request(t, r, "GET", mp, "", 404)
	if list := decode[[]template](t, get("/kpi/templates")); len(list) != 3 {
		t.Fatalf("expected standard templates, got %d", len(list))
	}

	// 按前端员工姓名和季度派发。缺员时整批失败，不保留部分评估。
	dp := "/kpi/templates/ktpl-sales/dispatch"
	request(t, r, "POST", dp, `{"empNames":["王海洋","不存在的员工"],"period":"2026 Q4"}`, 400)
	request(t, r, "POST", dp, `{"empNames":["王海洋"],"period":"2026 Q5"}`, 400)
	request(t, self, "POST", dp, `{"empNames":["王海洋"],"period":"2026 Q4"}`, 403)
	assigned := decode[[]struct{ ID, EmpName, Period string }](t, request(t, r, "POST", dp, `{"empNames":["王海洋","方明"],"period":"2026 Q4"}`, 200))
	if len(assigned) != 2 || assigned[0].EmpName != "王海洋" || assigned[0].Period != "2026 Q4" || assigned[0].ID == "" {
		t.Fatal(assigned)
	}
	evalPath := "/kpi/evaluations?templateId=ktpl-sales&period=2026%20Q4"
	evals := decode[[]evaluation](t, request(t, self, "GET", evalPath, "", 200))
	if len(evals) != 6 || evals[0].PeriodStart != "2026-10-01" || evals[0].UserID != "user:wanghy" {
		t.Fatal("evaluation period or user scope mismatch")
	}
	if len(decode[[]evaluation](t, get(strings.Replace(evalPath, "Q4", "Q3", 1)))) != 0 {
		t.Fatal("unrelated period included")
	}
	request(t, self, "GET", "/kpi/evaluations/"+assigned[1].ID+"/evidence?metricCode=KPI_SALES_SIGN", "", 404)
	request(t, r, "POST", "/kpi/evaluations/kd-2/calibrate", `{"empName":"王海洋","templateId":"ktpl-sales","period":"2026 Q4","calibratedScore":78,"note":"主管核对"}`, 200)
	for _, e := range decode[[]evaluation](t, get(evalPath)) {
		if (e.UserID == "user:wanghy") != (e.CalibratedScore != nil) {
			t.Fatal("calibration escaped selected user")
		}
	}
	request(t, r, "DELETE", "/kpi/templates/ktpl-sales", "", 409)
	if len(decode[template](t, get("/kpi/templates/ktpl-sales")).Items) != 6 {
		t.Fatal("archived template damaged")
	}

	if err := db.Exec(`INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,contract_mode,total_amount,sealed,sealed_at,brand)
 VALUES('renew-test','XSHT-XF-test','续约','p','crm:002082','客户','user:wanghy','业务员','dept:sales-1','自产',12345,true,'2026-11-11','测试原厂')`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`INSERT INTO fin_receipt_verifications (id,contract_id,amount,operator_id,created_at) VALUES('test-verify','renew-test',1234,'user:admin','2026-11-20')`).Error; err != nil {
		t.Fatal(err)
	}
	evidencePath := "/kpi/evaluations/live/evidence?metricCode=KPI_CASH_COLLECT&userId=user:wanghy&period=2026-11"
	receipts := decode[evaluation](t, get(evidencePath))
	found := false
	for _, record := range receipts.EvidenceRecords {
		if record.ID == "test-verify" && record.Value == 0.1234 {
			found = true
		}
	}
	if !found {
		t.Fatal("receipt unit conversion missing")
	}
	request(t, self, "GET", strings.Replace(evidencePath, "wanghy", "fangm", 1), "", 404)
	breakdown := decode[struct {
		BrandStats map[string]struct {
			NewWan, RenewWan float64
			ClientCount      int
		}
	}](t, get("/analytics/bi-matrix?year=2026&mode=productOp&contractType=续费"))
	if b := breakdown.BrandStats["测试原厂"]; b.ClientCount != 1 || b.NewWan != 0 || b.RenewWan != 1.2345 {
		t.Fatalf("bad contract breakdown: %+v", b)
	}
	for _, mode := range []string{"salesTarget", "originalTarget", "customerOp", "productOp", "strategicTarget"} {
		for _, kind := range []string{"新购", "续费"} {
			matrix := decode[struct{ Total node }](t, get("/analytics/bi-matrix?year=2026&brand=测试原厂&mode="+mode+"&contractType="+kind))
			want := 0.0
			if kind == "续费" && mode != "strategicTarget" {
				want = 1.2345
			}
			if matrix.Total.Total.SignedWan != want {
				t.Fatal(mode, kind, matrix.Total.Total.SignedWan)
			}
		}
	}
	progress := decode[struct{ Rows []progressRecord }](t, get("/analytics/realtime-progress?department=商务中心&category=合同回款&keyword=XSHT-XF-test"))
	if len(progress.Rows) != 1 || progress.Rows[0].SourceID != "renew-test" || progress.Rows[0].ID == "" {
		t.Fatal("incorrect realtime filters", len(progress.Rows))
	}
	get("/analytics/command-screen?year=2026")
}

func TestScopedTargetDeletionAndBrandFilters(t *testing.T) {
	db := postgresDB(t)
	deps := &shared.Deps{DB: db, Features: switches{}}
	r := router(deps, &shared.AuthUser{ID: "admin", IsAdmin: true})
	self := router(deps, &shared.AuthUser{ID: "user:wanghy"})
	get := func(path string) []byte { return request(t, r, "GET", path, "", 200) }
	const payload = `{"year":2094,"ownerId":"user:wanghy","productTargetWan":100,"brandTargets":[{"brand":"华为","targetWan":10},{"brand":"深信服","targetWan":30},{"brand":"华三","targetWan":60}]}`
	sale := decode[salesTarget](t, request(t, r, "POST", "/targets/sales", payload, 200))
	if sale.ID == "" {
		t.Fatal("missing ID")
	}
	request(t, r, "POST", "/targets/sales", payload, 400)
	for _, suffix := range []string{"brand=深信服&brand=华为", "brands=华为,深信服,华为"} {
		m := decode[struct {
			Total  node
			Brands []string
		}](t, get("/analytics/bi-matrix?year=2094&"+suffix))
		if len(m.Brands) != 2 || m.Total.Total.TargetWan != 40 {
			t.Fatalf("multi brand total: %v %v", m.Brands, m.Total.Total)
		}
	}
	path := "/targets/sales/" + sale.ID
	request(t, self, "DELETE", path, "", 403)
	request(t, r, "DELETE", path, "", 200)
	request(t, r, "DELETE", path, "", 404)
	var n int64
	if err := db.Table("tgt_sales_product_lines").Where("target_id=?", sale.ID).Count(&n).Error; err != nil || n != 0 {
		t.Fatal("allocations remain", err, n)
	}
	const ka = "/targets/ka-clients/crm:002082"
	request(t, r, "PUT", ka, `{"annualTargetWan":45,"quarterTargetWan":10}`, 200)
	request(t, r, "PUT", ka, `{"year":1998,"annualTargetWan":72}`, 200)
	request(t, r, "DELETE", ka, "", 400)
	request(t, self, "DELETE", ka+"?year=1998", "", 403)
	request(t, r, "DELETE", ka+"?year=1998", "", 200)
	check := func(expected int64) {
		t.Helper()
		var target int64
		if err := db.Table("crm_customers").Select("annual_target::bigint").Where("id=?", "crm:002082").Row().Scan(&target); err != nil || target != expected {
			t.Fatal(err, target)
		}
	}
	check(450000)
	url := fmt.Sprintf("%s?year=%d", ka, defaultYear(0))
	request(t, r, "DELETE", url, "", 200)
	check(0)
	request(t, r, "DELETE", url, "", 404)
}

func TestPresalesRecognitionUsesAnalysis(t *testing.T) {
	db := postgresDB(t)
	r := router(&shared.Deps{DB: db, Features: switches{}}, &shared.AuthUser{ID: "admin", IsAdmin: true})
	if err := db.Exec(`INSERT INTO sal_projects(id,project_no,name,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,vendor_brands_json,stage,pre_sales_owner_id,created_at)
        VALUES('tech-check','tech-check','方案','客户','user:wanghy','销售','dept:sales-1','销售',100,'常规','[]','2-1','user:lijh','2093-04-12');
        INSERT INTO sal_project_analyses(project_id,elements_json) VALUES('tech-check','{"an-tech":{"achieved":true}}')`).Error; err != nil {
		t.Fatal(err)
	}
	path := "/kpi/evaluations/live/evidence?userId=user:lijh&metricCode=KPI_PRESALES_TECH_OK&period=2093%20Q2"
	score := func() float64 { return decode[evaluation](t, request(t, r, "GET", path, "", 200)).ActualValue }
	if score() != 100 {
		t.Fatal("technical acceptance missing")
	}
	if err := db.Exec(`UPDATE sal_project_analyses SET elements_json='{}' WHERE project_id='tech-check'`).Error; err != nil {
		t.Fatal(err)
	}
	if score() != 0 {
		t.Fatal("revoked technical acceptance still counted")
	}
}
