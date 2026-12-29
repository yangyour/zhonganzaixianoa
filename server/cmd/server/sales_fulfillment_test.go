//go:build integration

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/methodology"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

// 同一笔业务从新立项开始。全部单据、审批和阶段变更都经应用入口，数据库仅用于隔离、登录夹具与独立核对。
func TestSalesToFulfillment(t *testing.T) {
	cfg := config.Load()
	cfg.ProductLine = "dmp"
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" ||
		cfg.RedisDB != 6 || cfg.RedisAddr != "127.0.0.1:12070" || cfg.RedisKeyPrefix != "zhonganoa:" ||
		cfg.MinioEndpoint != "127.0.0.1:19000" || cfg.MinioBucket != "zhonganoa-files" {
		t.Fatal("unexpected OA configuration")
	}
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("OA database unavailable")
	}
	pool, err := db.DB()
	check(err)
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	check(tx.Error)
	defer tx.Rollback()
	schema := "sales_flow_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	check(tx.Exec("CREATE SCHEMA " + schema + ";SET LOCAL search_path TO " + schema).Error)
	var current string
	check(tx.Raw("SELECT current_schema()").Row().Scan(&current))
	if current != schema {
		t.Fatal("unexpected schema")
	}
	check(database.RunMigrations(tx, "../../migrations"))

	ctx := context.Background()
	cfg.RedisKeyPrefix += schema + ":"
	cfg.JWTSecret = uuid.NewString() + uuid.NewString()
	cache, err := infra.ConnectRedis(cfg)
	check(err)
	defer cache.Close()
	defer func() {
		var cursor uint64
		for {
			keys, next, e := cache.Scan(ctx, cursor, cfg.RedisKeyPrefix+"*", 100).Result()
			if e != nil {
				t.Error(e)
				return
			}
			if len(keys) > 0 {
				if e = cache.Del(ctx, keys...).Err(); e != nil {
					t.Error(e)
				}
			}
			if next == 0 {
				return
			}
			cursor = next
		}
	}()
	storage, err := infra.ConnectMinIO(cfg)
	check(err)
	// TestMode 不启动轮询任务。不连接消息队列，不投递任何审批通知或 ERP 订单。
	gin.SetMode(gin.TestMode)
	t.Setenv("OA_LEGACY_DIR", "../../../docs/legacy-raw-data")
	router, err := newRouter(&shared.Deps{DB: tx, Cfg: cfg, Redis: cache, MinIO: storage})
	check(err)
	var token string
	call := func(method, path, body string, want int) json.RawMessage {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		var res struct {
			Data    json.RawMessage
			Message string
		}
		check(json.Unmarshal(w.Body.Bytes(), &res))
		if w.Code != want {
			t.Fatalf("%s %s got %d, want %d (%s)", method, path, w.Code, want, res.Message)
		}
		return res.Data
	}
	post := func(path, body string) json.RawMessage { t.Helper(); return call("POST", path, body, 200) }
	assert := func(condition string, args ...any) {
		t.Helper()
		var ok bool
		check(tx.Raw("SELECT "+condition, args...).Row().Scan(&ok))
		if !ok {
			t.Fatalf("核对失败 %s", condition)
		}
	}

	// 临时 schema 内设置随机登录凭据，权限、菜单和审批人均使用原始配置。
	password := uuid.NewString()
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	check(err)
	tokens := map[string]string{}
	login := func(id string) {
		t.Helper()
		token = tokens[id]
		if token != "" {
			return
		}
		var name string
		check(tx.Raw("SELECT username FROM sys_users WHERE id=? AND status='active'", id).Row().Scan(&name))
		check(tx.Exec("UPDATE sys_users SET password_hash=? WHERE id=?", string(hash), id).Error)
		var auth struct {
			Token string
			User  struct{ ID string }
		}
		check(json.Unmarshal(post("/auth/login", fmt.Sprintf(`{"username":%q,"password":%q}`, name, password)), &auth))
		if auth.User.ID != id || auth.Token == "" {
			t.Fatal("登录身份不符", id)
		}
		tokens[id], token = auth.Token, auth.Token
	}
	const owner = "user:admin"
	const sales = "user:wanghy"
	login(owner)
	call("PUT", "/admin/rbac/edition", `{"editionId":"enterprise"}`, 200)
	// Exercise the same authenticated router across both organizations. The edition
	// cache is shared, while the two channel features are specific to the session.
	for _, mode := range []string{"distributor", "reseller", "distributor", "reseller"} {
		post("/auth/switch-org-mode", fmt.Sprintf(`{"orgMode":%q}`, mode))
		var view struct{ Features map[string]bool }
		check(json.Unmarshal(call("GET", "/admin/rbac/edition", "", 200), &view))
		want := 403
		if mode == "distributor" {
			want = 200
		}
		if view.Features["commerce.loan"] != (want == 200) || view.Features["basics.channel"] != (want == 200) {
			t.Fatalf("features for %s", mode)
		}
		call("POST", "/channels/chn-001/ai-lifecycle-evaluate", "{}", want)
		for _, path := range []string{"/channels", "/channels/tree-facets", "/channels/operations-board?year=2026", "/commerce/loans", "/analytics/distributor-sales-screen?year=2026"} {
			call("GET", path, "", want)
		}
		for _, path := range []string{"/analytics/target-tree?year=2026", "/analytics/staff-business-reports?reportType=sales_perf&year=2026", "/analytics/kpi/graded-evaluations", "/delivery/test-workorders", "/commerce/analytics-board", "/auth/license/status", "/admin/local-update/status"} {
			call("GET", path, "", 200)
		}
	}
	approve := func(instance string, count int) {
		t.Helper()
		for i := 0; i < count; i++ {
			var task workflow.Task
			check(tx.Where("instance_id=? AND state='PENDING' AND task_type='APPROVE'", instance).Order("node_index,id").Take(&task).Error)
			login(task.AssigneeID)
			post("/workflows/tasks/"+task.ID+"/action", `{"action":"approve","comment":"隔离验收"}`)
		}
		login(owner)
		assert("(SELECT status='APPROVED' FROM wf_instances WHERE id=?) AND (SELECT count(*)=1 FROM wf_writeback_events WHERE instance_id=?)", instance, instance)
		t.Logf("审批 %s 依次完成 %d 节点", instance, count)
	}

	// 销售立项，提交低毛利报价，审批通过后由原销售同步设备和价格。
	login(sales)
	var p struct{ ID string }
	check(json.Unmarshal(post("/sales/projects", `{"name":"隔离样单·园区网关扩容","customerId":"crm:002082","customerName":"深圳市思乐数据技术有限公司","riskType":"无风险","products":[{"vendorBrand":"华为","productName":"安全网关","productModel":"USG6500","quantity":2,"unitPrice":260000}]}`), &p))
	base := "/sales/projects/" + p.ID + "/"
	assert("(SELECT owner_id='user:wanghy' AND customer_id='crm:002082' AND expected_amount=520000 AND stage='1-1' FROM sal_projects WHERE id=?)", p.ID)
	var preset methodology.Config
	check(json.Unmarshal(call("GET", "/sales/methodology/config", "", 200), &preset))
	if len(preset.Stages) != 7 || len(preset.AnalysisItems) == 0 {
		t.Fatal("七步法配置不完整")
	}
	entries := map[string]methodology.Entry{}
	for _, item := range preset.AnalysisItems {
		if item.Enabled {
			entries[item.ID] = methodology.Entry{Content: "已确认双机部署需求及预算", Achieved: true}
		}
	}
	payload, err := json.Marshal(methodology.Analysis{Entries: entries})
	check(err)
	call("PUT", base+"analysis", string(payload), 200)
	var analysis methodology.Analysis
	check(json.Unmarshal(call("GET", base+"analysis", "", 200), &analysis))
	if analysis.ProjectID != p.ID || len(entries) == 0 || len(analysis.Entries) != len(entries) {
		t.Fatal("项目分析未持久化", len(entries), len(analysis.Entries))
	}
	call("POST", base+"advance-stage", "{}", 400)
	for i, stage := range preset.Stages[:6] {
		for _, cp := range stage.Checkpoints {
			if cp.Required {
				post(base+"checkpoints", fmt.Sprintf(`{"checkpointKey":%q,"checked":true}`, cp.ID))
			}
		}
		if i < 5 {
			post(base+"advance-stage", fmt.Sprintf(`{"currentStage":%q}`, stage.Code))
		}
	}
	var quote methodology.Approval
	check(json.Unmarshal(post("/sales/price-approvals", fmt.Sprintf(`{"projectId":%q,"items":[{"qty":2,"brand":"华为","model":"USG6500","productName":"安全网关","listPrice":260000,"unitPrice":250000.01,"costPrice":240000.01}]}`, p.ID)), &quote))
	if quote.ID == "" || !quote.BelowRedline {
		t.Fatal("低毛利价审未触发")
	}
	const contractForm = `{"title":"园区网关扩容合同","businessType":"自产","amount":500000.02,"paymentTermDays":30}`
	// 由具备合同编辑、签章与采购权限的账号承接，实际审批由各节点指定的账号办理。
	login(owner)
	call("POST", base+"sales-contract", contractForm, 400)
	approve(quote.WorkflowID, 4)
	call("POST", base+"sales-contract", contractForm, 400)
	login(sales)
	post(base+"sync-quotation", fmt.Sprintf(`{"quotationId":%q}`, quote.ID))
	assert("(SELECT expected_amount=500000.02 AND stage='3-3' FROM sal_projects WHERE id=?) AND (SELECT status='approved' AND sales_total=500000.02 AND purchase_cost=480000.02 FROM sal_price_approvals WHERE id=? AND project_id=?)", p.ID, quote.ID, p.ID)
	t.Logf("项目 %s 价审 %s 销售 500000.02 采购 480000.02", p.ID, quote.ID)

	// 项目负责人没有代办合同的写权限，不能借签约确认发起合同。
	call("POST", base+"sales-contract", contractForm, 403)
	login(owner)
	var instance workflow.Instance
	check(json.Unmarshal(post(base+"sales-contract", contractForm), &instance))
	id := instance.RelatedBizID
	assert("(SELECT count(*)=0 FROM del_pmp_orders WHERE contract_id=?)", id)
	// 与看板和抽屉相同，签约只提交阶段，不需要知道商务合同编号。
	const sign = `{"currentStage":"项目中标","targetStage":"合同签约"}`
	login(sales)
	call("POST", base+"advance-stage", sign, 400)
	approve(instance.ID, 4)
	assert("(SELECT count(*)=1 FROM com_sales_contract_items WHERE contract_id=? AND quantity=2 AND unit_price=250000.01)", id)
	assert("(SELECT count(*)=1 FROM del_pmp_orders WHERE contract_id=? AND project_id=? AND customer_id='crm:002082' AND grade_level='A' AND contract_amount=500000.02)", id, p.ID)
	var order string
	check(tx.Table("del_pmp_orders").Select("id").Where("contract_id=?", id).Row().Scan(&order))
	node := func(want string) {
		t.Helper()
		var got string
		check(tx.Table("com_sales_contracts").Select("fulfillment_node").Where("id=? AND project_id=? AND total_amount=500000.02", id, p.ID).Row().Scan(&got))
		if got != want {
			t.Fatalf("履约节点 %s 预期 %s", got, want)
		}
	}
	node("待采购")
	sale := "/commerce/sales-contracts/" + id
	login(sales)
	call("POST", base+"advance-stage", sign, 400)
	login(owner)
	seal := func(path string) {
		t.Helper()
		var stamp struct{ SealedPDFKey string }
		check(json.Unmarshal(post(path+"/seal", "{}"), &stamp))
		if !strings.HasPrefix(stamp.SealedPDFKey, "commerce/seals/") {
			t.Fatal("签章缺少文件")
		}
		t.Cleanup(func() {
			if err := storage.RemoveObject(ctx, cfg.MinioBucket, stamp.SealedPDFKey, minio.RemoveObjectOptions{}); err != nil {
				t.Error(err)
			}
		})
		doc, err := storage.GetObject(ctx, cfg.MinioBucket, stamp.SealedPDFKey, minio.GetObjectOptions{})
		check(err)
		var header [5]byte
		_, err = io.ReadFull(doc, header[:])
		check(doc.Close())
		check(err)
		if string(header[:]) != "%PDF-" {
			t.Fatal("签章 PDF 无效")
		}
	}
	seal(sale)

	// 隔离分支再按同一报价完整审批和签章一份合同，负责人不得在两份合同时自动签约。
	check(tx.SavePoint("ambiguous_contract").Error)
	var other workflow.Instance
	otherForm := strings.Replace(contractForm, "{", `{"idempotencyKey":"another-sale",`, 1)
	check(json.Unmarshal(post(base+"sales-contract", otherForm), &other))
	if other.RelatedBizID == id {
		t.Fatal("第二份合同未创建")
	}
	approve(other.ID, 4)
	seal("/commerce/sales-contracts/" + other.RelatedBizID)
	login(sales)
	call("POST", base+"advance-stage", sign, 400)
	check(tx.RollbackTo("ambiguous_contract").Error)
	t.Log("两份同项目同额已签章合同均不可见时，拒绝自动确认")

	login("user:fangm")
	call("POST", base+"advance-stage", sign, 404)
	login(sales)
	call("GET", sale+"/fulfillment", "", 404)
	call("POST", base+"advance-stage", fmt.Sprintf(`{"contractId":%q,"targetStage":"合同签约"}`, id), 400)
	assert("(SELECT stage='3-3' FROM sal_projects WHERE id=?)", p.ID)
	signed := post(base+"advance-stage", sign)
	var confirmed struct {
		OK               bool
		ProjectID, Stage string
	}
	check(json.Unmarshal(signed, &confirmed))
	if !confirmed.OK || confirmed.ProjectID != p.ID || confirmed.Stage != "合同签约" || strings.Contains(string(signed), "contractId") || strings.Contains(string(signed), id) {
		t.Fatal("签约结果错误或暴露不可见合同")
	}
	assert("(SELECT stage='4-1' AND win_rate=100 AND price_approved AND owner_id=? FROM sal_projects WHERE id=?)", sales, p.ID)
	assert("(SELECT owner_id=? AND project_id=? FROM com_sales_contracts WHERE id=?)", owner, p.ID, id)
	assert("(SELECT count(*)=1 FROM sal_project_follow_logs WHERE project_id=? AND actor_id=? AND action='advance' AND content='项目中标 → 合同签约')", p.ID, sales)
	call("GET", sale+"/fulfillment", "", 404)
	rawPrice := string(call("GET", "/sales/price-approvals/"+quote.ID, "", 200))
	if strings.Contains(rawPrice, "purchaseUnitPrice") || strings.Contains(rawPrice, "purchaseCost") || strings.Contains(rawPrice, "netMargin") {
		t.Fatal("签约后暴露底价")
	}
	t.Log("原销售签约成功，未返回合同编号；未终审、未签章、无关销售、显式指定不可见合同均被拒绝")
	login(owner)
	t.Logf("销售合同 %s 自动派发交付单 %s", id, order)

	// 两台设备同批入库、分批出库，未出库设备绝不能提前进入客户台账。
	var po struct{ ID, WorkflowID, LinkedContractCode string }
	check(json.Unmarshal(post("/commerce/purchase-orders", fmt.Sprintf(`{"contractId":%q,"supplierName":"隔离供应商","brand":"华为","items":[{"productName":"安全网关","quantity":2,"unitPrice":240000.01}],"amount":480000.02}`, id)), &po))
	sn1, sn2 := "FLOW-GW-A", "FLOW-GW-B"
	stock := func(codes ...string) string {
		b, e := json.Marshal(gin.H{"purchaseOrderId": po.ID, "snCodes": codes, "productName": "安全网关", "warrantyMonths": 36})
		check(e)
		return string(b)
	}
	call("POST", "/commerce/inbound", stock(sn1, sn2), 400)
	approve(po.WorkflowID, 2)
	node("待入库")
	post("/commerce/inbound", stock(sn1, sn2))
	node("待出库")
	post("/commerce/outbound", stock(sn1))
	node("待出库")
	call("POST", "/commerce/outbound", stock(sn1), 400)
	call("GET", "/assets/sn-lookup?q="+sn2, "", 404)
	post("/commerce/outbound", stock(sn2))
	node("待交付")
	for _, sn := range []string{sn1, sn2} {
		var asset struct {
			SNCode, CustomerID, ContractNo, VendorBrand string
			InWarranty                                  bool
		}
		check(json.Unmarshal(call("GET", "/assets/sn-lookup?q="+sn, "", 200), &asset))
		if asset.SNCode != sn || asset.CustomerID != "crm:002082" || asset.ContractNo == "" || asset.ContractNo != po.LinkedContractCode || asset.VendorBrand != "华为" || !asset.InWarranty {
			t.Fatalf("SN %s 对应资产、合同或维保错误 %+v", sn, asset)
		}
	}
	t.Logf("采购单 %s 同批入库、分两次出库，2 台设备均反查到原销售合同", po.ID)

	// 只使用终审自动派发的单据，逐项验证清单、评审拦截与复核结果。
	del := "/delivery/orders/" + order
	for _, step := range []struct{ from, to, checks, gate string }{
		{"启动", "执行", "kickoffMeeting stakeholderNotified topoUploaded", "kcp1"},
		{"执行", "收尾", "hldReviewed hardwareArrived envReady rackMounted configBaseline cutoverVerified clientTrained", "kcp2"},
		{"收尾", "复核", "outcomeSelfCheck completionReport supportHandover acceptanceSigned", "kcp3"},
		{"复核", "推送", "", ""}, {"推送", "评价", "", ""}, {"评价", "完成", "", "kcp4"},
	} {
		advance := fmt.Sprintf(`{"fromStage":%q,"toStage":%q}`, step.from, step.to)
		for _, key := range strings.Fields(step.checks) {
			post(del+"/checklist", fmt.Sprintf(`{"key":%q,"checked":true}`, key))
		}
		if step.gate != "" {
			call("POST", del+"/advance", advance, 400)
			post(del+"/kcp", fmt.Sprintf(`{"key":%q,"passed":true}`, step.gate))
		}
		if step.from == "评价" {
			post(del+"/reviews", `{"timeliness":5,"recommendation":5,"problemSolving":4,"expertise":5,"attitude":5}`)
		}
		post(del+"/advance", advance)
	}
	node("待核销")
	var completed struct {
		PMPStage, ContractID, ProjectID string
		Checklist, KCPGates             map[string]bool
		Review                          struct{ AvgScore float64 }
	}
	check(json.Unmarshal(call("GET", del, "", 200), &completed))
	if completed.PMPStage != "完成" || completed.ContractID != id || completed.ProjectID != p.ID ||
		len(completed.Checklist) != 14 || len(completed.KCPGates) != 4 || completed.Review.AvgScore != 4.8 {
		t.Fatal("交付、复核或评价缺失")
	}
	for _, items := range []map[string]bool{completed.Checklist, completed.KCPGates} {
		for key, ok := range items {
			if !ok {
				t.Fatal("交付项未完成", key)
			}
		}
	}

	// 核销使用真实流水 ID，并以同一请求键重放。销售、采购分别校验金额和发票。
	for _, book := range []struct{ direction, path, partner, amount, po string }{
		{"付款", "payment-verifications", "隔离供应商", "480000.02", po.ID},
		{"收款", "receipt-verifications", "深圳市思乐数据技术有限公司", "500000.02", ""},
	} {
		var flow struct{ ID string }
		check(json.Unmarshal(post("/finance/cash-flows", fmt.Sprintf(`{"contractId":%q,"direction":%q,"amount":%s,"accountName":"隔离账户","counterparty":%q}`, id, book.direction, book.amount, book.partner)), &flow))
		if flow.ID == "" {
			t.Fatal("缺少流水")
		}
		verification := fmt.Sprintf(`{"contractId":%q,"purchaseOrderId":%q,"cashFlowId":%q,"amount":%s,"idempotencyKey":%q}`, id, book.po, flow.ID, book.amount, "verify-"+flow.ID)
		invoice := fmt.Sprintf(`{"contractId":%q,"purchaseOrderId":%q,"amount":%s,"idempotencyKey":%q}`, id, book.po, book.amount, "invoice-"+flow.ID)
		for range 2 {
			post("/finance/"+book.path, verification)
			post("/finance/invoices", invoice)
		}
		assert("(SELECT verified_amount=amount AND amount=?::numeric FROM fin_cash_flows WHERE id=? AND contract_id=?)", book.amount, flow.ID, id)
		if book.direction == "付款" {
			node("待核销")
		}
	}
	node("已完成")
	assert("(SELECT progress_pct=100 AND status='已完成' AND delivered_at IS NOT NULL AND received_amount=total_amount AND invoiced_amount=total_amount FROM com_sales_contracts WHERE id=?)", id)
	assert("(SELECT total_amount=480000.02 AND paid_amount=total_amount AND invoiced_amount=total_amount FROM com_purchase_orders WHERE id=? AND contract_id=?)", po.ID, id)
	assert("(SELECT count(*)=2 FROM int_erp_sync_outbox WHERE status='pending' AND retry_count=0 AND ((biz_type='sales' AND biz_id=?) OR (biz_type='purchase' AND biz_id=?)))", id, po.ID)
	// 通过合同详情接口再核对一次，避免数据库正确但下游页签缺失或重复。
	type link struct{ ID string }
	var detail struct {
		Contract struct {
			ID, LinkedProjectID, ContractStageNode                string
			Progress                                              int
			Amount, ReceivedAmount, InvoiceAmount, PurchaseAmount json.Number
		}
		PriceApprovals, PurchaseOrders                        []link
		InboundRecords, OutboundRecords                       []link
		CashFlows, ReceiptVerifications, PaymentVerifications []link
		InvoiceRecords, PurchaseInvoiceRecords                []link

		Checklist []struct {
			Key  string
			Done bool
		}
	}
	check(json.Unmarshal(call("GET", sale+"/fulfillment", "", 200), &detail))
	c := detail.Contract
	if c.ID != id || c.LinkedProjectID != p.ID || c.Progress != 100 || c.ContractStageNode != "已完成" ||
		c.Amount != "500000.02" || c.ReceivedAmount != c.Amount || c.InvoiceAmount != c.Amount || c.PurchaseAmount != "480000.02" {
		t.Fatalf("合同回读不一致 %+v", c)
	}
	if len(detail.PriceApprovals) != 1 || detail.PriceApprovals[0].ID != quote.ID || len(detail.PurchaseOrders) != 1 || detail.PurchaseOrders[0].ID != po.ID {
		t.Fatal("合同关联价审或采购错误")
	}
	if len(detail.InboundRecords) != 1 || len(detail.OutboundRecords) != 2 || len(detail.CashFlows) != 2 ||
		len(detail.ReceiptVerifications) != 1 || len(detail.PaymentVerifications) != 1 || len(detail.InvoiceRecords) != 1 || len(detail.PurchaseInvoiceRecords) != 1 {
		t.Fatal("履约页签单据缺失或重复")
	}
	done := map[string]bool{}
	for _, item := range detail.Checklist {
		done[item.Key] = item.Done
	}
	for _, key := range []string{"main", "price", "payment", "purchase", "inbound", "outbound", "invoice", "delivery", "files"} {
		if !done[key] {
			t.Fatal("合同未联动", key)
		}
	}
	// 项目确认签约不会把商务名下的合同、采购或银行流水授权给销售。
	login(sales)
	call("GET", sale+"/fulfillment", "", 404)
	var purchases struct{ Items []json.RawMessage }
	var flows []json.RawMessage
	check(json.Unmarshal(call("GET", "/commerce/purchase-orders?keyword="+po.LinkedContractCode, "", 200), &purchases))
	check(json.Unmarshal(call("GET", "/finance/cash-flows?contractNo="+po.LinkedContractCode, "", 200), &flows))
	if len(purchases.Items) != 0 || len(flows) != 0 {
		t.Fatal("签约扩大了采购或资金流水的可见范围")
	}
	t.Log("PMP 14 项、KCP1–4、五维评价 4.8；收付款及双向开票各 1 笔，履约 100%，ERP 2 条仅入库")
}
