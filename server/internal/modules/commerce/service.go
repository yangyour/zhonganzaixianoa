package commerce

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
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
	return m.deps.Perm.ApplyDataScope(db.Table("com_sales_contracts AS c"), u, shared.ScopeColumns{
		OwnerCol: "c.owner_id", DeptCol: "c.dept_id", SalesCol: "c.owner_id", PreSalesCol: "c.owner_id", AfterSalesCol: "c.owner_id", CollabArrayCol: "c.collaborators"})
}

func (m module) contracts(db *gorm.DB, u *shared.AuthUser, f features) *gorm.DB {
	q := m.scoped(db, u)
	if !f.purchase {
		return q.Select("c.*")
	}
	// 单次汇总关联采购，未授权时连采购总价也不读取。
	cols := "c.*, p.linked_purchase_code, p.pending_inbound, p.pending_outbound"
	amount := ""
	if m.deps.Perm.HasAction(db.Statement.Context, u, "field", "unmaskAmount") {
		cols += ", p.purchase_amount"
		amount = ", sum(total_amount) AS purchase_amount"
	}
	return q.Select(cols).Joins(`LEFT JOIN LATERAL (
 SELECT min(order_no) AS linked_purchase_code,
 count(*) FILTER (WHERE status='待入库') AS pending_inbound,
 count(*) FILTER (WHERE status<>'已出库') AS pending_outbound` + amount + `
 FROM com_purchase_orders WHERE contract_id=c.id
 ) p ON true`)
}

func (s *contract) advance(f features) {
	i := 6
	switch {
	case s.Status == "待审批":
		i = 0
	case f.purchase && s.LinkedPurchaseCode == "":
		i = 1
	case f.purchase && s.PendingInbound > 0:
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

func (s *contract) warn(now time.Time) {
	s.Warning, s.DaysToExpiry = "", nil
	if len(s.DueDate) < 10 {
		return
	}
	s.DueDate = s.DueDate[:10]
	if s.PaymentTermDays <= 0 || s.ReceivedAmount >= s.TotalAmount {
		return
	}
	due, err := time.ParseInLocation(time.DateOnly, s.DueDate, beijing)
	if err != nil {
		return
	}
	y, m, d := now.In(beijing).Date()
	days := int(due.Sub(time.Date(y, m, d, 0, 0, 0, 0, beijing)) / (24 * time.Hour))
	s.DaysToExpiry = &days
	switch {
	case days < 0:
		s.Warning = "超期"
	case days <= 7:
		s.Warning = "7天临期"
	}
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
	if kind == "付款核销" {
		if err := tx.Table("com_purchase_orders").Select("contract_id").Where("id=?", in.PurchaseOrderID).Take(&po).Error; err != nil {
			return nil, err
		}
		in.ContractID = po.ContractID
	}
	s, err := m.lock(tx, u, in.ContractID, in.ContractNo)
	if err != nil {
		return nil, err
	}
	total, used, direction := s.TotalAmount, s.ReceivedAmount, "收款"
	table, col, key, next := "fin_receipt_verifications", "received_amount", "contract_id", "nextReceivedAmount"
	target := s.ID
	switch kind {
	case "付款核销":
		if err = tx.Table("com_purchase_orders").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND contract_id=?", in.PurchaseOrderID, s.ID).Take(&po).Error; err != nil {
			return nil, err
		}
		total, used, direction = po.TotalAmount, po.PaidAmount, "付款"
		table, col, key, next, target = "fin_payment_verifications", "paid_amount", "purchase_order_id", "nextPaidAmount", po.ID
	case "开票":
		table, col, next, used = "fin_invoices", "invoiced_amount", "nextInvoicedAmount", s.InvoicedAmount
	}
	if err = checkAmount(total, used, in.Amount, kind); err != nil {
		return nil, err
	}
	id := uuid.NewString()
	now := time.Now()
	row := map[string]any{"id": id, key: target, "amount": in.Amount, "operator_id": u.ID, "remark": in.Remark, "created_at": now}
	result := map[string]any{"docNo": id, "contractId": s.ID, "amount": in.Amount, next: used + in.Amount, "remainingAmount": total - used - in.Amount, "verifiedAt": now.In(beijing).Format("2006-01-02 15:04"), "remark": in.Remark}
	if kind == "付款核销" {
		result["purchaseOrderId"] = po.ID
	}
	if kind == "开票" {
		if in.InvoiceNo == "" {
			in.InvoiceNo = "FP-" + id
		}
		if in.InvoiceType == "" {
			in.InvoiceType = "增值税专用发票"
		}
		row["invoice_no"], row["invoice_type"] = in.InvoiceNo, in.InvoiceType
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
	if kind == "付款核销" {
		parent = "com_purchase_orders"
	}
	if err = tx.Table(parent).Where("id=?", target).Update(col, used+in.Amount).Error; err != nil {
		return nil, err
	}
	return result, m.progress(tx, u, s.ID, f)
}

func (m module) createPurchase(tx *gorm.DB, u *shared.AuthUser, f features, in purchaseInput) (purchase, error) {
	var p purchase
	s, err := m.lock(tx, u, in.ContractID, in.LinkedContractCode)
	if err != nil {
		return p, err
	}
	if s.Status == "待审批" || s.Status == "已完成" {
		return p, badRequest("当前合同不能下发采购")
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
	remain := in.Amount
	for _, line := range in.Items {
		if line.ProductName == "" || line.Quantity <= 0 || line.UnitPrice > remain/money(line.Quantity) {
			return p, badRequest("请核对采购明细和金额")
		}
		remain -= line.UnitPrice * money(line.Quantity)
	}
	if remain != 0 {
		return p, badRequest("采购明细合计与订单金额不符")
	}
	now := time.Now()
	orderNo := "ZA-CG-" + now.In(beijing).Format("20060102") + "-" + strings.ToUpper(strings.ReplaceAll(uuid.NewString(), "-", "")[:6])
	p = purchase{ID: uuid.NewString(), OrderNo: orderNo, ContractID: s.ID, Title: in.Title, SupplierName: in.SupplierName, Brand: in.Brand, TotalAmount: in.Amount, Status: "待入库", CreatedAt: now}
	if err = tx.Table("com_purchase_orders").Omit("LinkedContractCode", "OwnerName", "InboundBatches", "InboundSnCount", "OutboundBatches").Create(&p).Error; err != nil {
		return p, err
	}
	p.LinkedContractCode = s.ContractNo
	p.enrich(s.OwnerName, u.Name)
	for _, line := range in.Items {
		if err = tx.Table("com_purchase_order_items").Create(map[string]any{"id": uuid.NewString(), "purchase_order_id": p.ID, "product_name": line.ProductName, "quantity": line.Quantity, "unit_price": line.UnitPrice}).Error; err != nil {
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
	if err = q.Limit(2).Find(&orders).Error; err != nil {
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
	result := map[string]any{"warrantyYears": float64(in.WarrantyMonths) / 12, "record": map[string]any{"id": id, "code": id, "date": date, "kind": kind, "snCodes": in.SNCodes, "operator": u.Name, "remark": in.Remark}}
	status = "待出库"
	if !out {
		if in.Warehouse == "" {
			in.Warehouse = "中心仓"
		}
		row["warehouse"], result["warehouse"] = in.Warehouse, in.Warehouse
	} else {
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
		ready, err := exists(tx, "crm_customer_assets")
		if err != nil {
			return nil, err
		}
		if ready {
			for _, sn := range in.SNCodes {
				res := tx.Exec(`INSERT INTO crm_customer_assets
 (id,customer_id,customer_name,contract_no,vendor_brand,product_model,sn_code,service_start,service_end,owner_id,dept_id)
 VALUES (?,?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT (sn_code) WHERE sn_code<>'' DO UPDATE SET
 contract_no=excluded.contract_no,vendor_brand=excluded.vendor_brand,product_model=excluded.product_model,
 service_start=excluded.service_start,service_end=excluded.service_end,owner_id=excluded.owner_id,dept_id=excluded.dept_id
 WHERE crm_customer_assets.customer_id=excluded.customer_id`,
					uuid.NewString(), s.CustomerID, s.CustomerName, s.ContractNo, po.Brand, in.ProductName, sn, date, end, s.OwnerID, s.DeptID)
				if res.Error != nil {
					return nil, res.Error
				}
				if res.RowsAffected != 1 {
					return nil, badRequest("设备 SN 码已归属其他客户")
				}
				assets = append(assets, map[string]any{"snCode": sn, "customerName": s.CustomerName, "contractNo": s.ContractNo, "vendorBrand": po.Brand, "productModel": in.ProductName, "serviceStart": date, "serviceEnd": end})
			}
		}
	}
	result["syncedAssets"] = assets
	if err = tx.Table(table).Create(&row).Error; err != nil {
		return nil, err
	}
	if err = tx.Table("com_purchase_orders").Where("id=?", po.ID).Update("status", status).Error; err != nil {
		return nil, err
	}
	return result, m.progress(tx, u, s.ID, f)
}

func (m module) seal(tx *gorm.DB, u *shared.AuthUser, s contract, f features) (contract, error) {
	if s.Sealed {
		return s, nil
	}
	if s.Status == "待审批" {
		return s, badRequest("请先完成合同审批")
	}
	now := time.Now().In(beijing)
	s.Sealed, s.SealedAt, s.SealedBy, s.SignerName = true, &now, u.ID, u.Name
	s.SealedPDFKey = "commerce/seals/" + uuid.NewString() + ".html"
	if m.deps.MinIO != nil {
		var lines []item
		if err := tx.Table("com_sales_contract_items").Where("contract_id=?", s.ID).Order("id").Find(&lines).Error; err != nil {
			return s, err
		}
		var b strings.Builder
		escape := html.EscapeString
		fmt.Fprintf(&b, `<!doctype html><meta charset="utf-8"><title>销售合同</title><h1>%s</h1><p>合同编号 %s</p><p>客户 %s</p><table><tr><th>产品</th><th>数量</th><th>含税单价（元）</th></tr>`, escape(s.Title), escape(s.ContractNo), escape(s.CustomerName))
		for _, v := range lines {
			fmt.Fprintf(&b, "<tr><td>%s</td><td>%d</td><td>%s</td></tr>", escape(v.ProductName), v.Quantity, v.UnitPrice)
		}
		fmt.Fprintf(&b, "</table><p>含税合计 %s 元</p><p>账期 %d 天</p><p>电子签章 %s（%s） %s</p>", s.TotalAmount, s.PaymentTermDays, escape(u.Name), escape(u.ID), now.Format("2006-01-02 15:04"))
		ctx, cancel := context.WithTimeout(tx.Statement.Context, 10*time.Second)
		defer cancel()
		if _, err := m.deps.MinIO.PutObject(ctx, "zhonganoa-files", s.SealedPDFKey, strings.NewReader(b.String()), int64(b.Len()), minio.PutObjectOptions{ContentType: "text/html; charset=utf-8"}); err != nil {
			return s, err
		}
	}
	if err := tx.Table("com_sales_contracts").Where("id=?", s.ID).Updates(map[string]any{"sealed": true, "sealed_at": now, "sealed_by": u.ID, "signer_name": u.Name, "sealed_pdf_key": s.SealedPDFKey}).Error; err != nil {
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
