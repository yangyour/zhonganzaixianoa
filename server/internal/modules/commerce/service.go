package commerce

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

var nodes = [...]string{"待审批", "待采购", "待入库", "待出库", "待交付", "待核销", "已完成"}
var percents = [...]int{10, 30, 50, 70, 90, 95, 100}
var beijing = time.FixedZone("CST", 8*3600)

func (m module) flags(ctx context.Context) features {
	enabled := m.deps.Features.IsEnabled
	return features{purchase: enabled(ctx, "commerce.purchase"), finance: enabled(ctx, "commerce.finance"), delivery: enabled(ctx, "consign.pmpDelivery"), price: enabled(ctx, "sales.priceApproval")}
}

func (m module) scoped(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Table("com_sales_contracts AS c")
	scope := m.deps.Perm.ApplyDataScope(db.Session(&gorm.Session{NewDB: true}).Table("com_sales_contracts AS c"), u, shared.ScopeColumns{
		OwnerCol: "c.owner_id", DeptCol: "c.dept_id", SalesCol: "c.owner_id", PreSalesCol: "c.owner_id", AfterSalesCol: "c.owner_id", CollabArrayCol: "c.collaborators"})
	if _, restricted := scope.Statement.Clauses["WHERE"]; !restricted || u == nil || u.ID == "" || db.Statement.Context.Value(ordinaryScope{}) != nil {
		return q.Where(scope)
	}
	// 先组合权限条件，后续合同 ID、搜索及状态条件必须同时成立。
	return q.Where(scope.Or("to_jsonb(c)->>'collection_owner_id' = ?", u.ID))
}

func (m module) contracts(db *gorm.DB, u *shared.AuthUser, f features) *gorm.DB {
	q := m.scoped(db, u)
	// 旧投影只有两个待办计数。-1 表示该环节不适用，0 表示该环节已经办完。
	mode := "to_jsonb(c)->>'fulfillment_mode'"
	if !f.purchase {
		return q.Select("c.*, CASE WHEN " + mode + "='pure_service' THEN -1 ELSE 0 END AS pending_inbound, CASE WHEN " + mode + "='software_license' THEN -1 ELSE 0 END AS pending_outbound, " + salesWorkflow)
	}
	// 单次汇总关联采购，未授权时连采购总价也不读取。
	// 只发完已拆出的一部分采购单时，未采足的销售行仍须继续采购。
	linked := `CASE WHEN p.pending_outbound=0 AND EXISTS (
 SELECT 1 FROM com_sales_contract_items l WHERE l.contract_id=c.id
 HAVING bool_or((to_jsonb(l)->>'purchased_qty')::int>0)
 AND bool_or((to_jsonb(l)->>'purchased_qty')::int<l.quantity)
 ) THEN NULL ELSE p.linked_purchase_code END AS linked_purchase_code`
	cols := "c.*, " + linked + ", CASE " + mode + " WHEN 'pure_service' THEN -1 WHEN 'direct_ship' THEN 0 ELSE p.pending_inbound END AS pending_inbound, CASE WHEN " + mode + "='software_license' THEN -1 ELSE p.pending_outbound END AS pending_outbound, " + salesWorkflow
	amount := ""
	if m.deps.Perm.HasAction(db.Statement.Context, u, "field", "unmaskAmount") {
		cols += ", p.purchase_amount"
		amount = ", sum(total_amount) FILTER (WHERE status IN ('待入库','部分入库','已入库','待出库','已出库','已完成')) AS purchase_amount"
	}
	return q.Select(cols).Joins(`LEFT JOIN LATERAL (
 SELECT min(order_no) AS linked_purchase_code,
 count(*) FILTER (WHERE status NOT IN ('已入库','待出库','已出库','已完成')) AS pending_inbound,
 count(*) FILTER (WHERE status NOT IN ('已出库','已完成')) AS pending_outbound` + amount + `
 FROM com_purchase_orders p WHERE contract_id=c.id AND ` + activeOrder + `
 ) p ON true`)
}

func (s *contract) advance(f features) {
	mode := "warehouse"
	if s.PendingInbound < 0 {
		mode = "pure_service"
	} else if s.PendingOutbound < 0 {
		mode = "software_license"
	}
	s.advanceMode(f, mode)
}
func (s *contract) advanceMode(f features, mode string) {
	pureService, license := mode == "pure_service", mode == "software_license"
	f.purchase = f.purchase && !pureService && !license
	i := 6
	switch {
	case !s.approved():
		i = 0
	case pureService && s.ReceivedAmount >= s.TotalAmount:
		i = 6
	case license && s.DeliveredAt == nil:
		i = 4
	case f.purchase && s.LinkedPurchaseCode == "":
		i = 1
	case f.purchase && mode != "direct_ship" && s.PendingInbound > 0:
		i = 2
	case f.purchase && s.PendingOutbound > 0:
		i = 3
	case f.delivery && s.DeliveredAt == nil:
		i = 4
	case f.finance && s.ReceivedAmount < s.TotalAmount:
		i = 5
	}
	s.FulfillmentNode, s.ProgressPct = nodes[i], percents[i]
	if i == 6 {
		s.Status = "已完成"
	} else if i > 0 {
		s.Status = "履约中"
	}
}

func expiryWarning(now time.Time, date string, limit int) (string, *int) {
	due, err := time.ParseInLocation(time.DateOnly, date, beijing)
	if err != nil {
		return "", nil
	}
	y, m, d := now.In(beijing).Date()
	days := int(due.Sub(time.Date(y, m, d, 0, 0, 0, 0, beijing)) / (24 * time.Hour))
	if days < 0 {
		return "超期", &days
	}
	if days <= limit {
		return fmt.Sprintf("%d天临期", limit), &days
	}
	return "", &days
}

func (s *contract) warn(now time.Time, limit int) {
	s.Warning, s.DaysToExpiry = "", nil
	if len(s.DueDate) < 10 || s.PaymentTermDays <= 0 || s.ReceivedAmount >= s.TotalAmount {
		return
	}
	s.DueDate = s.DueDate[:10]
	s.Warning, s.DaysToExpiry = expiryWarning(now, s.DueDate, limit)
}

func (p *purchase) warn(now time.Time, limit int) {
	p.Warning, p.DaysToExpiry = "", nil
	if p.DueDate == nil || p.PaidAmount >= p.TotalAmount || p.Status == "已驳回" || p.Status == "已撤回" || p.Status == "已作废" {
		return
	}
	p.Warning, p.DaysToExpiry = expiryWarning(now, p.DueDate.Format(time.DateOnly), limit)
}

// 所有写入先锁销售合同，再按需锁采购单和流水。取得锁后重新读子单，避免等锁前的快照过期。
func (m module) lock(tx *gorm.DB, u *shared.AuthUser, id, no string) (contract, error) {
	var s contract
	q := m.scoped(tx, u).Clauses(clause.Locking{Strength: "UPDATE"})
	if id != "" {
		q = q.Where("c.id=?", id)
	} else if no != "" {
		q = q.Where("c.contract_no=?", no)
	} else {
		return s, badRequest("请选择销售合同")
	}
	err := q.Take(&s).Error
	return s, err
}
func (m module) progress(tx *gorm.DB, u *shared.AuthUser, id string, f features) error {
	var s contract
	if err := m.contracts(tx, u, f).Where("c.id=?", id).Take(&s).Error; err != nil {
		return err
	}
	s.advance(f)
	return tx.Table("com_sales_contracts").Where("id=?", id).Updates(map[string]any{
		"fulfillment_node": s.FulfillmentNode, "progress_pct": s.ProgressPct, "status": s.Status}).Error
}

func checkAmount(total, used, amount money, action string) error {
	if amount <= 0 {
		return badRequest("金额必须大于零")
	}
	if amount > total-used {
		return badRequest(action + "金额超过剩余额度 " + (total - used).String() + " 元")
	}
	return nil
}

func (m module) finance(tx *gorm.DB, u *shared.AuthUser, f features, kind string, in financeInput) (map[string]any, error) {
	var po purchase
	if kind == "开票" && in.Hub == "purchaseContracts" && in.PurchaseOrderID == "" {
		in.PurchaseOrderID = in.ContractID
	}
	purchaseInvoice := kind == "开票" && in.PurchaseOrderID != ""
	if kind == "付款核销" || purchaseInvoice {
		if err := tx.Table("com_purchase_orders").Select("contract_id").Where("id=?", in.PurchaseOrderID).Take(&po).Error; err != nil {
			return nil, err
		}
		if in.ContractID != "" && in.ContractID != po.ContractID && !(in.Hub == "purchaseContracts" && in.ContractID == in.PurchaseOrderID) {
			return nil, badRequest("采购单与销售合同不符")
		}
		in.ContractID = po.ContractID
	}
	s, err := m.lock(tx, u, in.ContractID, in.ContractNo)
	if err != nil {
		return nil, err
	}
	if err := checkSaleApproval(tx, s); err != nil {
		return nil, err
	}
	if (!purchaseInvoice || in.Hub != "purchaseContracts") && in.ContractNo != "" && in.ContractNo != s.ContractNo {
		return nil, badRequest("销售合同编号不符")
	}
	// 在合同锁内核对原始请求，部分收付款重试也不能再次入账。
	var request []byte
	if in.IdempotencyKey != "" {
		request, err = json.Marshal(in)
		if err != nil {
			return nil, err
		}
		var prior struct {
			Same     bool
			Response string
		}
		q := tx.Table("fin_booking_requests").Select("request_json=?::jsonb AS same,response_json::text AS response", string(request)).
			Where("contract_id=? AND operator_id=? AND kind=? AND request_key=?", s.ID, u.ID, kind, in.IdempotencyKey).Limit(1).Find(&prior)
		if q.Error != nil {
			return nil, q.Error
		}
		if q.RowsAffected != 0 {
			if !prior.Same {
				return nil, errReplay
			}
			var data map[string]any
			decoder := json.NewDecoder(strings.NewReader(prior.Response))
			decoder.UseNumber()
			if err := decoder.Decode(&data); err != nil {
				return nil, err
			}
			return data, nil
		}
	}
	total, used, direction := s.TotalAmount, s.ReceivedAmount, "收款"
	table, col, key, next := "fin_receipt_verifications", "received_amount", "contract_id", "nextReceivedAmount"
	target := s.ID
	if kind == "付款核销" || purchaseInvoice {
		if err = tx.Table("com_purchase_orders").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND contract_id=?", in.PurchaseOrderID, s.ID).Take(&po).Error; err != nil {
			return nil, err
		}
		if purchaseInvoice && in.Hub == "purchaseContracts" && in.ContractNo != "" && in.ContractNo != po.OrderNo {
			return nil, badRequest("采购单编号不符")
		}
		if !po.approved() {
			return nil, badRequest("请先完成采购审批")
		}
		total, used, direction = po.TotalAmount, po.PaidAmount, "付款"
		table, col, key, next, target = "fin_payment_verifications", "paid_amount", "purchase_order_id", "nextPaidAmount", po.ID
	}
	if kind == "开票" {
		table, col, next, used = "fin_invoices", "invoiced_amount", "nextInvoicedAmount", s.InvoicedAmount
		if purchaseInvoice {
			used = po.InvoicedAmount
		}
	}
	if err = checkAmount(total, used, in.Amount, kind); err != nil {
		return nil, err
	}
	id := uuid.NewString()
	now := time.Now()
	row := map[string]any{"id": id, key: target, "amount": in.Amount, "operator_id": u.ID, "remark": in.Remark, "created_at": now}
	result := map[string]any{"docNo": id, "contractId": s.ID, "amount": in.Amount, next: used + in.Amount, "remainingAmount": total - used - in.Amount, "verifiedAt": now.In(beijing).Format("2006-01-02 15:04"), "remark": in.Remark}
	if purchaseInvoice {
		row["contract_id"] = s.ID
	}
	if kind == "付款核销" || purchaseInvoice {
		result["purchaseOrderId"] = po.ID
	}
	if kind == "开票" {
		if in.InvoiceNo == "" {
			in.InvoiceNo = "FP-" + id
		}
		rules, err := loadCommerce(tx)
		if err != nil {
			return nil, err
		}
		label, rate := rules.invoice(in.InvoiceType)
		in.InvoiceType = label
		row["invoice_no"], row["invoice_type"] = in.InvoiceNo, label
		if in.TaxRate != nil {
			rate = *in.TaxRate
		}
		if rate < 0 || rate > 100 {
			return nil, badRequest("请检查税率")
		}
		row["tax_rate"], result["taxRate"] = rate, rate
		result["invoiceType"] = in.InvoiceType
		result["record"] = map[string]any{"id": id, "code": in.InvoiceNo, "kind": "invoice", "amount": in.Amount, "date": now.In(beijing).Format(time.DateOnly), "operator": u.Name, "remark": in.Remark}
	} else if in.CashFlowID != "" || in.BankFlowNo != "" {
		var flow struct {
			ID, FlowNo             string
			Amount, VerifiedAmount money
		}
		q := tx.Table("fin_cash_flows").Clauses(clause.Locking{Strength: "UPDATE"}).Where("contract_id=? AND direction=?", s.ID, direction)
		if in.CashFlowID != "" {
			q = q.Where("id=?", in.CashFlowID)
		}
		if in.BankFlowNo != "" {
			q = q.Where("flow_no=?", in.BankFlowNo)
		}
		if err = q.Take(&flow).Error; errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, badRequest("银行流水与合同或收付方向不符")
		} else if err != nil {
			return nil, err
		}
		if err = checkAmount(flow.Amount, flow.VerifiedAmount, in.Amount, "流水核销"); err != nil {
			return nil, err
		}
		if err = tx.Table("fin_cash_flows").Where("id=?", flow.ID).Update("verified_amount", flow.VerifiedAmount+in.Amount).Error; err != nil {
			return nil, err
		}
		row["flow_id"], result["bankFlowNo"] = flow.ID, flow.FlowNo
	}
	if err = tx.Table(table).Create(&row).Error; err != nil {
		return nil, err
	}
	parent := "com_sales_contracts"
	if kind == "付款核销" || purchaseInvoice {
		parent = "com_purchase_orders"
	}
	if err = tx.Table(parent).Where("id=?", target).Update(col, used+in.Amount).Error; err != nil {
		return nil, err
	}
	if kind == "收款核销" {
		if err := reconcileMilestones(tx, s.ID, used+in.Amount); err != nil {
			return nil, err
		}
	}
	if request != nil {
		response, err := json.Marshal(result)
		if err != nil {
			return nil, err
		}
		if err = tx.Table("fin_booking_requests").Create(map[string]any{"contract_id": s.ID, "operator_id": u.ID, "kind": kind, "request_key": in.IdempotencyKey, "request_json": string(request), "response_json": string(response)}).Error; err != nil {
			return nil, err
		}
	}
	return result, m.progress(tx, u, s.ID, f)
}

func (m module) createPurchase(tx *gorm.DB, u *shared.AuthUser, f features, in purchaseInput, salesIDs ...string) (purchase, error) {
	var p purchase
	s, err := m.lock(tx, u, in.ContractID, in.LinkedContractCode)
	if err != nil {
		return p, err
	}
	if err := checkSaleApproval(tx, s); err != nil {
		return p, err
	}
	if in.LinkedContractCode != "" && s.ContractNo != in.LinkedContractCode {
		return p, badRequest("关联销售合同编号不一致")
	}
	if strings.TrimPrefix(s.OwnerID, "user:") != strings.TrimPrefix(u.ID, "user:") {
		return p, errApplicant
	}
	mode, err := saleMode(tx, s.ID)
	if err != nil {
		return p, err
	}
	if len(salesIDs) == 0 {
		var split bool
		if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM com_sales_contract_items l WHERE contract_id=? AND coalesce((to_jsonb(l)->>'purchased_qty')::int,0)>0)", s.ID).Scan(&split).Error; err != nil {
			return p, err
		}
		if split {
			return p, badRequest("请继续按销售明细拆单采购")
		}
	}
	if s.Status == "已完成" || mode == "pure_service" || mode == "software_license" {
		return p, badRequest("当前合同不能下发采购")
	}
	if err = verifyPrice(tx, s, f); err != nil {
		return p, err
	}
	if in.Amount <= 0 || strings.TrimSpace(in.SupplierName) == "" {
		return p, badRequest("请填写供应商和采购金额")
	}
	if in.Title == "" {
		in.Title = s.Title
	}
	if in.Brand == "" {
		in.Brand = s.Brand
	}
	if len(in.Items) == 0 {
		in.Items = []item{{in.Title, in.Amount, 1}}
	}
	if err = validateLines(in.Items, in.Amount); err != nil {
		return p, err
	}
	now := time.Now()
	orderNo, err := NextNumber(tx, "purchase_contract", now, "ZA-CG-"+now.In(beijing).Format("20060102")+"-"+strings.ToUpper(strings.ReplaceAll(uuid.NewString(), "-", "")[:6]))
	if err != nil {
		return p, err
	}
	p = purchase{ID: uuid.NewString(), DueDate: in.DueDate, OrderNo: orderNo, ContractID: s.ID, Title: in.Title, SupplierName: in.SupplierName, Brand: in.Brand, Remark: in.Remark, TotalAmount: in.Amount, Status: "待审批", CreatedAt: now}
	orders := tx.Table("com_purchase_orders")
	if p.DueDate == nil {
		orders = orders.Omit("DueDate")
	}
	if err = orders.Create(&p).Error; err != nil {
		return p, err
	}
	p.LinkedContractCode = s.ContractNo
	p.enrich(s.OwnerName, u.Name)
	for i, line := range in.Items {
		row := map[string]any{"id": uuid.NewString(), "purchase_order_id": p.ID, "product_name": line.ProductName, "quantity": line.Quantity, "unit_price": line.UnitPrice}
		if len(salesIDs) > 0 {
			row["sales_item_id"] = salesIDs[i]
		}
		if err = tx.Table("com_purchase_order_items").Create(row).Error; err != nil {
			return p, err
		}
	}
	return p, m.progress(tx, u, s.ID, f)
}

func exists(tx *gorm.DB, table string) (bool, error) {
	var ok bool
	err := tx.Raw("SELECT to_regclass(?) IS NOT NULL", table).Scan(&ok).Error
	return ok, err
}

func (m module) stock(tx *gorm.DB, u *shared.AuthUser, f features, in stockInput, out bool) (map[string]any, error) {
	return m.moveStock(tx, u, f, in, out, false)
}
func (m module) moveStock(tx *gorm.DB, u *shared.AuthUser, f features, in stockInput, out, direct bool) (map[string]any, error) {
	if in.Hub == "purchaseContracts" {
		in.PurchaseOrderID, in.ContractID = in.ContractID, ""
	}
	if in.ContractID == "" && in.PurchaseOrderID != "" {
		if err := tx.Table("com_purchase_orders").Select("contract_id").Where("id=?", in.PurchaseOrderID).Row().Scan(&in.ContractID); err != nil {
			return nil, badRequest("未找到采购单")
		}
	}
	s, err := m.lock(tx, u, in.ContractID, "")
	if err != nil {
		return nil, err
	}
	if err := checkSaleApproval(tx, s); err != nil {
		return nil, err
	}
	mode, err := saleMode(tx, s.ID)
	if err != nil {
		return nil, err
	}
	if mode != "warehouse" && !(mode == "direct_ship" && direct) {
		return nil, badRequest("请使用合同约定的交付方式")
	}
	if len(in.SNCodes) == 0 {
		return nil, badRequest("请填写设备 SN 码")
	}
	if in.WarrantyYears < 0 || in.WarrantyYears > 100 {
		return nil, badRequest("请填写有效维保年限")
	}
	if in.WarrantyMonths == 0 {
		in.WarrantyMonths = in.WarrantyYears * 12
	}
	if in.WarrantyMonths < 0 || in.WarrantyMonths > 1200 || out && in.WarrantyMonths == 0 {
		return nil, badRequest("请填写有效维保期限")
	}
	seen := map[string]bool{}
	for i, sn := range in.SNCodes {
		sn = strings.TrimSpace(sn)
		if sn == "" || seen[sn] {
			return nil, badRequest("SN 码不能为空或重复")
		}
		seen[sn] = true
		in.SNCodes[i] = sn
	}
	kind, table, status := "inbound", "com_inbound_orders", "待入库"
	if out {
		kind, table, status = "outbound", "com_outbound_orders", "待出库"
	}
	q := tx.Table("com_purchase_orders").Where("contract_id=? AND status=?", s.ID, status)
	if in.PurchaseOrderID != "" {
		q = q.Where("id=?", in.PurchaseOrderID)
	}
	var orders []purchase
	if err = q.Clauses(clause.Locking{Strength: "UPDATE"}).Limit(2).Find(&orders).Error; err != nil {
		return nil, err
	}
	if len(orders) != 1 {
		return nil, badRequest("请选择一张" + status + "的采购单")
	}
	po := orders[0]
	if in.ProductName == "" {
		in.ProductName = po.Title
	}
	encoded, _ := json.Marshal(in.SNCodes)
	id := uuid.NewString()
	date := time.Now().In(beijing).Format(time.DateOnly)
	row := map[string]any{"id": id, "contract_id": s.ID, "purchase_order_id": po.ID, "sn_codes_json": string(encoded), "warranty_months": in.WarrantyMonths, "product_name": in.ProductName, "operator_name": u.Name, "remark": in.Remark}
	assets := []map[string]any{}
	result := map[string]any{"warrantyYears": float64(in.WarrantyMonths) / 12, "record": map[string]any{"id": id, "code": id, "date": date, "kind": kind, "purchaseOrderId": po.ID, "snCodes": in.SNCodes, "operator": u.Name, "remark": in.Remark}}
	status = "待出库"
	if !out {
		// 不同销售合同的行锁互不相斥。按固定顺序锁定 SN，随后重新读取入库记录。
		codes := make([]string, len(in.SNCodes))
		for i, v := range in.SNCodes {
			codes[i] = strings.ToUpper(v)
		}
		sort.Strings(codes)
		for _, sn := range codes {
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", "zhonganoa:stock:"+sn).Error; err != nil {
				return nil, err
			}
		}
		var duplicate bool
		if err := tx.Raw("SELECT EXISTS (SELECT 1 FROM com_inbound_orders WHERE jsonb_exists_any(sn_codes_json, ARRAY(SELECT jsonb_array_elements_text(?::jsonb))))", string(encoded)).Scan(&duplicate).Error; err != nil {
			return nil, err
		}
		if direct {
			checked, err := checkCodes(tx, codes)
			if err != nil {
				return nil, err
			}
			if len(checked.Conflict) > 0 || len(checked.Duplicates) > 0 {
				return nil, badRequest("设备 SN 码已出库")
			}
		}
		if duplicate {
			return nil, badRequest("设备 SN 码已登记入库")
		}
		if in.Warehouse == "" {
			in.Warehouse = "中心仓"
		}
		row["warehouse"], result["warehouse"] = in.Warehouse, in.Warehouse
	} else {
		row["logistics_no"], row["recipient"] = in.LogisticsNo, in.Recipient
		// 仅允许当前采购单已入库且尚未发出的 SN，最后一台发出才完成出库。
		var remaining []string
		if err = tx.Raw(`SELECT jsonb_array_elements_text(sn_codes_json) FROM com_inbound_orders WHERE purchase_order_id=?
 EXCEPT SELECT jsonb_array_elements_text(sn_codes_json) FROM com_outbound_orders WHERE purchase_order_id=?`, po.ID, po.ID).Scan(&remaining).Error; err != nil {
			return nil, err
		}
		for _, sn := range remaining {
			delete(seen, sn)
		}
		if len(seen) != 0 {
			return nil, badRequest("SN 码未入库或已出库")
		}
		if len(remaining) == len(in.SNCodes) {
			status = "已出库"
		}
		var end string
		if err = tx.Raw("SELECT (?::date + make_interval(months=>?))::date::text", date, in.WarrantyMonths).Row().Scan(&end); err != nil {
			return nil, err
		}
		result["serviceStart"], result["serviceEnd"] = date, end
		for _, sn := range in.SNCodes {
			if direct && sn == "DIRECT:"+s.ID+":"+in.LogisticsNo {
				if err := tx.Table("ast_customer_assets").Create(map[string]any{"id": uuid.NewString(), "customer_id": s.CustomerID, "customer_name": s.CustomerName, "contract_no": s.ContractNo, "contract_name": s.Title, "vendor_brand": po.Brand, "product_name": in.ProductName, "product_model": in.ProductName, "gateway_id": sn, "service_start": date, "service_end": end, "owner_id": s.OwnerID, "dept_id": s.DeptID}).Error; err != nil {
					return nil, err
				}
				assets = append(assets, map[string]any{"gatewayId": sn, "brand": po.Brand, "productName": in.ProductName, "contractCode": s.ContractNo, "customerName": s.CustomerName, "serviceStart": date, "serviceEnd": end, "qty": 1})
				continue
			}
			res := tx.Exec(`INSERT INTO crm_customer_assets
 (id,customer_id,customer_name,contract_no,contract_name,vendor_brand,product_name,product_model,sn_code,service_start,service_end,owner_id,dept_id)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT (sn_code) WHERE sn_code<>'' DO UPDATE SET
 contract_no=excluded.contract_no,contract_name=excluded.contract_name,product_name=excluded.product_name, customer_name=excluded.customer_name,vendor_brand=excluded.vendor_brand,product_model=excluded.product_model,
 service_start=excluded.service_start,service_end=excluded.service_end,owner_id=excluded.owner_id,dept_id=excluded.dept_id
 WHERE crm_customer_assets.customer_id=excluded.customer_id`,
				uuid.NewString(), s.CustomerID, s.CustomerName, s.ContractNo, s.Title, po.Brand, in.ProductName, in.ProductName, sn, date, end, s.OwnerID, s.DeptID)
			if res.Error != nil {
				return nil, res.Error
			}
			if res.RowsAffected != 1 {
				return nil, badRequest("设备 SN 码已归属其他客户")
			}
			assets = append(assets, map[string]any{"snCode": sn, "brand": po.Brand, "productName": in.ProductName, "contractName": s.Title, "contractCode": s.ContractNo, "qty": 1, "status": "在使用", "customerName": s.CustomerName, "contractNo": s.ContractNo, "vendorBrand": po.Brand, "productModel": in.ProductName, "serviceStart": date, "serviceEnd": end})
		}
	}
	result["syncedAssets"] = assets
	if err = tx.Table(table).Create(&row).Error; err != nil {
		return nil, err
	}
	if err = tx.Table("com_purchase_orders").Where("id=?", po.ID).Update("status", status).Error; err != nil {
		return nil, err
	}
	if out && status == "已出库" {
		if err := finishOutbound(tx, s.ID, po.ID); err != nil {
			return nil, err
		}
	}
	return result, m.progress(tx, u, s.ID, f)
}

func (m module) seal(tx *gorm.DB, u *shared.AuthUser, s contract, f features, in sealInput) (contract, error) {
	if s.Sealed {
		return s, nil
	}
	if err := checkSaleApproval(tx, s); err != nil {
		return s, err
	}
	if err := verifyPrice(tx, s, f); err != nil {
		return s, err
	}
	var custom bool
	if err := tx.Raw("SELECT coalesce(to_jsonb(c)->>'contract_template_mode'='party_a_custom',false) FROM com_sales_contracts c WHERE id=?", s.ID).Scan(&custom).Error; err != nil {
		return s, err
	}
	if custom {
		return s, badRequest("请上传甲方双章合同")
	}
	now := time.Now().In(beijing)
	s.Sealed, s.SealedAt, s.SealedBy, s.SignerName = true, &now, u.ID, u.Name
	tmpl, err := sealTemplate(tx, in)
	if err != nil {
		return s, err
	}
	s.SealTemplate = tmpl.TemplateType
	if s.SealTemplate == "" {
		s.SealTemplate = tmpl.Code
	}
	s.SealCode = tmpl.SealCode
	if tmpl.ID != "" {
		s.SealedTemplateSnapshot, err = json.Marshal(tmpl)
		if err != nil {
			return s, err
		}
	}
	s.PerforationSeal = in.IncludePerforationSeal == nil || *in.IncludePerforationSeal
	s.SealedPDFKey = "commerce/seals/" + uuid.NewString() + ".pdf"
	if m.deps.MinIO == nil {
		return s, errors.New("签章文件服务不可用")
	}
	var lines []item
	if err := tx.Table("com_sales_contract_items").Where("contract_id=?", s.ID).Order("id").Find(&lines).Error; err != nil {
		return s, err
	}
	if err := validateLines(lines, s.TotalAmount); err != nil {
		return s, err
	}
	pdf := contractPDF(s, lines, tmpl)
	ctx, cancel := context.WithTimeout(tx.Statement.Context, 10*time.Second)
	defer cancel()
	if _, err := m.deps.MinIO.PutObject(ctx, "zhonganoa-files", s.SealedPDFKey, bytes.NewReader(pdf), int64(len(pdf)), minio.PutObjectOptions{ContentType: "application/pdf"}); err != nil {
		return s, err
	}
	patch := map[string]any{"sealed": true, "sealed_at": now, "sealed_by": u.ID, "signer_name": u.Name, "sealed_pdf_key": s.SealedPDFKey, "seal_template": s.SealTemplate, "perforation_seal": s.PerforationSeal}
	if tmpl.ID != "" {
		patch["seal_code"] = tmpl.SealCode
		patch["sealed_template_snapshot"] = s.SealedTemplateSnapshot
	}
	if err := tx.Table("com_sales_contracts").Where("id=?", s.ID).Updates(patch).Error; err != nil {
		return s, err
	}
	if err := UnlockMilestonesByEvent(tx, s.ID, "on_sign"); err != nil {
		return s, err
	}
	return s, m.progress(tx, u, s.ID, f)
}

func (m module) notify(ctx context.Context, event map[string]any) error {
	conn := m.deps.RabbitMQ
	if conn == nil || conn.Config.Vhost != "/zhonganoa" {
		return errors.New("催办队列不可用")
	}
	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()
	queue, err := ch.QueueDeclare("zhonganoa.commerce.urge", true, false, false, false, nil)
	if err != nil {
		return err
	}
	if err = ch.Confirm(false); err != nil {
		return err
	}
	body, err := json.Marshal(event)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, "", queue.Name, true, false, amqp.Publishing{ContentType: "application/json", DeliveryMode: amqp.Persistent, Body: body})
	if err != nil {
		return err
	}
	ok, err := confirm.WaitContext(ctx)
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("催办未确认")
	}
	return nil
}

// 清单允许催办尚未办完的并行事项，已关闭的功能和已完成的步骤均不发送。
func (s contract) reminderTarget(node string, f features) (string, bool) {
	if s.Status == "已完成" {
		return "", false
	}
	if node == s.FulfillmentNode {
		return s.OwnerName, true
	}
	if s.PendingInbound < 0 || s.PendingOutbound < 0 {
		f.purchase = false
	}
	switch node {
	case "下发采购":
		return "采购商务", f.purchase && s.LinkedPurchaseCode == ""
	case "到货入库":
		return "仓储物流", f.purchase && (s.LinkedPurchaseCode == "" || s.PendingInbound > 0)
	case "出库发运", "扫码出库":
		return "仓储物流", f.purchase && (s.LinkedPurchaseCode == "" || s.PendingOutbound > 0)
	case "交付签收":
		return "售后交付", f.delivery && s.DeliveredAt == nil
	case "专票开具":
		return "财务开票", f.finance && s.InvoicedAmount < s.TotalAmount
	case "尾款核销":
		return s.OwnerName, f.finance && s.ReceivedAmount < s.TotalAmount
	}
	return "", false
}
