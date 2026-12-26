package workflow

import (
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

type deliveryApproval struct {
	ID         string     `json:"orderId"`
	OrderNo    string     `json:"orderNo"`
	Stage      string     `gorm:"column:pmp_stage" json:"pmpStage"`
	WorkflowID string     `gorm:"column:approval_workflow_id" json:"workflowId,omitempty"`
	Status     string     `gorm:"column:approval_status" json:"approvalStatus"`
	UpdatedAt  *time.Time `gorm:"column:approval_updated_at" json:"approvalUpdatedAt,omitempty"`
}

func deliveryOrders(db *gorm.DB, deps *shared.Deps, u *shared.AuthUser) *gorm.DB {
	q := db.Table("del_pmp_orders").Where("order_type='DELIVERY'")
	if deps.Perm != nil {
		return deps.Perm.ApplyDataScope(q, u, shared.ScopeColumns{
			OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id",
			PreSalesCol: "tech_lead_id", AfterSalesCol: "tech_lead_id", CollabArrayCol: "collaborators",
		})
	}
	if u.IsAdmin {
		return q
	}
	return q.Where("owner_id=?", u.ID)
}

func (m *Module) deliveryApproval(c *gin.Context) {
	deps := m.service.deps
	if deps.Features != nil && !deps.Features.IsEnabled(c.Request.Context(), "consign.pmpDelivery") {
		finish(c, nil, errForbidden)
		return
	}
	var row deliveryApproval
	err := deliveryOrders(m.db(c), deps, shared.CurrentUser(c)).
		Select("id,order_no,pmp_stage,approval_workflow_id,approval_status,approval_updated_at").
		Take(&row, "id=?", c.Param("id")).Error
	finish(c, row, err)
}

// 交付复核只检查收尾及之前的必做项。KCP4 仍由交付模块在推进至完成前核验。
func readyForReview(q *gorm.DB, deps *shared.Deps, i *Instance) *gorm.DB {
	q = q.Where(`pmp_stage='复核' AND checklist_json @> '{
        "kickoffMeeting":true,"stakeholderNotified":true,"topoUploaded":true,
        "hldReviewed":true,"hardwareArrived":true,"envReady":true,"rackMounted":true,
        "configBaseline":true,"cutoverVerified":true,"clientTrained":true,
        "outcomeSelfCheck":true,"completionReport":true,"supportHandover":true,"acceptanceSigned":true
    }'::jsonb`)
	if deps.Features == nil || deps.Features.IsEnabled(q.Statement.Context, "sales.ironTriangle") {
		q = q.Where(`(NOT is_iron_triangle AND grade_level='标准') OR kcp_gates_json @> '{"kcp1":true,"kcp2":true,"kcp3":true}'::jsonb`)
	}
	return q.Where("(?::numeric=0 OR contract_amount=?::numeric)", i.Amount, i.Amount)
}

func startDeliveryApproval(tx *gorm.DB, deps *shared.Deps, u *shared.AuthUser, i *Instance) error {
	q := deliveryOrders(tx, deps, u).Where("id=?", i.RelatedBizID)
	if !u.IsAdmin {
		q = q.Where("(owner_id=? OR tech_lead_id=?)", u.ID, u.ID)
		if strings.Trim(i.Amount.String(), "-0.") != "" && (deps.Perm == nil || !deps.Perm.HasAction(tx.Statement.Context, u, "field", "unmaskAmount")) {
			return errForbidden
		}
	}
	var row deliveryApproval
	err := q.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id,approval_status").Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return errForbidden
	}
	if err != nil {
		return err
	}
	if row.Status == "RUNNING" || row.Status == "APPROVED" {
		return errConflict
	}
	q = tx.Table("del_pmp_orders").Where("id=?", i.RelatedBizID)
	res := readyForReview(q, deps, i).Updates(map[string]any{
		"approval_workflow_id": i.ID, "approval_status": "RUNNING", "approval_updated_at": gorm.Expr("clock_timestamp()"),
	})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return errInvalid
	}
	return nil
}

func finishDeliveryApproval(tx *gorm.DB, deps *shared.Deps, i *Instance) error {
	q := tx.Table("del_pmp_orders").Where("id=? AND order_type='DELIVERY' AND approval_workflow_id=? AND approval_status='RUNNING'", i.RelatedBizID, i.ID)
	if i.Status == "APPROVED" {
		if deps.Features != nil && !deps.Features.IsEnabled(tx.Statement.Context, "consign.pmpDelivery") {
			return errForbidden
		}
		// 终审和管理员放行都须重新核对清单，避免审批期间勾选项发生变化。
		q = readyForReview(q, deps, i)
	}
	res := q.Updates(map[string]any{"approval_status": i.Status, "approval_updated_at": gorm.Expr("clock_timestamp()")})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return errConflict
	}
	return nil
}
