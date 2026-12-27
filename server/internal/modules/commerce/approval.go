package commerce

import (
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

func (s contract) approved() bool {
	switch s.Status {
	case "履约中", "已审批", "已完成":
		return true
	}
	return false
}

func (p purchase) approved() bool {
	switch p.Status {
	case "待入库", "部分入库", "已入库", "待出库", "已出库", "已完成":
		return true
	}
	return false
}

// Workflow starts take the same document lock. Never edit a document after its snapshot is submitted.
func runningContract(tx *gorm.DB, id string) (bool, error) {
	var n int64
	err := tx.Table("wf_instances").Where("related_biz_type='salesContract' AND related_biz_id=? AND status='RUNNING'", id).Count(&n).Error
	return n != 0, err
}

// Legacy contracts have no workflow. If a document was submitted, its most recent approval must cover the actual total.
func checkSaleApproval(tx *gorm.DB, s contract) error {
	if !s.approved() || s.FulfillmentNode == "待审批" {
		return badRequest("请先完成合同审批")
	}
	var latest struct {
		Status string
		Amount money
	}
	q := tx.Table("wf_instances").Select("status,amount").Where("template_code='wf_sales_contract' AND related_biz_type='salesContract' AND related_biz_id=?", s.ID).Order("created_at DESC,id DESC").Limit(1).Find(&latest)
	if q.Error != nil {
		return q.Error
	}
	if q.RowsAffected > 0 && (latest.Status != "APPROVED" || latest.Amount != s.TotalAmount) {
		return badRequest("请先完成当前合同金额的审批")
	}
	return nil
}

// Match the pricing module's reverse workflow binding. A missing or mismatched workflow cannot approve a quote.
func priceQuery(tx *gorm.DB, project string) *gorm.DB {
	return tx.Table("sal_price_approvals AS a").Joins("LEFT JOIN wf_instances w ON w.id=a.workflow_id AND w.related_biz_id=a.id AND w.amount=a.sales_total AND w.template_code='wf_price_approval'").
		Where("a.project_id=?", project).Order("a.created_at DESC,a.id DESC")
}

const priceStatus = `CASE WHEN a.workflow_id IS NULL THEN a.status WHEN w.status='APPROVED' THEN 'approved'
 WHEN w.status='REJECTED' THEN 'rejected' WHEN w.status IN ('WITHDRAWN','CANCELLED') THEN 'cancelled' ELSE 'pending' END`

func verifyPrice(tx *gorm.DB, s contract, f features) error {
	if !f.price || s.ProjectID == "" {
		return nil
	}
	// Serialize with quote creation and final review. Imported contracts can predate their project records.
	var project struct{ ID string }
	if err := tx.Table("sal_projects").Select("id").Where("id=?", s.ProjectID).Clauses(clause.Locking{Strength: "UPDATE"}).Limit(1).Find(&project).Error; err != nil {
		return err
	}
	var latest struct {
		Required bool
		Status   string
	}
	if err := priceQuery(tx, s.ProjectID).Select("a.below_redline OR a.is_special AS required," + priceStatus + " AS status").Limit(1).Find(&latest).Error; err != nil {
		return err
	}
	if (latest.Required || latest.Status == "rejected") && latest.Status != "approved" {
		return badRequest("请先完成价格审批")
	}
	return nil
}

var ErrDeliveryApproval = errors.New("请先完成合同审批")
var ErrDeliveryStock = errors.New("请先完成采购出库")

// 旧采购单在驳回或撤回后仍可能保留待审批状态，按最近一次审批结果识别失效单据。
const purchaseReview = "(SELECT w.status FROM wf_instances w WHERE w.template_code='wf_purchase_contract' AND w.related_biz_type='purchaseContract' AND w.related_biz_id=p.id ORDER BY w.created_at DESC,w.id DESC LIMIT 1)"
const activeOrder = "p.status NOT IN ('已驳回','已撤回','已作废') AND COALESCE(" + purchaseReview + ",'') NOT IN ('REJECTED','CANCELLED','WITHDRAWN')"
const reviewedStatus = "CASE " + purchaseReview + " WHEN 'REJECTED' THEN '已驳回' WHEN 'WITHDRAWN' THEN '已撤回' WHEN 'CANCELLED' THEN '已撤回' ELSE p.status END"

// CompleteDelivery is called inside the scoped PMP transaction. Use the same lock and stage calculation as stock and finance.
func CompleteDelivery(tx *gorm.DB, deps *shared.Deps, id, customer string) error {
	var s contract
	err := tx.Table("com_sales_contracts").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND customer_id=?", id, customer).Take(&s).Error
	if err != nil {
		return err
	}
	if !s.approved() {
		return ErrDeliveryApproval
	}
	if s.DeliveredAt != nil {
		// 授权交付会先写入交付时间，后续终验仍需解锁验收款。
		return UnlockMilestonesByEvent(tx, id, "on_pmp_final")
	}
	f := module{deps}.flags(tx.Statement.Context)
	mode, err := saleMode(tx, id)
	if err != nil {
		return err
	}
	if f.purchase && mode != "pure_service" && mode != "software_license" {
		var counts struct {
			Code    string
			Pending int64
		}
		orders := tx.Table("com_purchase_orders AS p")
		// 兼容未接入审批模块的交付库，此时只能依据采购单本身的状态核验。
		hasWorkflow, err := exists(tx, "wf_instances")
		if err != nil {
			return err
		}
		if hasWorkflow {
			orders = orders.Where(activeOrder)
		}
		if err := orders.Select("min(order_no) AS code,count(*) FILTER(WHERE status NOT IN ('已出库','已完成')) AS pending").Where("contract_id=?", id).Scan(&counts).Error; err != nil {
			return err
		}
		if counts.Code == "" || counts.Pending > 0 {
			return ErrDeliveryStock
		}
		s.LinkedPurchaseCode = counts.Code
	}
	now := time.Now()
	s.DeliveredAt = &now
	s.advanceMode(f, mode)
	if err := tx.Table("com_sales_contracts").Where("id=?", id).Updates(map[string]any{"delivered_at": now, "fulfillment_node": s.FulfillmentNode, "progress_pct": s.ProgressPct, "status": s.Status}).Error; err != nil {
		return err
	}
	return UnlockMilestonesByEvent(tx, id, "on_pmp_final")
}
