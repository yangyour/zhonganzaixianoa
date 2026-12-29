package commerce

import (
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func reply(c *gin.Context, data any, err error) {
	var bad badRequest
	var pg *pgconn.PgError
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.Is(err, workflow.ErrReviewForbidden):
		response.Forbidden(c, err.Error())
	case errors.Is(err, workflow.ErrReviewClosed):
		response.Fail(c, http.StatusConflict, 40901, err.Error())
	case errors.Is(err, errApplicant):
		response.Forbidden(c, "请由关联销售合同负责人发起采购审批")
	case errors.Is(err, errReplay):
		response.Fail(c, http.StatusConflict, 40901, "提交内容已变化，请重新发起")
	case errors.As(err, &bad):
		response.BadRequest(c, bad.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "未找到该单据")
	case errors.As(err, &pg) && pg.Code == "23505":
		response.BadRequest(c, "单据编号已存在")
	default:
		_ = c.Error(err)
		response.ServerError(c, "业务处理失败，请稍后重试")
	}
}

func bind(c *gin.Context, v any) bool {
	if err := c.ShouldBindJSON(v); err != nil {
		response.BadRequest(c, "请检查请求参数，金额最多保留两位小数")
		return false
	}
	return true
}
func (m module) db(c *gin.Context) *gorm.DB { return m.deps.DB.WithContext(c.Request.Context()) }
func (m module) unmasked(c *gin.Context) bool {
	return m.deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), "field", "unmaskAmount")
}
func (p *purchase) mask(allowed bool) {
	if allowed {
		p.Amount, p.Paid, p.InvoiceAmount = p.TotalAmount, p.PaidAmount, p.InvoicedAmount
	} else {
		p.Amount, p.Paid, p.InvoiceAmount = "***", "***", "***"
	}
}

func pageRows[T any](c *gin.Context, rows []T) ([]T, gin.H) {
	page, _ := strconv.Atoi(c.Query("page"))
	size, _ := strconv.Atoi(c.Query("pageSize"))
	if page < 1 {
		page = 1
	}
	if size < 1 || size > 500 {
		size = 50
	}
	start := len(rows)
	if page-1 <= len(rows)/size {
		start = (page - 1) * size
	}
	return rows[start:min(len(rows), start+size)], gin.H{"page": page, "pageSize": size, "total": len(rows)}
}
func rate(part, total money) int {
	if total == 0 {
		return 0
	}
	return int(math.Round(float64(part) * 100 / float64(total)))
}

func (m module) purchaseDenied(c *gin.Context) bool {
	return rbac.MenuDenied(m.deps.Perm, shared.CurrentUser(c), "commerce", "com-contracts", "purchaseContractsOverview")
}

func (m module) sales(c *gin.Context) {
	f := m.flags(c.Request.Context())
	showPurchase := f.purchase && !m.purchaseDenied(c)
	q := m.contracts(m.db(c), shared.CurrentUser(c), f)
	mode := c.DefaultQuery("contractMode", c.Query("businessType"))
	if mode != "" && mode != "全部" {
		q = q.Where("c.contract_mode=?", mode)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" && c.Query("tab") != "items" {
		pattern := "%" + kw + "%"
		filter := "concat_ws(' ',c.title,c.contract_no,c.customer_name,c.brand) ILIKE ?"
		if showPurchase {
			q = q.Where("("+filter+" OR EXISTS (SELECT 1 FROM com_purchase_orders p WHERE p.contract_id=c.id AND "+activeOrder+" AND p.order_no ILIKE ?))", pattern, pattern)
		} else {
			q = q.Where(filter, pattern)
		}
	}
	switch c.Query("erpStatus") {
	case "已同步":
		q = q.Where("c.erp_synced AND c.finance_synced")
	case "待同步":
		q = q.Where("NOT (c.erp_synced AND c.finance_synced)")
	}
	var rows []contract
	if err := q.Order("c.contract_no DESC,c.created_at DESC,c.id DESC").Find(&rows).Error; err != nil {
		reply(c, nil, err)
		return
	}
	type counter struct {
		Count  int   `json:"count"`
		Amount money `json:"amount"`
	}
	counts := map[string]*counter{}
	for _, n := range nodes {
		counts[n] = &counter{}
	}
	var total, received, invoiced, purchased money
	synced := 0
	now := time.Now()
	rules, err := loadCommerce(m.db(c))
	if err != nil {
		reply(c, nil, err)
		return
	}
	showChannel := m.deps.Features.IsEnabled(c.Request.Context(), "basics.channel")
	list := []contract{}
	for _, s := range rows {
		s.advance(f)
		if !showChannel {
			s.ChannelID, s.ChannelName, s.ChannelCategory = "", "", ""
		}
		if !showPurchase {
			s.LinkedPurchaseCode, s.PurchaseAmount = "", nil
		}
		s.warn(now, rules.OverdueWarningDays)
		s.IsAbnormal = s.IsAbnormal || s.Warning != ""
		if !matchQuery(c, "channelId", s.ChannelID) || ((c.Query("isAbnormal") == "1" || c.Query("isAbnormal") == "true" || c.Query("tab") == "abnormal") && !s.IsAbnormal) {
			continue
		}
		switch c.Query("subGroup") {
		case "账期合同":
			if s.PaymentTermDays == 0 {
				continue
			}
		case "7天临期/超期预警", "7天临期与超期预警":
			if s.Warning == "" {
				continue
			}
		}
		counts[s.FulfillmentNode].Count++
		counts[s.FulfillmentNode].Amount += s.TotalAmount
		if n := c.Query("stageNode"); n != "" && n != "全部" && n != s.FulfillmentNode {
			continue
		}
		list = append(list, s)
		if s.PurchaseAmount != nil {
			purchased += *s.PurchaseAmount
		}
		total += s.TotalAmount
		received += s.ReceivedAmount
		invoiced += s.InvoicedAmount
		if s.ERPSynced && s.FinanceSynced {
			synced++
		}
	}
	if c.Query("tab") == "items" {
		m.contractItemList(c, list)
		return
	}
	items, meta := pageRows(c, list)
	metrics := gin.H{"totalSales": total, "totalReceived": received, "unreceived": total - received, "invoicedTotal": invoiced, "syncedCount": synced, "collectionRate": rate(received, total)}
	if showPurchase && m.unmasked(c) {
		metrics["totalPurchase"] = purchased
	}
	response.OK(c, gin.H{"items": items, "stageCounts": counts, "meta": meta, "metrics": metrics})
}

func (m module) purchaseQuery(c *gin.Context) *gorm.DB {
	return m.scoped(m.db(c), shared.CurrentUser(c)).
		Joins("JOIN com_purchase_orders p ON p.contract_id=c.id").
		Joins(`LEFT JOIN LATERAL (
 SELECT count(*) AS inbound_batches,
        COALESCE(sum(jsonb_array_length(sn_codes_json)), 0) AS inbound_sn_count
 FROM com_inbound_orders WHERE purchase_order_id=p.id
 ) ib ON true`).
		Joins(`LEFT JOIN LATERAL (
 SELECT count(*) AS outbound_batches
 FROM com_outbound_orders WHERE purchase_order_id=p.id
 ) ob ON true`).
		Select("p.*, " + reviewedStatus + " AS review_status, " + purchaseWorkflow + ", c.contract_no AS linked_contract_code, COALESCE(NULLIF(TRIM(c.owner_name), ''), '未分配') AS owner_name, ib.inbound_batches, ib.inbound_sn_count, ob.outbound_batches")
}
func (m module) purchases(c *gin.Context) {
	if m.purchaseDenied(c) {
		response.Forbidden(c, "无权查看采购合同")
		return
	}
	q := m.purchaseQuery(c)
	if state := c.Query("erpStatus"); state == "已同步" || state == "待同步" {
		q = q.Where("p.erp_synced=?", state == "已同步")
	}
	if status := c.Query("status"); status != "" && status != "全部" {
		q = q.Where(reviewedStatus+"=?", status)
	}
	if brand := c.Query("brand"); brand != "" && brand != "全部" {
		q = q.Where("p.brand=?", brand)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		q = q.Where("concat_ws(' ',p.title,p.order_no,p.supplier_name,c.contract_no) ILIKE ?", "%"+kw+"%")
	}
	rows := []purchase{}
	if err := q.Order("p.order_no DESC,p.created_at DESC,p.id DESC").Find(&rows).Error; err != nil {
		reply(c, nil, err)
		return
	}
	allowed := m.unmasked(c)
	rules, err := loadCommerce(m.db(c))
	if err != nil {
		reply(c, nil, err)
		return
	}
	now := time.Now()
	var total, paid, invoiced money
	synced := 0
	for i := range rows {
		rows[i].enrich()
		rows[i].warn(now, rules.PurchaseOverdueWarningDays)
		rows[i].mask(allowed)
		if rows[i].approved() {
			total += rows[i].TotalAmount
			paid += rows[i].PaidAmount
			invoiced += rows[i].InvoicedAmount
		}
		if rows[i].ERPSynced {
			synced++
		}
	}
	metrics := gin.H{}
	if allowed {
		metrics = gin.H{"totalAmt": total, "paidAmt": paid, "unpaidAmt": total - paid, "payRate": rate(paid, total), "invAmt": invoiced, "invRate": rate(invoiced, total), "syncedCount": synced}
	}
	page, meta := pageRows(c, rows)
	response.OK(c, gin.H{"items": page, "meta": meta, "metrics": metrics})
}

func (m module) move(out bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in stockInput
		if !bind(c, &in) {
			return
		}
		var data map[string]any
		f := m.flags(c.Request.Context())
		err := m.db(c).Transaction(func(tx *gorm.DB) error {
			var err error
			data, err = m.stock(tx, shared.CurrentUser(c), f, in, out)
			return err
		})
		reply(c, data, err)
	}
}
func (m module) book(kind string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in financeInput
		if !bind(c, &in) {
			return
		}
		if in.ContractNo == "" {
			in.ContractNo = in.ContractCode
		}
		if key := c.GetHeader("Idempotency-Key"); key != "" {
			in.IdempotencyKey = key
		}
		if len(in.IdempotencyKey) > 256 || (in.IdempotencyKey != "" && strings.TrimSpace(in.IdempotencyKey) == "") {
			response.BadRequest(c, "请检查提交标识")
			return
		}
		in.InvoiceNo = strings.TrimSpace(in.InvoiceNo)
		in.BankFlowNo = strings.TrimSpace(in.BankFlowNo)
		if kind == "开票" && (in.Hub == "purchaseContracts" || in.PurchaseOrderID != "") && (!m.flags(c.Request.Context()).purchase || !m.unmasked(c)) {
			response.Forbidden(c, "无采购开票权限")
			return
		}
		var data map[string]any
		f := m.flags(c.Request.Context())
		err := m.db(c).Transaction(func(tx *gorm.DB) error {
			var err error
			data, err = m.finance(tx, shared.CurrentUser(c), f, kind, in)
			return err
		})
		reply(c, data, err)
	}
}

func (m module) addFlow(c *gin.Context) {
	var in financeInput
	if !bind(c, &in) {
		return
	}
	if in.Direction == "付款" && (!m.flags(c.Request.Context()).purchase || !m.unmasked(c)) {
		response.Forbidden(c, "无付款权限")
		return
	}
	if in.ContractNo == "" {
		in.ContractNo = in.ContractCode
	}
	if in.Amount <= 0 || (in.Direction != "收款" && in.Direction != "付款") || in.Counterparty == "" || in.AccountName == "" {
		response.BadRequest(c, "请填写收付方向、账户、往来单位和正数金额")
		return
	}
	if in.TradeDate == "" {
		in.TradeDate = time.Now().In(beijing).Format(time.DateOnly)
	}
	if _, err := time.Parse(time.DateOnly, in.TradeDate); err != nil {
		response.BadRequest(c, "交易日期格式应为 YYYY-MM-DD")
		return
	}
	in.FlowNo = strings.TrimSpace(in.FlowNo)
	if in.FlowNo == "" {
		in.FlowNo = strings.TrimSpace(in.BankFlowNo)
	}
	if in.FlowNo == "" {
		in.FlowNo = "LS-" + uuid.NewString()
	}
	id := uuid.NewString()
	u := shared.CurrentUser(c)
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		s, err := m.lock(tx, u, in.ContractID, in.ContractNo)
		if err != nil {
			return err
		}
		if err := checkSaleApproval(tx, s); err != nil {
			return err
		}
		return tx.Table("fin_cash_flows").Create(map[string]any{"id": id, "flow_no": in.FlowNo, "contract_id": s.ID, "direction": in.Direction, "account_name": in.AccountName, "counterparty": in.Counterparty, "amount": in.Amount, "trade_date": in.TradeDate, "summary": in.Summary, "operator_name": u.Name}).Error
	})
	reply(c, gin.H{"id": id, "flowNo": in.FlowNo}, err)
}

func (m module) flows(c *gin.Context, db *gorm.DB, id string, allowed bool) ([]json.RawMessage, error) {
	q := m.scoped(db, shared.CurrentUser(c)).Joins("JOIN fin_cash_flows f ON f.contract_id=c.id")
	if !allowed {
		q = q.Where("f.direction='收款'")
	}
	if id != "" {
		q = q.Where("c.id=?", id)
	} else {
		if no := c.Query("contractNo"); no != "" {
			q = q.Where("c.contract_no=?", no)
		}
		if customer := c.Query("counterparty"); customer != "" {
			q = q.Where("f.counterparty=?", customer)
		}
		if kw := c.Query("keyword"); kw != "" {
			q = q.Where("concat_ws(' ',f.flow_no,c.contract_no,f.counterparty,f.summary) ILIKE ?", "%"+kw+"%")
		}
		switch c.Query("direction") {
		case "credit", "收款":
			q = q.Where("f.direction='收款'")
		case "debit", "付款":
			q = q.Where("f.direction='付款'")
		}
	}
	return records(q.Order("f.trade_date DESC,f.id"), `jsonb_build_object('id',f.id,'flowNo',f.flow_no,'accountName',f.account_name,'counterparty',f.counterparty,
 'contractNo',c.contract_no,'direction',f.direction,'tradeDate',to_char(f.trade_date,'YYYY-MM-DD'),'amount',f.amount,'verifiedAmount',f.verified_amount,
 'credit',CASE WHEN f.direction='收款' THEN f.amount ELSE 0 END,'debit',CASE WHEN f.direction='付款' THEN f.amount ELSE 0 END,'verifier',f.operator_name,'summary',f.summary)`)
}
func (m module) cashFlows(c *gin.Context) {
	data, err := m.flows(c, m.db(c), "", m.flags(c.Request.Context()).purchase && m.unmasked(c))
	reply(c, data, err)
}

func records(q *gorm.DB, columns string) ([]json.RawMessage, error) {
	rows, err := q.Select(columns).Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	data := []json.RawMessage{}
	for rows.Next() {
		var raw []byte
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		data = append(data, raw)
	}
	return data, rows.Err()
}

func snapshot(s contract) gin.H {
	if !s.Sealed {
		return nil
	}
	sealNo := s.SealCode
	if sealNo == "" {
		sealNo = "4403050892118" // 旧合同沿用签章时的历史编号。
	}
	signedAt := formatDateTime(s.SealedAt)
	signedDate := ""
	if s.SealedAt != nil && !s.SealedAt.IsZero() {
		signedDate = formatDateOnly(*s.SealedAt)
	}
	return gin.H{
		"contractId":       s.ID,
		"contractCode":     s.ContractNo,
		"sealNo":           sealNo,
		"templateSnapshot": s.SealedTemplateSnapshot,
		"templateType":     s.SealTemplate, "pdfDownloadPath": "/commerce/sales-contracts/" + s.ID + "/pdf",
		"includePerforationSeal": s.PerforationSeal,
		"signedAt":               signedAt,
		"signedDate":             signedDate,
		"signerName":             s.SignerName,
		"sealedBy":               s.SealedBy,
		"sealedPdfKey":           s.SealedPDFKey,
		"verifyCode":             sealCode(s),
		"sealed":                 true,
	}
}

func (m module) sign(c *gin.Context) {
	u := shared.CurrentUser(c)
	ctx := c.Request.Context()
	f := m.flags(ctx)
	var s contract
	var changed bool
	var in sealInput
	if c.Request.ContentLength != 0 && !bind(c, &in) {
		return
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		current, err := m.lock(tx, u, c.Param("id"), "")
		if err != nil {
			return err
		}
		changed = !current.Sealed
		s, err = m.seal(tx, u, current, f, in)
		return err
	})
	data := snapshot(s)
	if err == nil && changed && m.deps.Audit != nil {
		m.deps.Audit.Record(ctx, u, "commerce", "seal", s.ID, data, c.ClientIP())
	}
	reply(c, data, err)
}

func (m module) urge(c *gin.Context) {
	var in struct{ Node, Note string }
	if c.Request.ContentLength != 0 && !bind(c, &in) {
		return
	}
	ctx := c.Request.Context()
	u := shared.CurrentUser(c)
	f := m.flags(ctx)
	var event gin.H
	id := c.Param("id")
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if _, err := m.lock(tx, u, id, ""); err != nil {
			return err
		}
		var s contract
		if err := m.contracts(tx, u, f).Where("c.id=?", id).Take(&s).Error; err != nil {
			return err
		}
		s.advance(f)
		if in.Node == "" {
			in.Node = s.FulfillmentNode
		}
		target, ok := s.reminderTarget(in.Node, f)
		if !ok {
			return badRequest("请催办未完成的节点")
		}
		event = gin.H{"contractId": id, "node": in.Node, "targetOwner": target, "ownerId": s.OwnerID, "actorId": u.ID, "sentAt": time.Now().In(beijing).Format("2006-01-02 15:04"), "note": in.Note}
		raw, err := json.Marshal(event)
		if err != nil {
			return err
		}
		return tx.Table("com_sales_contracts").Where("id=?", id).Update("last_reminder", string(raw)).Error
	})
	if err != nil {
		reply(c, nil, err)
		return
	}
	// 合同内提醒已经可见，队列不可用时不误报外部投递成功。
	queued := false
	if m.deps.RabbitMQ != nil {
		err = m.notify(ctx, event)
		queued = err == nil
		if err != nil {
			_ = c.Error(err)
		}
	}
	event["queued"] = queued
	event["message"] = "已在合同中提醒"
	if queued {
		event["message"] = "催办提醒已入队"
	}
	if m.deps.Audit != nil {
		m.deps.Audit.Record(ctx, u, "commerce", "urge", id, event, c.ClientIP())
	}
	response.OK(c, event)
}

func (m module) fulfillment(c *gin.Context) {
	f := m.flags(c.Request.Context())
	showPurchase := f.purchase && !m.purchaseDenied(c)
	allowed := m.unmasked(c)
	u := shared.CurrentUser(c)
	var s contract
	var lines []item
	orders := []purchase{}
	var linked *purchase
	empty := []json.RawMessage{}
	type approval struct {
		ID         string `json:"id"`
		ApprovalNo string `json:"code"`
		Status     string `json:"status"`
		SalesTotal money  `json:"amount"`
	}
	price := []approval{}
	receipts, payments, flows, inbound, outbound, invoices, returns, purchaseInvoices := empty, empty, empty, empty, empty, empty, empty, empty
	// 同一快照内读取各页签，避免核销入账后合同余额与明细来自不同时间。
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if err := m.contracts(tx, u, f).Where("c.id=?", c.Param("id")).Take(&s).Error; err != nil {
			return err
		}
		s.advance(f)
		if !m.deps.Features.IsEnabled(c.Request.Context(), "basics.channel") {
			s.ChannelID, s.ChannelName, s.ChannelCategory = "", "", ""
		}
		if !showPurchase {
			s.LinkedPurchaseCode, s.PurchaseAmount = "", nil
		}
		rules, err := loadCommerce(tx)
		if err != nil {
			return err
		}
		now := time.Now()
		s.warn(now, rules.OverdueWarningDays)
		if err := tx.Table("com_sales_contract_items").Where("contract_id=?", s.ID).Order("id").Find(&lines).Error; err != nil {
			return err
		}
		if f.price && s.ProjectID != "" {
			ok, err := exists(tx, "sal_price_approvals")
			if err != nil {
				return err
			}
			if ok {
				projects := m.deps.Perm.ApplyDataScope(tx.Table("sal_projects AS sp"), u, shared.ScopeColumns{OwnerCol: "sp.owner_id", DeptCol: "sp.dept_id", SalesCol: "sp.owner_id", PreSalesCol: "sp.pre_sales_owner_id", AfterSalesCol: "sp.delivery_owner_id", CollabArrayCol: "sp.collaborators"})
				err = priceQuery(tx, s.ProjectID).Select("a.id,a.approval_no,"+priceStatus+" AS status,a.sales_total").Where("a.project_id IN (?)", projects.Select("sp.id")).Find(&price).Error
				if err != nil {
					return err
				}
			}
		}
		related := func(table string) *gorm.DB {
			return tx.Table(table).Where("contract_id=?", s.ID).Order("created_at DESC,id")
		}
		if showPurchase {
			if err = tx.Table("com_purchase_orders AS p").
				Joins(`LEFT JOIN LATERAL (
 SELECT count(*) AS inbound_batches,
        COALESCE(sum(jsonb_array_length(sn_codes_json)), 0) AS inbound_sn_count
 FROM com_inbound_orders WHERE purchase_order_id=p.id
 ) ib ON true`).
				Joins(`LEFT JOIN LATERAL (
 SELECT count(*) AS outbound_batches
 FROM com_outbound_orders WHERE purchase_order_id=p.id
 ) ob ON true`).
				Select("p.*, "+purchaseWorkflow+", ib.inbound_batches, ib.inbound_sn_count, ob.outbound_batches").
				Where("p.contract_id=?", s.ID).Where(activeOrder).
				Order("p.order_no DESC,p.created_at DESC,p.id DESC").
				Find(&orders).Error; err != nil {
				return err
			}
			for i := range orders {
				orders[i].LinkedContractCode = s.ContractNo
				orders[i].enrich(s.OwnerName)
				orders[i].warn(now, rules.PurchaseOverdueWarningDays)
				orders[i].mask(allowed)
			}
			if len(orders) > 0 {
				linked = &orders[0]
			}
			for _, v := range []struct {
				kind string
				dst  *[]json.RawMessage
			}{{"inbound", &inbound}, {"outbound", &outbound}} {
				*v.dst, err = records(related("com_"+v.kind+"_orders"), `jsonb_build_object('id',id,'kind','`+v.kind+`','code',id,'date',to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'),'purchaseOrderId',purchase_order_id,'productName',product_name,'snCodes',sn_codes_json,'warrantyMonths',warranty_months,'warehouse',to_jsonb(com_`+v.kind+`_orders)->>'warehouse','logisticsNo',to_jsonb(com_`+v.kind+`_orders)->>'logistics_no','recipient',to_jsonb(com_`+v.kind+`_orders)->>'recipient','operator',operator_name,'remark',remark)`)
				if err != nil {
					return err
				}
			}
			q := related("com_contract_returns")
			if !allowed {
				q = q.Where("kind='销售退还'")
			}
			returns, err = records(q, "jsonb_build_object('id',id,'kind','return','type',kind,'purchaseOrderId',purchase_order_id,'operator',operator_id,'code',id,'date',to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'),'amount',amount,'remark',remark)")
			if err != nil {
				return err
			}
		}
		if f.finance {
			flows, err = m.flows(c, tx, s.ID, allowed && showPurchase)
			if err != nil {
				return err
			}
			receipts, err = records(related("fin_receipt_verifications"), "jsonb_build_object('id',id,'date',to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'),'amount',amount,'flowId',flow_id,'operator',operator_id,'remark',remark)")
			if err != nil {
				return err
			}
			if showPurchase && allowed {
				purchaseInvoices, err = records(related("fin_invoices").Where("purchase_order_id IS NOT NULL"), "jsonb_build_object('id',id,'purchaseOrderId',purchase_order_id,'kind','invoice','code',invoice_no,'invoiceType',invoice_type,'taxRate',tax_rate,'amount',amount,'operator',operator_id,'remark',remark,'date',to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'))")
				if err != nil {
					return err
				}
				payments, err = records(tx.Table("fin_payment_verifications").Where("purchase_order_id IN (SELECT id FROM com_purchase_orders WHERE contract_id=?)", s.ID).Order("created_at DESC"), "jsonb_build_object('id',id,'purchaseOrderId',purchase_order_id,'amount',amount,'date',to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'),'flowId',flow_id,'operator',operator_id,'remark',remark)")
				if err != nil {
					return err
				}
			}
			invoices, err = records(related("fin_invoices").Where("purchase_order_id IS NULL"), "jsonb_build_object('id',id,'kind','invoice','code',invoice_no,'invoiceType',invoice_type,'taxRate',tax_rate,'date',to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD'),'amount',amount,'operator',operator_id,'remark',remark)")
			if err != nil {
				return err
			}
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		reply(c, nil, err)
		return
	}
	tabs, checks := []gin.H{}, []gin.H{}
	tab := func(key, label string, enabled, done bool) {
		if !enabled {
			return
		}
		tabs = append(tabs, gin.H{"id": key, "label": label})
		checks = append(checks, gin.H{"key": key, "label": label, "done": done, "owner": s.OwnerName})
	}
	tab("main", "主信息", true, s.approved())
	tab("price", "价格审批", f.price, len(price) > 0 && price[0].Status == "approved")
	tab("payment", "收款核销", f.finance, s.ReceivedAmount == s.TotalAmount)
	purchaseApproved := len(orders) > 0
	for _, po := range orders {
		if !po.approved() {
			purchaseApproved = false
			break
		}
	}
	tab("purchase", "采购订单", showPurchase, purchaseApproved)
	tab("inbound", "入库单", showPurchase, len(orders) > 0 && s.PendingInbound == 0)
	tab("outbound", "出库单", showPurchase, len(orders) > 0 && s.PendingOutbound == 0)
	tab("invoice", "开票信息", f.finance, s.InvoicedAmount == s.TotalAmount)
	tab("return", "销售退还", showPurchase, len(returns) > 0)
	tab("files", "附件与签章", true, s.Sealed || len(s.Attachments) > 2)
	tabs = append(tabs, gin.H{"id": "address", "label": "地址变更"})
	if f.delivery {
		checks = append(checks, gin.H{"key": "delivery", "label": "交付签收", "done": s.DeliveredAt != nil, "owner": s.OwnerName})
	}
	response.OK(c, gin.H{"contract": s, "items": lines, "priceApprovals": price, "linkedPurchase": linked, "purchaseOrders": orders, "inboundRecords": inbound, "outboundRecords": outbound, "invoiceRecords": invoices, "purchaseInvoiceRecords": purchaseInvoices, "returnRecords": returns, "addressRecords": s.AddressRecords, "attachments": s.Attachments, "cashFlows": flows, "receiptVerifications": receipts, "paymentVerifications": payments, "checklist": checks, "availableTabs": tabs, "sealedSnapshot": snapshot(s)})
}
