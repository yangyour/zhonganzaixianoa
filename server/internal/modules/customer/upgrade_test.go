package customer

import (
	"bytes"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func TestLicenseAndSeaPolicies(t *testing.T) {
	info := parseLicenseText("统一社会信用代码：91440300ma5f12345x 企业名称：星河科技（深圳）有限公司\n法定代表人 张三 注册资本：600万元\n住所：深圳市南山区一号路8号 所属行业：软件开发 人员规模：50-99人")
	if info.Name != "星河科技（深圳）有限公司" || info.CreditCode != "91440300MA5F12345X" || info.LegalRep != "张三" || info.Address != "深圳市南山区一号路8号" || info.Industry != "软件开发" || info.Scale != "50-99人" {
		t.Fatal(info)
	}
	if p := parseLicenseText("清泉医疗有限公司\n参保人数 30人"); p.Name != "清泉医疗有限公司" || p.Industry != "医疗健康" || p.CreditCode != "" {
		t.Fatal(p)
	}
	p := seaPolicy{Tier: "潜力客户", MaxUnfollowedDays: 30, WarnBeforeDays: 7}
	if !validatePolicies([]seaPolicy{p}) || validatePolicies([]seaPolicy{p, p}) {
		t.Fatal("duplicate tiers")
	}
	p.WarnBeforeDays = 30
	if validatePolicies([]seaPolicy{p}) {
		t.Fatal("invalid warning window")
	}
}

func TestAnnualPDF(t *testing.T) {
	a := serviceYear{Name: "深圳市星河数字科技有限公司", Start: "2025-12-28", End: "2026-12-27", Assets: true, Service: true, MSP: true, Covered: 68, Active: 61, Brands: 7, Tickets: 45, Responded: 44, Closed: 42, Minutes: 12.7, Timed: 45, OnTime: 43, Alerts: 176, Resolved: 172, Visits: 12, Completed: 11}
	for i, title := range []string{"年末防火墙策略复核与机房巡检", "核心网络设备季度巡检", "数据库备份与恢复演练", "终端安全策略检查", "办公网与生产网边界设备核对"} {
		a.Inspections = append(a.Inspections, inspectionRow{fmt.Sprintf("2026-%02d-18", 12-i), title, "已完成"})
	}
	pdf := annualPDF(a)
	if !bytes.HasPrefix(pdf, []byte("%PDF-1.4")) || !bytes.HasSuffix(pdf, []byte("%%EOF\n")) || !bytes.Contains(pdf, []byte(fmt.Sprintf("startxref\n%d\n", bytes.Index(pdf, []byte("xref\n"))))) {
		t.Fatal("invalid pdf")
	}
	if strings.Contains(pdfLabel("安全\n运维", 3), "\n") {
		t.Fatal("line break in label")
	}
}

func TestCustomerUpgradePostgres(t *testing.T) {
	if os.Getenv("P3_TEST_POSTGRES") != "1" {
		t.Skip("set P3_TEST_POSTGRES=1 on the OA host")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	tx := db.Begin()
	defer tx.Rollback()
	run := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := fmt.Sprintf("p3crm_%d", time.Now().UnixNano())
	run("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema)
	for _, file := range []string{"001_auth_sessions", "002_edition_rbac", "003_org_dict_audit", "005_synergy_portal_reports", "006_crm_customers_360", "007_assets_channels_master", "012_consign_tickets_wecom_msp", "041_customer_follows", "055_delivery_sla_crm_rules", "059_synergy_customer_upgrades", "059_synergy_customer_upgrades"} {
		sql, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(sql))
	}
	run(`INSERT INTO crm_customers(id,code,name,normalized_name,is_public_sea) VALUES ('pool','pool','公海企业','公海企业',true);
 INSERT INTO srv_tickets_400(id,ticket_no,customer_id,customer_name,source,title,created_at,first_responded_at,response_deadline_at)
 VALUES ('sample','sample','pool','公海企业','400热线','工单',now()-interval '1 day',now()-interval '23 hours',now()-interval '22 hours');
 INSERT INTO srv_inspections(id,customer_id,customer_name,title,scheduled_date,status) VALUES ('sample','pool','公海企业','巡检',current_date-1,'已完成');`)
	actor := &shared.AuthUser{ID: "user:wanghy"}
	r := gin.New()
	RegisterRoutes(r.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) }), &shared.Deps{DB: tx})
	call := func(method, path, body string, want int) string {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s %d: %s", path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	policy := "/admin/crm/public-sea-policies"
	call("GET", policy, "", 403)
	actor.IsAdmin = true
	call("PUT", policy, `{"items":[{"tier":"常规客户","enabled":true,"maxUnfollowedDays":42,"warnBeforeDays":4,"cooldownDays":20}]}`, 200)
	if !strings.Contains(call("GET", policy, "", 200), `"maxUnfollowedDays":42`) {
		t.Fatal("policy not saved")
	}
	actor.IsAdmin = false
	pdf := "/customers/pool/annual-service-report-pdf"
	call("GET", pdf, "", 403)
	if data := call("GET", "/customers/public-sea", "", 200); !strings.Contains(data, "公海企业") || strings.Contains(data, "creditCode") {
		t.Fatal(data)
	}
	claim := "/customers/public-sea/pool/claim"
	call("POST", claim, `{"applicantName":"冒名"}`, 200)
	if s := call("GET", pdf, "", 200); !strings.HasPrefix(s, "%PDF") || !strings.Contains(s, "00360030002E0030") {
		t.Fatal("missing response minutes")
	}
	actor.ID = "user:fangm"
	call("POST", claim, "", 409)
	call("GET", pdf, "", 403)
	var n int64
	if err := tx.Table("crm_customer_transfer_logs").Where("customer_id='pool' AND to_owner_id='user:wanghy'").Count(&n).Error; err != nil || n != 1 {
		t.Fatal(err, n)
	}
}
