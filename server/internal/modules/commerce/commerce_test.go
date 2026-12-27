package commerce

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/synergy"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

func TestFulfillment(t *testing.T) {
	f := features{purchase: true, delivery: true, finance: true}
	s := contract{Status: "待审批", TotalAmount: 100}
	check := func(node string, pct int) {
		t.Helper()
		s.advance(f)
		if s.FulfillmentNode != node || s.ProgressPct != pct {
			t.Fatalf("want %s %d, got %s %d", node, pct, s.FulfillmentNode, s.ProgressPct)
		}
	}
	check("待审批", 10)
	s.Status = "已审批"
	check("待采购", 30)
	s.LinkedPurchaseCode, s.PendingInbound, s.PendingOutbound = "PO", 1, 1
	check("待入库", 50)
	s.PendingInbound = 0
	check("待出库", 70)
	s.PendingOutbound = 0
	check("待交付", 90)
	f.delivery = false
	check("待核销", 95)
	f.delivery = true
	now := time.Now()
	s.DeliveredAt = &now
	s.ReceivedAmount = 99
	check("待核销", 95)
	s.ReceivedAmount = 100
	check("已完成", 100)
	f = features{}
	s = contract{Status: "已审批", TotalAmount: 100}
	check("已完成", 100)
}

func TestLimits(t *testing.T) {
	for _, kind := range []string{"收款核销", "开票", "付款核销"} {
		t.Run(kind, func(t *testing.T) {
			if err := checkAmount(30, 10, 20, kind); err != nil {
				t.Fatal(err)
			}
			for _, v := range []money{0, -1, 21} {
				if err := checkAmount(30, 10, v, kind); err == nil {
					t.Fatalf("accepted %v", v)
				}
			}
		})
	}
	var amount money
	for _, bad := range []string{"0.001", "-1", "1e6", "10000000000000000", "null"} {
		if json.Unmarshal([]byte(bad), &amount) == nil {
			t.Fatalf("accepted %s", bad)
		}
	}
	if err := json.Unmarshal([]byte("9999999999999999.99"), &amount); err != nil || amount.String() != "9999999999999999.99" {
		t.Fatal(amount, err)
	}
}

func TestDueWarning(t *testing.T) {
	now := time.Date(2026, 12, 31, 16, 0, 1, 0, time.UTC)
	for _, tc := range []struct {
		date, want string
		days       int
	}{
		{"2026-12-31", "超期", -1}, {"2027-01-01", "7天临期", 0}, {"2027-01-08", "7天临期", 7}, {"2027-01-09", "", 8},
	} {
		s := contract{PaymentTermDays: 30, DueDate: tc.date, TotalAmount: 1}
		s.warn(now, 7)
		if s.Warning != tc.want || s.DaysToExpiry == nil || *s.DaysToExpiry != tc.days {
			t.Errorf("%s: %+v", tc.date, s)
		}
		s.ReceivedAmount = 1
		s.warn(now, 7)
		if s.Warning != "" || s.DaysToExpiry != nil {
			t.Fatal("已结清合同不应预警")
		}
		s.PaymentTermDays, s.ReceivedAmount = 0, 0
		s.warn(now, 7)
		if s.Warning != "" {
			t.Fatal("无账期合同不应预警")
		}
	}
}

type testAudit struct{ actions []string }

func (a *testAudit) Record(_ context.Context, _ *shared.AuthUser, _, action, _ string, _ map[string]any, _ string) {
	a.actions = append(a.actions, action)
}

type testFeatures map[string]bool

func (f testFeatures) IsEnabled(_ context.Context, k string) bool { return f[k] }
func (f testFeatures) RequireFeature(k string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !f[k] {
			c.AbortWithStatus(403)
		}
	}
}

type testPerm struct{ shared.PermissionEnforcer }

func (testPerm) ApplyDataScope(db *gorm.DB, u *shared.AuthUser, cols shared.ScopeColumns) *gorm.DB {
	if u.IsAdmin {
		return db
	}
	return db.Where(cols.OwnerCol+"=?", u.ID)
}
func (testPerm) HasAction(_ context.Context, u *shared.AuthUser, _, _ string) bool { return u.IsAdmin }
func (testPerm) RequireAction(_, _ string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !shared.CurrentUser(c).IsAdmin {
			c.AbortWithStatus(403)
		}
	}
}

// Exercise the MinIO client without writing to a shared bucket.
type pdfTransport struct{ data []byte }

func (p *pdfTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	var body []byte
	if r.Method == "PUT" {
		var err error
		var src io.Reader = r.Body
		if strings.Contains(r.Header.Get("X-Amz-Content-Sha256"), "STREAMING") {
			src = httputil.NewChunkedReader(src)
		}
		p.data, err = io.ReadAll(src)
		if err != nil {
			return nil, err
		}
	}
	if r.Method == "GET" {
		body = p.data
	}
	header := http.Header{}
	header.Set("Last-Modified", time.Now().UTC().Format(http.TimeFormat))
	header.Set("Content-Type", "application/pdf")
	header.Set("Content-Length", fmt.Sprint(len(p.data)))
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body)), Header: header, ContentLength: int64(len(body)), Request: r}, nil
}

// 显式启用时只在独立 schema 内测试。多连接请求检验真实 PostgreSQL 行锁。
func TestCommercePostgres(t *testing.T) {
	if os.Getenv("COMMERCE_TEST_PG") != "1" {
		t.Skip("设置 COMMERCE_TEST_PG=1 启用 PostgreSQL 集成验证")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("数据库配置不符")
	}
	schema := "be10_" + strings.ReplaceAll(uuid.NewString(), "-", "")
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
	exec := func(q string) {
		t.Helper()
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("CREATE SCHEMA " + schema)
	defer exec("DROP SCHEMA " + schema + " CASCADE")
	migration, err := os.ReadFile("../../../migrations/010_commerce_contracts_finance.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(migration))
	exec(string(migration))
	change, err := os.ReadFile("../../../migrations/025_commerce_fulfillment.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(change))
	exec(string(change))
	applyMigration := func(name string) {
		t.Helper()
		raw, e := os.ReadFile("../../../migrations/" + name)
		if e != nil {
			t.Fatal(e)
		}
		exec(string(raw))
		exec(string(raw))
	}
	applyMigration("036_commerce_finance_replay.sql")
	applyMigration("050_purchase_payment_due_date.sql")
	exec(`CREATE TABLE sys_margin_redlines(product_line text,vendor_brand text,redline_rate numeric(8,4));
 CREATE TABLE sys_upstream_vendors(vendor_code text PRIMARY KEY);`)
	applyMigration("054_business_rules_center.sql")
	exec(`UPDATE sys_numbering_rules SET prefix='PO',date_format='NONE',separator='_',seq_digits=5 WHERE biz_type='purchase_contract';
 UPDATE sys_business_rule_sets SET payload='{"overdueWarningDays":9,"purchaseOverdueWarningDays":12,
 "defaultInvoiceType":"测试专票","invoiceTypeOptions":[{"label":"测试专票","taxRate":9}]}' WHERE rule_key='commerce'`)
	wf, err := os.ReadFile("../../../migrations/004_workflow_engine.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(wf))
	exec(`CREATE TABLE sal_projects(id text PRIMARY KEY,owner_id text);
 CREATE TABLE sal_price_approvals(id text PRIMARY KEY,project_id text,approval_no text,status text,sales_total numeric(18,2),below_redline boolean,is_special boolean,workflow_id text,created_at timestamptz);

 INSERT INTO sal_projects VALUES ('pr10-2','user:other'),('pr10-3','user:other');
 INSERT INTO sal_price_approvals VALUES ('p','pr10-2','PENDING','approved',96000,true,false,'wf1',now()),('q','pr10-3','OUT-OF-SCOPE','approved',135800,false,false,NULL,now());
 INSERT INTO wf_instances(id,instance_no,template_code,template_name,title,initiator_id,initiator_name,dept_name,status,current_node_index,nodes_json,amount,related_biz_type,related_biz_id,sla_deadline)
 SELECT 'wf1','wf1',code,name,'审批','user:wanghy','销售','销售部','RUNNING',2,nodes_json,96000,'priceApproval','p',now() FROM wf_templates WHERE code='wf_price_approval';`)
	f := testFeatures{"commerce.salesContract": true, "commerce.purchase": true, "commerce.finance": true, "sales.priceApproval": true, "consign.pmpDelivery": true}
	audit := &testAudit{}
	deps := &shared.Deps{DB: db, Perm: testPerm{}, Features: f, Audit: audit}
	if os.Getenv("COMMERCE_TEST_MINIO") == "1" {
		if cfg.MinioBucket != "zhonganoa-files" {
			t.Fatal("测试桶配置错误")
		}
		deps.MinIO, err = infra.ConnectMinIO(cfg)
		if err != nil {
			t.Fatal("MinIO 不可用")
		}
	}
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(func(c *gin.Context) {
		if actor := c.GetHeader("Actor"); actor != "" {
			c.Set(shared.ContextUserKey, &shared.AuthUser{ID: actor, Name: actor})
			return
		}
		c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:wanghy", Name: "王海洋", IsAdmin: c.GetHeader("Restricted") == ""})
	})
	RegisterRoutes(router.Group(""), deps)
	workflow.NewModule(deps).RegisterRoutes(router.Group(""))
	f["synergy.roleDashboards"] = true
	synergy.NewModule(deps).RegisterRoutes(router.Group(""))
	decide := func(instance, action string) {
		t.Helper()
		var task workflow.Task
		if err := db.Where("instance_id=? AND task_type='APPROVE' AND state='PENDING'", instance).Order("node_index,id").Take(&task).Error; err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", "/workflows/tasks/"+task.ID+"/action", strings.NewReader(fmt.Sprintf(`{"action":%q}`, action)))
		req.Header.Set("Actor", task.AssigneeID)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("approval %s %d: %s", action, w.Code, w.Body)
		}
	}
	call := func(path, body string, restricted bool) *httptest.ResponseRecorder {
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		if restricted {
			r.Header.Set("Restricted", "1")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		return w
	}
	want := func(path, body string, status int) string {
		t.Helper()
		w := call(path, body, false)
		if w.Code != status {
			t.Fatalf("%s: got %d, want %d: %s", path, w.Code, status, w.Body)
		}
		return w.Body.String()
	}
	const sales = "/commerce/sales-contracts"
	if got := want(sales, "", 200); !strings.Contains(got, `"total":7`) || !strings.Contains(got, "9天临期") || !strings.Contains(got, "超期") {
		t.Fatal(got)
	}
	var summary struct {
		Data struct {
			Items   []struct{ PurchaseAmount *money }
			Metrics struct{ TotalPurchase money }
		}
	}
	if err := json.Unmarshal([]byte(want(sales, "", 200)), &summary); err != nil {
		t.Fatal(err)
	}
	var linked int
	var cost money
	for _, row := range summary.Data.Items {
		if row.PurchaseAmount != nil {
			linked++
			cost += *row.PurchaseAmount
		}
	}
	if linked != 5 || cost != 66427200 || summary.Data.Metrics.TotalPurchase != cost {
		t.Fatalf("incorrect purchase costs: %d orders, %s", linked, cost)
	}
	t.Logf("关联采购 %d/%d，合计 %s 元", linked, len(summary.Data.Items), cost)
	if got := want(sales+"?keyword=ZA-CG-2026-103", "", 200); !strings.Contains(got, "sc10-3") || !strings.Contains(got, `"total":1`) {
		t.Fatal("purchase lookup did not return parent contract")
	}
	if w := call(sales+"?contractMode=自产", "", true); w.Code != 200 || !strings.Contains(w.Body.String(), `"total":3`) || strings.Contains(w.Body.String(), "purchaseAmount") {
		t.Fatal(w.Body)
	}
	if w := call("/finance/invoices", `{"contractId":"sc10-2","amount":0.01}`, true); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if w := call(sales+"/sc10-2/fulfillment", "", true); w.Code != 404 {
		t.Fatal(w.Code)
	}
	if w := call("/commerce/purchase-orders", "", true); w.Code != 200 || !strings.Contains(w.Body.String(), "***") || strings.Contains(w.Body.String(), "97776") {
		t.Fatal(w.Body)
	}
	want(sales+"/sc10-1/seal", "{}", 400)
	if w := call(sales+"/sc10-3/fulfillment", "", true); w.Code != 200 || strings.Contains(w.Body.String(), "OUT-OF-SCOPE") {
		t.Fatal("project approval exposed")
	}
	if w := call(sales+"/sc10-3/seal", "{}", true); w.Code != 403 {
		t.Fatal("seal permission")
	}
	if w := call("/commerce/purchase-orders", `{"contractId":"sc10-3","supplierName":"原厂","amount":1}`, true); w.Code != 403 {
		t.Fatal("purchase amount permission")
	}
	want(sales+"/sc10-2/seal", "{}", 400)
	if got := want(sales+"/sc10-2/fulfillment", "", 200); !strings.Contains(got, `"status":"pending"`) {
		t.Fatal("stale approval status")
	}
	exec("UPDATE wf_instances SET status='REJECTED' WHERE id='wf1'")
	want(sales+"/sc10-2/seal", "{}", 400)
	exec("UPDATE wf_instances SET status='APPROVED' WHERE id='wf1'")
	exec("UPDATE com_sales_contracts SET status='审批中' WHERE id='sc10-2'")
	want(sales+"/sc10-2/seal", "{}", 400)
	want("/finance/invoices", `{"contractId":"sc10-2","amount":1}`, 400)
	want("/commerce/purchase-orders", `{"contractId":"sc10-2","supplierName":"原厂","amount":1}`, 400)
	if !strings.Contains(want(sales+"/sc10-2/fulfillment", "", 200), `"contractStageNode":"待审批"`) {
		t.Fatal("advanced pending sale")
	}
	exec("UPDATE com_sales_contracts SET status='履约中' WHERE id='sc10-2'")
	exec(`INSERT INTO wf_instances(id,instance_no,template_code,template_name,title,initiator_id,initiator_name,dept_name,status,current_node_index,nodes_json,amount,related_biz_type,related_biz_id,sla_deadline)
 SELECT 'sale','sale',code,name,'销售','user:fangm','销售','销售部','RUNNING',2,nodes_json,96000,'salesContract','sc10-2',now() FROM wf_templates WHERE code='wf_sales_contract'`)
	want(sales+"/sc10-2/seal", "{}", 400)
	exec("UPDATE wf_instances SET status='APPROVED',amount=1 WHERE id='sale'")
	want(sales+"/sc10-2/seal", "{}", 400)
	want("/finance/receipt-verifications", `{"contractId":"sc10-2","amount":0.01}`, 400)
	want("/finance/invoices", `{"contractId":"sc10-2","amount":0.01}`, 400)
	exec("UPDATE wf_instances SET amount=96000 WHERE id='sale'")
	if got := want(sales+"/sc10-2/fulfillment", "", 200); strings.Contains(got, `"purchaseAmount"`) {
		t.Fatal("pending order counted as purchase cost")
	}
	want(sales+"/sc10-2/urge", `{"node":"下发采购"}`, 200)
	realStorage := deps.MinIO != nil
	if !realStorage {
		want(sales+"/sc10-2/seal", "{}", 500)
		deps.MinIO, err = minio.New("storage.invalid", &minio.Options{Region: "us-east-1", Transport: &pdfTransport{}})
		if err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO sys_contract_templates(id,code,name,template_type,company_name,seal_code)
 VALUES('other-service','service_plus','PLUS','service','服务主体','4403052026008913')`)
	want(sales+"/sc10-2/seal", `{"templateId":"other-service","templateCode":"service"}`, 400)
	want(sales+"/sc10-2/seal", `{"templateId":"other-service","templateUpdatedAt":"2000-01-01T00:00:00Z"}`, 400)
	sealed := want(sales+"/sc10-2/seal", `{"templateType":"service","templateId":"other-service","templateCode":"service_plus","includePerforationSeal":false}`, 200)
	if !strings.Contains(sealed, `"code":"service_plus"`) {
		t.Fatal("未选用指定模板")
	}
	if !strings.Contains(sealed, `"sealNo":"4403052026008913"`) || !strings.Contains(sealed, `"templateType":"service"`) || !strings.Contains(sealed, `"includePerforationSeal":false`) {
		t.Fatal(sealed)
	}
	if realStorage {
		var key string
		if err = db.Raw("SELECT sealed_pdf_key FROM com_sales_contracts WHERE id='sc10-2'").Row().Scan(&key); err != nil || !strings.HasPrefix(key, "commerce/seals/") {
			t.Fatal("签章路径错误")
		}
		ctx := context.Background()
		defer func() {
			if e := deps.MinIO.RemoveObject(ctx, cfg.MinioBucket, key, minio.RemoveObjectOptions{}); e != nil {
				t.Error(e)
			}
		}()
		obj, e := deps.MinIO.StatObject(ctx, cfg.MinioBucket, key, minio.StatObjectOptions{})
		if e != nil || obj.Size == 0 || obj.ContentType != "application/pdf" {
			t.Fatal("签章快照校验失败", e)
		}
		file, e := deps.MinIO.GetObject(ctx, cfg.MinioBucket, key, minio.GetObjectOptions{})
		if e != nil {
			t.Fatal(e)
		}
		raw, e := io.ReadAll(file)
		file.Close()
		if e != nil || !bytes.HasPrefix(raw, []byte("%PDF-")) || !bytes.Contains(raw, []byte("738B6D776D0B")) || !bytes.Contains(raw, []byte("0050004C00550053")) {
			t.Fatal("签章内容不符", e)
		}
		t.Logf("MinIO 签章快照 %d 字节", obj.Size)
	}
	exec("UPDATE sys_contract_templates SET name='changed',seal_code='changed' WHERE code='service_plus'")
	if !strings.Contains(want(sales+"/sc10-2/fulfillment", "", 200), `"name":"PLUS"`) {
		t.Fatal("签章模板快照发生变化")
	}
	if !strings.Contains(want(sales+"/sc10-2/seal", "{}", 200), "4403052026008913") {
		t.Fatal("历史签章随模板变化")
	}
	pdf := call(sales+"/sc10-2/pdf", "", false)
	if pdf.Code != 200 || pdf.Header().Get("Content-Type") != "application/pdf" || !bytes.HasPrefix(pdf.Body.Bytes(), []byte("%PDF-")) {
		t.Fatal(pdf.Code, pdf.Body.Len())
	}
	if call(sales+"/sc10-2/pdf", "", true).Code != 403 {
		t.Fatal("download permission")
	}
	if strings.Join(audit.actions, ",") != "urge,seal" {
		t.Fatalf("audit: %v", audit.actions)
	}
	want(sales+"/sc10-2/fulfillment", "", 200)
	due := time.Now().In(beijing).AddDate(0, 0, 7).Format(time.DateOnly)
	if rows := want("/commerce/purchase-orders", "", 200); strings.Count(rows, `"expiryDate":null`) != 5 {
		t.Fatal("historical purchases must not inherit a payment date")
	}
	poRequest := fmt.Sprintf(`{"contractId":"sc10-2","supplierName":"原厂","amount":555.55,"items":[{"productName":"设备","quantity":1,"unitPrice":555.55}],"expiryDate":%q,"idempotencyKey":"create-po"}`, due)
	want("/commerce/purchase-orders", strings.Replace(poRequest, due, "2026-02-29", 1), 400)
	want("/commerce/purchase-orders", strings.Replace(poRequest, due, "2026-11-30T00:00:00Z", 1), 400)
	want("/commerce/purchase-orders", poRequest, 403)
	exec("UPDATE com_sales_contracts SET owner_id='user:wanghy' WHERE id='sc10-2'")
	var poReply struct {
		Data struct{ ID, WorkflowID, ExpiryDate, Code, Warning string }
	}
	if err := json.Unmarshal([]byte(want("/commerce/purchase-orders", poRequest, 200)), &poReply); err != nil || poReply.Data.WorkflowID == "" {
		t.Fatal("missing purchase workflow", err)
	}
	if poReply.Data.ExpiryDate != due || poReply.Data.Code != "PO_00001" || poReply.Data.Warning != "12天临期" {
		t.Fatal("create date", poReply.Data)
	}
	want("/commerce/purchase-orders", strings.Replace(poRequest, due, "2098-02-21", 1), 409)
	for _, path := range []string{"/commerce/purchase-orders", sales + "/sc10-2/fulfillment", "/workflows/instances/" + poReply.Data.WorkflowID} {
		if !strings.Contains(want(path, "", 200), `"expiryDate":"`+due+`"`) {
			t.Fatal("missing payment date", path)
		}
	}
	if w := call("/workflows/instances/"+poReply.Data.WorkflowID, "", true); w.Code != 200 || !strings.Contains(w.Body.String(), `"amount":null`) || !strings.Contains(w.Body.String(), due) || !strings.Contains(w.Body.String(), "设备") || strings.Contains(w.Body.String(), "555.55") || strings.Contains(w.Body.String(), "unitPrice") {
		t.Fatal("unmasked price or missing payment date in restricted workflow form")
	}
	checkAP := func(wantCount int, wan float64) {
		t.Helper()
		var dashboard struct {
			Data struct {
				BizStats struct {
					ApDueSoonCnt int
					ApDueSoonWan *float64
				}
			}
		}
		if err := json.Unmarshal([]byte(want("/synergy/dashboards/business?period=month", "", 200)), &dashboard); err != nil {
			t.Fatal(err)
		}
		got := dashboard.Data.BizStats
		if got.ApDueSoonCnt != wantCount || got.ApDueSoonWan == nil || *got.ApDueSoonWan != wan {
			t.Fatalf("AP count=%d amount=%v want %d %.6f", got.ApDueSoonCnt, got.ApDueSoonWan, wantCount, wan)
		}
		t.Logf("应付 7 天内 %d 笔 %.2f 元", wantCount, wan*10000)
	}
	checkAP(0, 0)
	if !strings.Contains(want("/commerce/purchase-orders", poRequest, 200), poReply.Data.WorkflowID) {
		t.Fatal("purchase replay")
	}
	want("/commerce/purchase-orders", strings.ReplaceAll(poRequest, "555.55", "600"), 409)
	if got := want(sales+"/sc10-2/fulfillment", "", 200); strings.Contains(got, `"purchaseAmount"`) {
		t.Fatal("pending order counted as purchase cost")
	}
	want(sales+"/sc10-2/urge", `{"node":"下发采购"}`, 400)
	want("/commerce/inbound", `{"contractId":"sc10-2","snCodes":["ABC","DEF"]}`, 400)
	var poID string
	if err := db.Raw("SELECT id FROM com_purchase_orders WHERE contract_id='sc10-2' AND status='待审批'").Row().Scan(&poID); err != nil {
		t.Fatal(err)
	}
	want("/finance/payment-verifications", fmt.Sprintf(`{"purchaseOrderId":%q,"amount":1}`, poID), 400)
	decide(poReply.Data.WorkflowID, "approve")
	want("/commerce/inbound", `{"contractId":"sc10-2","snCodes":["ABC","DEF"]}`, 400)
	decide(poReply.Data.WorkflowID, "approve")
	checkAP(1, 0.055555)
	if masked := call("/synergy/dashboards/business", "", true); masked.Code != 200 || !strings.Contains(masked.Body.String(), `"apDueSoonWan":null`) || strings.Contains(masked.Body.String(), "0.055555") {
		t.Fatal("masked dashboard leaked purchase amount")
	}
	f["commerce.purchase"] = false
	checkAP(0, 0)
	f["commerce.purchase"] = true
	want("/finance/payment-verifications", fmt.Sprintf(`{"purchaseOrderId":%q,"amount":55.54}`, poID), 200)
	checkAP(1, 0.050001)
	want("/finance/payment-verifications", fmt.Sprintf(`{"purchaseOrderId":%q,"amount":500.01}`, poID), 200)
	checkAP(0, 0)
	want("/commerce/inbound", `{"contractId":"sc10-2","snCodes":["ABC","DEF"]}`, 200)
	want("/commerce/inbound", `{"contractId":"sc10-3","snCodes":[" ABC "]}`, 400)
	if got := want(sales+"/sc10-2/fulfillment", "", 200); !strings.Contains(got, `"purchaseAmount":555.55`) {
		t.Fatal("approved order cost missing")
	}
	want("/finance/payment-verifications", `{"contractId":"sc10-2","purchaseOrderId":"po10-3","amount":1}`, 400)
	assetsMigration, err := os.ReadFile("../../../migrations/007_assets_channels_master.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(assetsMigration))
	applyMigration("020_asset_details.sql")
	exec(`INSERT INTO crm_customer_assets(id,customer_id,customer_name,vendor_brand,product_model,sn_code,service_start,service_end,owner_id,dept_id)
 VALUES ('other','other','其他客户','华为','防火墙','DEF',current_date,current_date+1,'user:fangm','dept:sales-1')`)
	stock := `{"contractId":"sc10-2","snCodes":["ABC","DEF"],"warrantyYears":3}`
	want("/commerce/outbound", stock, 400)
	check := func(query, expected string) {
		t.Helper()
		var got string
		if err := db.Raw(query).Row().Scan(&got); err != nil || got != expected {
			t.Fatalf("%s: %q want %q (%v)", query, got, expected, err)
		}
	}
	check("SELECT count(*) FROM crm_customer_assets WHERE sn_code IN ('ABC','DEF')", "1")
	check("SELECT fulfillment_node FROM com_sales_contracts WHERE id='sc10-2'", "待出库")
	exec("DELETE FROM crm_customer_assets WHERE id='other'")
	f["consign.pmpDelivery"] = false
	codesOut := make(chan int, 2)
	for i := 0; i < 2; i++ {
		go func() { codesOut <- call("/commerce/outbound", stock, false).Code }()
	}
	a, b := <-codesOut, <-codesOut
	if !(a == 200 && b == 400 || b == 200 && a == 400) {
		t.Fatalf("concurrent outbound: %d, %d", a, b)
	}
	check("SELECT count(*) FROM crm_customer_assets WHERE contract_no='ZA-XS-2026-102' AND service_end=service_start+interval '36 months'", "2")
	check("SELECT count(*) FROM crm_customer_assets a JOIN com_sales_contracts c ON c.contract_no=a.contract_no WHERE c.id='sc10-2' AND a.contract_name=c.title AND a.product_name<>''", "2")
	check("SELECT fulfillment_node FROM com_sales_contracts WHERE id='sc10-2'", "待核销")
	want("/finance/cash-flows", `{"contractId":"sc10-2","flowNo":"B1","direction":"收款","accountName":"银行","counterparty":"客户","amount":0.10}`, 200)
	want("/finance/receipt-verifications", `{"contractId":"sc10-2","amount":0.11,"bankFlowNo":"B1"}`, 400)
	partial := `{"contractId":"sc10-2","amount":0.10,"bankFlowNo":"B1","idempotencyKey":"retry-1"}`
	replies := make(chan *httptest.ResponseRecorder, 4)
	for n := 0; n < 4; n++ {
		go func() { replies <- call("/finance/receipt-verifications", partial, false) }()
	}
	var doc string
	for n := 0; n < 4; n++ {
		w := <-replies
		var got struct{ Data struct{ DocNo string } }
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || got.Data.DocNo == "" || doc != "" && got.Data.DocNo != doc {
			t.Fatal("partial receipt replay", w.Code, w.Body)
		}
		doc = got.Data.DocNo
	}
	want("/finance/receipt-verifications", strings.Replace(partial, "0.10", "0.09", 1), 409)
	check("SELECT count(*) FROM fin_receipt_verifications WHERE contract_id='sc10-2'", "1")
	check("SELECT verified_amount FROM fin_cash_flows WHERE flow_no='B1'", "0.10")
	want("/finance/cash-flows", "", 200)
	want("/finance/receipt-verifications", `{"contractId":"sc10-2","amount":0.01,"bankFlowNo":"B1"}`, 400)
	want("/finance/invoices", `{"contractId":"sc10-2","amount":96000.01}`, 400)
	want("/finance/invoices", `{"contractId":"sc10-2","amount":0.001}`, 400)
	for _, tc := range []struct{ kind, body, table string }{
		{"receipt-verifications", `{"contractId":"sc10-2","amount":95999.90}`, "fin_receipt_verifications"},
		{"invoices", `{"contractId":"sc10-2","amount":96000}`, "fin_invoices"},
		{"payment-verifications", `{"purchaseOrderId":"po10-3","amount":97776}`, "fin_payment_verifications"},
	} {
		var wg sync.WaitGroup
		codes := make(chan int, 8)
		start := make(chan struct{})
		for i := 0; i < 8; i++ {
			wg.Add(1)
			go func() { defer wg.Done(); <-start; codes <- call("/finance/"+tc.kind, tc.body, false).Code }()
		}
		close(start)
		wg.Wait()
		close(codes)
		ok, bad := 0, 0
		for code := range codes {
			if code == 200 {
				ok++
			} else if code == 400 {
				bad++
			}
		}
		if ok != 1 || bad != 7 {
			t.Fatalf("%s: success=%d rejected=%d", tc.kind, ok, bad)
		}
		t.Logf("%s: %d 成功，%d 超额拦截", tc.table, ok, bad)
	}
	check("SELECT fulfillment_node FROM com_sales_contracts WHERE id='sc10-2'", "已完成")
	if got := want(sales+"/sc10-3/fulfillment", "", 200); !strings.Contains(got, `"paymentVerifications":[{`) || !strings.Contains(got, `"operator"`) {
		t.Fatal("payment trace missing")
	}
	check("SELECT received_amount+invoiced_amount FROM com_sales_contracts WHERE id='sc10-2'", "192000.00")
	want("/finance/cash-flows", `{"contractId":"sc10-4","direction":"付款","accountName":"开户行","counterparty":"供应商","amount":10,"flowNo":" B2 "}`, 200)
	want("/finance/cash-flows", `{"contractId":"sc10-4","direction":"付款","accountName":"开户行","counterparty":"供应商","amount":10,"flowNo":"B2"}`, 400)
	for _, tc := range []struct{ route, body, table string }{
		{"payment-verifications", `{"purchaseOrderId":"po10-4","amount":1.23,"bankFlowNo":"B2","remark":"付款复核","idempotencyKey":"partial-payment"}`, "fin_payment_verifications"},
		{"invoices", `{"contractId":"po10-4","hub":"purchaseContracts","amount":1.23,"idempotencyKey":"partial-input"}`, "fin_invoices"},
	} {
		for range 2 {
			want("/finance/"+tc.route, tc.body, 200)
		}
		want("/finance/"+tc.route, strings.Replace(tc.body, "1.23", "2.34", 1), 409)
		check("SELECT count(*) FROM "+tc.table+" WHERE purchase_order_id='po10-4'", "1")
	}
	check("SELECT verified_amount FROM fin_cash_flows WHERE flow_no='B2'", "1.23")
	if got := want(sales+"/sc10-4/fulfillment", "", 200); !strings.Contains(got, "付款复核") || !strings.Contains(got, "B2") {
		t.Fatal("missing payment detail")
	}
	f["commerce.purchase"] = false
	if got := want("/finance/cash-flows", "", 200); strings.Contains(got, "B2") {
		t.Fatal("payment visible without purchase feature")
	}
	want("/finance/cash-flows", `{"direction":"付款"}`, 403)
	f["commerce.purchase"] = true
	check("SELECT paid_amount FROM com_purchase_orders WHERE id='po10-3'", "97776.00")
	f["consign.pmpDelivery"] = true
	exec("UPDATE com_sales_contracts SET received_amount=total_amount WHERE id='sc10-5'")
	if err := db.Transaction(func(tx *gorm.DB) error { return CompleteDelivery(tx, deps, "sc10-5", "crm:002085") }); err != nil {
		t.Fatal(err)
	}
	check("SELECT status||progress_pct FROM com_sales_contracts WHERE id='sc10-5' AND delivered_at IS NOT NULL", "已完成100")
	f["consign.pmpDelivery"] = false
	detail := sales + "/sc10-2/fulfillment"
	got := want(detail, "", 200)
	if !strings.Contains(got, `"snCodes"`) || !strings.Contains(got, `"invoiceRecords":[{`) {
		t.Fatal(got)
	}
	want(sales+"/sc10-2/urge", "{}", 400)
	exec("CREATE TABLE crm_customers AS SELECT DISTINCT customer_id AS id,customer_name AS name,owner_id FROM com_sales_contracts")
	// Generic workflow drawer uses qty, while a direct contract uses quantity.
	const drawer = "/workflows/instances"
	want(drawer, `{"templateCode":"wf_purchase_contract","title":"采购","amount":120,"formData":{"customerName":"甲方","remark":"关联销售合同：ZA-XS-2026-103"}}`, 400)
	check("SELECT count(*) FROM wf_instances WHERE title='采购'", "0")
	form := `{"templateCode":"wf_sales_contract","title":"抽屉提交","amount":120.50,"formData":{"customerName":"深圳市思乐数据技术有限公司","items":[{"productName":"设备","qty":2,"unitPrice":60.25}]}}`
	if got := call(drawer, form, true); got.Code != 403 {
		t.Fatal("drawer skipped commerce permission")
	}
	sendDrawer := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", drawer, strings.NewReader(form))
		req.Header.Set("Idempotency-Key", "drawer-sale")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}
	results := make(chan *httptest.ResponseRecorder, 4)
	for n := 0; n < 4; n++ {
		go func() { results <- sendDrawer() }()
	}
	var instance workflow.Instance
	for n := 0; n < 4; n++ {
		w := <-results
		var reply struct{ Data workflow.Instance }
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &reply) != nil || reply.Data.RelatedBizType != "salesContract" || reply.Data.RelatedBizID == "" || reply.Data.ID == "" {
			t.Fatal("drawer start", w.Code, w.Body)
		}
		if instance.ID != "" && instance.ID != reply.Data.ID {
			t.Fatal("duplicate workflow")
		}
		instance = reply.Data
	}
	check("SELECT count(*) FROM com_sales_contracts WHERE title='抽屉提交'", "1")
	check("SELECT form_data->'items'->0->>'qty' FROM wf_instances WHERE id='"+instance.ID+"'", "2")
	check("SELECT count(*) FROM wf_tasks WHERE state='PENDING' AND instance_id='"+instance.ID+"'", "2")
	check("SELECT quantity FROM com_sales_contract_items WHERE contract_id='"+instance.RelatedBizID+"'", "2")
	if !strings.Contains(want(sales+"/"+instance.RelatedBizID+"/fulfillment", "", 200), instance.ID) {
		t.Fatal("missing linked workflow")
	}
	for n := 0; n < 4; n++ {
		want(sales+"/"+instance.RelatedBizID+"/seal", "{}", 400)
		decide(instance.ID, "approve")
	}
	check("SELECT status FROM com_sales_contracts WHERE id='"+instance.RelatedBizID+"'", "履约中")
	check("SELECT count(*) FROM wf_writeback_events WHERE instance_id='"+instance.ID+"'", "1")
	boundPO := want(drawer, fmt.Sprintf(`{"templateCode":"wf_purchase_contract","title":"采购审批","amount":90,"formData":{"contractId":%q,"supplierName":"供应商","items":[{"productName":"设备","qty":2,"unitPrice":45}]}}`, instance.RelatedBizID), 200)
	if !strings.Contains(boundPO, `"relatedBizType":"purchaseContract"`) {
		t.Fatal("missing purchase binding")
	}
	check("SELECT count(*) FROM com_purchase_orders p JOIN wf_instances w ON w.related_biz_id=p.id WHERE p.contract_id='"+instance.RelatedBizID+"' AND w.template_code='wf_purchase_contract' AND w.amount=p.total_amount", "1")
	var submittedPO struct{ Data workflow.Instance }
	if err := json.Unmarshal([]byte(boundPO), &submittedPO); err != nil {
		t.Fatal(err)
	}
	decide(submittedPO.Data.ID, "reject")
	if got := want(sales+"/"+instance.RelatedBizID+"/fulfillment", "", 200); !strings.Contains(got, `"contractStageNode":"待采购"`) || strings.Contains(got, submittedPO.Data.RelatedBizID) {
		t.Fatal("rejected purchase blocked fulfillment")
	}
	if got := want("/commerce/purchase-orders?status=已驳回", "", 200); !strings.Contains(got, submittedPO.Data.RelatedBizID) || !strings.Contains(got, `"status":"已驳回"`) {
		t.Fatal("missing rejected purchase history")
	}
	// A missing template must roll back both the document and the items.
	exec("ALTER TABLE wf_templates RENAME TO wf_templates_saved")
	exec("CREATE TABLE wf_templates AS SELECT * FROM wf_templates_saved WHERE false")
	want(sales, `{"title":"未配置模板","customerId":"crm:002082","amount":17.50}`, 400)
	check("SELECT count(*) FROM com_sales_contracts WHERE title='未配置模板'", "0")
	check("SELECT count(*) FROM com_sales_contract_items WHERE product_name='未配置模板'", "0")
	exec("DROP TABLE wf_templates")
	exec("ALTER TABLE wf_templates_saved RENAME TO wf_templates")
	create := want(sales, `{"customerId":"crm:002082","title":"新合同","amount":120.50,"status":"已完成","ownerId":"other"}`, 200)
	var created struct{ Data contract }
	if err := json.Unmarshal([]byte(create), &created); err != nil || created.Data.Status != "待审批" || created.Data.OwnerID != "user:wanghy" {
		t.Fatal(create, err)
	}
	if created.Data.WorkflowID == "" {
		t.Fatal("missing sales workflow")
	}
	pendingEdit := httptest.NewRecorder()
	router.ServeHTTP(pendingEdit, httptest.NewRequest("PUT", sales+"/"+created.Data.ID, strings.NewReader(`{"amount":120}`)))
	if pendingEdit.Code != 400 {
		t.Fatal("changed contract under review")
	}
	decide(created.Data.WorkflowID, "reject")
	update := httptest.NewRequest("PUT", sales+"/"+created.Data.ID, strings.NewReader(`{"title":"修改合同","amount":123.40}`))
	w := httptest.NewRecorder()
	router.ServeHTTP(w, update)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "修改合同") {
		t.Fatal(w.Body)
	}
	check("SELECT unit_price FROM com_sales_contract_items WHERE contract_id='"+created.Data.ID+"'", "123.40")
	want("/commerce/purchase-orders/po10-3/returns", `{"amount":100}`, 200)
	want("/commerce/purchase-orders/po10-3/returns", `{"amount":97700}`, 400)
	want("/commerce/sales-contracts/sc10-2/returns", `{"amount":101}`, 200)
	want("/finance/invoices", `{"contractId":"po10-3","hub":"purchaseContracts","amount":9.99,"taxRate":6}`, 200)
	check("SELECT invoiced_amount FROM com_purchase_orders WHERE id='po10-3'", "9.99")
	want("/finance/invoices", `{"contractId":"po10-3","hub":"purchaseContracts","contractCode":"wrong","amount":1}`, 400)
	if raw := want("/finance/invoices", `{"contractId":"sc10-5","amount":0.11,"invoiceNo":" FP-A "}`, 200); !strings.Contains(raw, `"taxRate":9`) || !strings.Contains(raw, "测试专票") {
		t.Fatal(raw)
	}
	want("/finance/invoices", `{"contractId":"sc10-5","amount":0.11,"invoiceNo":"FP-A"}`, 400)
	check("SELECT invoiced_amount FROM com_sales_contracts WHERE id='sc10-3'", "0.00")
	if !strings.Contains(want(sales+"/sc10-3/fulfillment", "", 200), `"purchaseInvoiceRecords":[{`) {
		t.Fatal("missing purchase invoice")
	}
	if strings.Contains(call(sales+"/sc10-3/fulfillment", "", true).Body.String(), `"purchaseInvoiceRecords":[{`) {
		t.Fatal("purchase invoice exposed")
	}
	if call("/finance/invoices", `{"contractId":"po10-3","hub":"purchaseContracts","amount":9.99}`, true).Code != 403 {
		t.Fatal("purchase invoice permission")
	}
	if call("/finance/cash-flows", `{"direction":"付款"}`, true).Code != 403 {
		t.Fatal("payment permission")
	}
	exec("ALTER TABLE crm_customer_assets RENAME TO offline_assets")
	want("/commerce/outbound", `{"contractId":"sc10-4","snCodes":["ZA26-SN-10904"],"warrantyMonths":24}`, 500)
	check("SELECT status FROM com_purchase_orders WHERE contract_id='sc10-4'", "待出库")
	check("SELECT count(*) FROM com_outbound_orders WHERE contract_id='sc10-4'", "0")
	exec("ALTER TABLE offline_assets RENAME TO crm_customer_assets")
	want("/commerce/outbound", `{"contractId":"sc10-4","snCodes":["ZA26-SN-10904"],"warrantyMonths":24}`, 200)
	check("SELECT fulfillment_node FROM com_sales_contracts WHERE id='sc10-4'", "待核销")
	t.Run("purchase menu denied even for owner with amount permission", func(t *testing.T) {
		applyMigration("002_edition_rbac.sql")
		exec(`UPDATE sys_role_permissions SET default_actions='["field:unmaskAmount","commerce.purchase:edit"]',denied_menu_keys='["purchaseContractsOverview"]' WHERE role_id='role:sales'`)
		limited := &shared.Deps{DB: db}
		if _, err := rbac.NewModule(limited); err != nil {
			t.Fatal(err)
		}
		original := router
		defer func() { router = original }()
		router = gin.New()
		root := router.Group("", func(c *gin.Context) {
			c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}})
		})
		RegisterRoutes(root, limited)
		synergy.NewModule(limited).RegisterRoutes(root)
		want("/commerce/purchase-orders", "", 403)
		want("/commerce/purchase-orders", poRequest, 403)
		if got := want(sales+"/sc10-2/fulfillment", "", 200); strings.Contains(got, poID) || strings.Contains(got, "purchaseAmount") || strings.Contains(got, "linkedPurchaseCode") {
			t.Fatal("purchase accessible via sales detail")
		}
		if got := want("/synergy/dashboards/business", "", 200); !strings.Contains(got, `"purchaseTotal":0`) || !strings.Contains(got, `"apUndatedCnt":0`) {
			t.Fatal("purchase accessible via business dashboard")
		}
	})
	f["commerce.purchase"], f["commerce.finance"] = false, false
	for _, table := range []string{"com_purchase_orders", "com_inbound_orders", "com_outbound_orders", "com_contract_returns", "fin_cash_flows", "fin_invoices", "fin_receipt_verifications", "fin_payment_verifications"} {
		exec(fmt.Sprintf("ALTER TABLE %s RENAME TO offline_%s", table, table))
	}
	got = want(detail, "", 200)
	if strings.Contains(got, "采购订单") || strings.Contains(got, "收款核销") || strings.Contains(got, "借测") {
		t.Fatal(got)
	}
	want("/commerce/purchase-orders", "", 403)
	want("/finance/cash-flows", "", 403)
}

func TestDateAndPurchaseJSONSerialization(t *testing.T) {
	ts := time.Date(2026, 12, 26, 10, 59, 5, 918527000, beijing)
	s := contract{
		ID:          "sc-1",
		ContractNo:  "ZA-XS-2026-101",
		Title:       "云边界防火墙扩容",
		OwnerName:   "王海洋",
		DueDate:     "2027-01-15T00:00:00Z",
		Sealed:      true,
		SealedAt:    &ts,
		SignerName:  "王海洋",
		DeliveredAt: &ts,
		CreatedAt:   ts,
	}
	raw, err := json.Marshal(s)
	if err != nil {
		t.Fatal(err)
	}
	body := string(raw)
	if strings.Contains(body, "T10:59") || strings.Contains(body, "+08:00") || strings.Contains(body, "918527") {
		t.Fatalf("contract leaked ISO timestamp: %s", body)
	}
	for _, wantSub := range []string{`"date":"2026-12-26"`, `"expiryDate":"2027-01-15"`, `"sealedAt":"2026-12-26 10:59"`, `"deliveredAt":"2026-12-26"`} {
		if !strings.Contains(body, wantSub) {
			t.Fatalf("missing %s in %s", wantSub, body)
		}
	}

	snap := snapshot(s)
	snapRaw, err := json.Marshal(snap)
	if err != nil {
		t.Fatal(err)
	}
	snapBody := string(snapRaw)
	if strings.Contains(snapBody, "T10:59") || strings.Contains(snapBody, "+08:00") {
		t.Fatalf("snapshot leaked ISO timestamp: %s", snapBody)
	}
	if !strings.Contains(snapBody, `"signedAt":"2026-12-26 10:59"`) || !strings.Contains(snapBody, `"sealNo":"4403050892118"`) {
		t.Fatalf("unexpected snapshot: %s", snapBody)
	}

	cases := []struct {
		status       string
		inBatches    int
		ownerIn      string
		wantOwner    string
		wantInStatus string
		wantInPct    int
	}{
		{"草稿", 0, "", "未分配", "待到货", 0},
		{"待审批", 0, "未知", "未分配", "待到货", 0},
		{"审批中", 0, "林晓慧", "林晓慧", "待到货", 0},
		{"待入库", 0, "王海洋", "王海洋", "待到货", 0},
		{"部分入库", 1, "方明", "方明", "部分入库", 60},
		{"已入库", 1, "方明", "方明", "已入库", 100},
		{"待出库", 1, "方明", "方明", "已入库", 100},
		{"已出库", 1, "王海洋", "王海洋", "已入库", 100},
		{"已完成", 1, "方明", "方明", "已入库", 100},
	}
	for _, tc := range cases {
		po := purchase{
			ID:             "po-" + tc.status,
			OrderNo:        "ZA-CG-2026-104",
			Title:          "采购测试",
			SupplierName:   "原厂供应商",
			OwnerName:      tc.ownerIn,
			Status:         tc.status,
			InboundBatches: tc.inBatches,
			CreatedAt:      ts,
		}
		po.enrich()
		po.mask(true)
		poRaw, err := json.Marshal(po)
		if err != nil {
			t.Fatal(err)
		}
		poBody := string(poRaw)
		if strings.Contains(poBody, "T10:59") || strings.Contains(poBody, "+08:00") || strings.Contains(poBody, "未知") {
			t.Fatalf("%s leaked timestamp or unknown owner: %s", tc.status, poBody)
		}
		if po.InboundStatus != tc.wantInStatus || po.InboundProgress != tc.wantInPct {
			t.Fatalf("%s: got (%s,%d), want (%s,%d)", tc.status, po.InboundStatus, po.InboundProgress, tc.wantInStatus, tc.wantInPct)
		}
		if !strings.Contains(poBody, fmt.Sprintf(`"owner":"%s"`, tc.wantOwner)) ||
			!strings.Contains(poBody, fmt.Sprintf(`"ownerName":"%s"`, tc.wantOwner)) ||
			!strings.Contains(poBody, `"date":"2026-12-26"`) {
			t.Fatalf("%s unexpected json: %s", tc.status, poBody)
		}
	}
}
