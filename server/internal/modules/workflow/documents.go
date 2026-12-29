package workflow

import (
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

// A project reference provides context only. A price approval can be bound
// only by the pricing service, which also sets the reverse workflow_id.
func bindDocument(tx *gorm.DB, u *shared.AuthUser, r *StartRequest) error {
	if r.RelatedBizType == "" && r.RelatedBizID == "" {
		return nil
	}
	if r.RelatedBizID == "" {
		return errInvalid
	}
	var q *gorm.DB
	switch r.RelatedBizType {
	case "channelChange":
		if r.TemplateCode != "wf_channel_change" {
			return errInvalid
		}
		return bindChannelChange(tx, u, r)
	case "projectLoan":
		if r.TemplateCode != "wf_project_loan" {
			return errInvalid
		}
		q = tx.Table("com_project_loans").Where("approval_status='审批中' AND workflow_id='' AND deposit_required=?", r.Amount)
	case "project":
		return nil
	case "delivery":
		if r.TemplateCode != "wf_delivery" {
			return errInvalid
		}
		// Attach the order after inserting the instance, in the same transaction.
		return nil
	case "expense":
		if r.TemplateCode != "wf_expense" {
			return errInvalid
		}
		q = tx.Table("syn_expense_accounts").Where("status='审批中' AND amount=?", r.Amount)
	case "salesContract":
		if r.TemplateCode != "wf_sales_contract" {
			return errInvalid
		}
		q = tx.Table("com_sales_contracts").Where("status IN ('待审批','审批中') AND total_amount=?", r.Amount)
	case "purchaseContract":
		if r.TemplateCode != "wf_purchase_contract" {
			return errInvalid
		}
		q = tx.Table("com_purchase_orders").Where("status IN ('待审批','审批中') AND total_amount=?", r.Amount).
			Where("contract_id IN (SELECT id FROM com_sales_contracts WHERE owner_id IN ?)", idAliases(u.ID))
	default:
		return errInvalid
	}
	if r.RelatedBizType != "purchaseContract" {
		q = q.Where("owner_id IN ?", idAliases(u.ID))
	}
	// Serialize starts on the document, then recheck for an active application.
	var doc struct{ ID string }
	err := q.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Take(&doc, "id=?", r.RelatedBizID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return errForbidden
	}
	if err != nil {
		return err
	}
	var running int64
	if err := tx.Model(&Instance{}).Where("related_biz_type=? AND related_biz_id=? AND status='RUNNING'", r.RelatedBizType, r.RelatedBizID).Count(&running).Error; err != nil {
		return err
	}
	if running != 0 {
		return errConflict
	}
	return nil
}

func (s *Service) finishDocument(tx *gorm.DB, i *Instance) error {
	// 人事办理通过档案里的申请流水关联流程，通用模板没有这条关联。
	if i.TemplateCode == "wf_probation_convert" && i.Status == "APPROVED" {
		var form struct{ EmployeeID, EffectiveDate string }
		if err := json.Unmarshal(i.FormData, &form); err != nil {
			return errInvalid
		}
		if form.EmployeeID == "" {
			return nil
		}
		if s.deps.Features != nil && !s.deps.Features.IsEnabled(tx.Statement.Context, "hr.core") {
			return errForbidden
		}
		result := tx.Exec(`UPDATE hr_employee_archives SET regular_date=?
            WHERE id=? AND status='active' AND regular_date IS NULL AND hire_date<=?
            AND EXISTS (SELECT 1 FROM hr_lifecycle_milestones
                WHERE employee_id=hr_employee_archives.id AND event='申请转正' AND detail=?)`,
			form.EffectiveDate, form.EmployeeID, form.EffectiveDate, i.InstanceNo)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return errConflict
		}
		return tx.Exec("INSERT INTO hr_lifecycle_milestones(id,employee_id,event,detail) VALUES(?,?,'试用转正',?)",
			uuid.NewString(), form.EmployeeID, i.InstanceNo).Error
	}
	// Advancing to the next approval node leaves the business document pending.
	if i.Status == "RUNNING" || i.RelatedBizID == "" || i.RelatedBizType == "project" {
		return nil
	}
	approved := i.Status == "APPROVED"
	enabled := func(key string) bool {
		return s.deps.Features == nil || s.deps.Features.IsEnabled(tx.Statement.Context, key)
	}
	var result *gorm.DB
	switch {
	case i.TemplateCode == "wf_channel_change" && i.RelatedBizType == "channelChange":
		if approved && !enabled("basics.channel") {
			return errForbidden
		}
		return finishChannelChange(tx, i)
	case i.TemplateCode == "wf_project_loan" && i.RelatedBizType == "projectLoan":
		if approved && !enabled("commerce.loan") {
			return errForbidden
		}
		status := map[string]string{"APPROVED": "已通过", "REJECTED": "已驳回", "WITHDRAWN": "草稿", "CANCELLED": "草稿"}[i.Status]
		result = tx.Table("com_project_loans").Where("id=? AND owner_id IN ? AND workflow_id=? AND approval_status='审批中' AND deposit_required=?", i.RelatedBizID, idAliases(i.InitiatorID), i.ID, i.Amount).Updates(map[string]any{"approval_status": status, "updated_at": gorm.Expr("CURRENT_TIMESTAMP")})
	case i.TemplateCode == "wf_price_approval" && i.RelatedBizType == "priceApproval":
		if approved && !enabled("sales.priceApproval") {
			return errForbidden
		}
		return finishPricing(tx, i)
	case i.TemplateCode == "wf_expense" && i.RelatedBizType == "expense":
		if approved && !enabled("synergy.expense") {
			return errForbidden
		}
		status := map[string]string{"APPROVED": "已审批", "REJECTED": "已驳回", "WITHDRAWN": "已撤回", "CANCELLED": "已撤回"}[i.Status]
		result = tx.Table("syn_expense_accounts").Where("id=? AND owner_id IN ? AND amount=? AND status='审批中'", i.RelatedBizID, idAliases(i.InitiatorID), i.Amount).Update("status", status)
	case i.TemplateCode == "wf_sales_contract" && i.RelatedBizType == "salesContract":
		if approved && !enabled("commerce.salesContract") {
			return errForbidden
		}
		fields := map[string]any{"status": "待审批", "fulfillment_node": "待审批", "progress_pct": 10}
		if approved {
			status, node, progress := "履约中", "待采购", 30
			if !enabled("commerce.purchase") {
				switch {
				case enabled("consign.pmpDelivery"):
					node, progress = "待交付", 90
				case enabled("commerce.finance"):
					node, progress = "待核销", 95
				default:
					status, node, progress = "已完成", "已完成", 100
				}
			}
			fields = map[string]any{"status": status, "fulfillment_node": node, "progress_pct": progress}
		}
		result = tx.Table("com_sales_contracts").Where("id=? AND owner_id IN ? AND total_amount=? AND status IN ('待审批','审批中')", i.RelatedBizID, idAliases(i.InitiatorID), i.Amount).Updates(fields)
	case i.TemplateCode == "wf_delivery" && i.RelatedBizType == "delivery":
		if i.Status == "RUNNING" {
			return nil
		}
		return finishDeliveryApproval(tx, s.deps, i)
	case i.TemplateCode == "wf_purchase_contract" && i.RelatedBizType == "purchaseContract":
		if approved && !enabled("commerce.purchase") {
			return errForbidden
		}
		status := "待审批"
		if approved {
			status = "待入库"
		}
		result = tx.Table("com_purchase_orders").Where("id=? AND total_amount=? AND status IN ('待审批','审批中')", i.RelatedBizID, i.Amount).
			Where("contract_id IN (SELECT id FROM com_sales_contracts WHERE owner_id IN ?)", idAliases(i.InitiatorID)).Update("status", status)
	default:
		return nil
	}
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return errConflict
	}
	if approved && i.RelatedBizType == "salesContract" && s.deps.DispatchDelivery != nil {
		return s.deps.DispatchDelivery(tx, i.RelatedBizID)
	}
	return nil
}

func finishPricing(tx *gorm.DB, i *Instance) error {
	// Match both directions and lock the project first, as in pricing creation.
	var project struct{ ID string }
	if err := tx.Table("sal_projects").Select("id").Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id=(SELECT project_id FROM sal_price_approvals WHERE id=? AND workflow_id=?)", i.RelatedBizID, i.ID).Take(&project).Error; err != nil {
		return err
	}
	status := map[string]string{"APPROVED": "approved", "REJECTED": "rejected", "WITHDRAWN": "cancelled", "CANCELLED": "cancelled"}[i.Status]
	res := tx.Table("sal_price_approvals").Where("id=? AND workflow_id=? AND status='pending' AND sales_total=?", i.RelatedBizID, i.ID, i.Amount).Update("status", status)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return errConflict
	}
	// A late decision on an older quote must never unlock the current one.
	return tx.Exec(`UPDATE sal_projects SET price_approved=?,updated_at=now()
        WHERE id=? AND ?=(SELECT id FROM sal_price_approvals WHERE project_id=? ORDER BY created_at DESC,id DESC LIMIT 1)`,
		status == "approved", project.ID, i.RelatedBizID, project.ID).Error
}

// WithdrawExpense keeps the original history when an applicant corrects or
// deletes a claim. Acquire the instance lock before the expense row as in apply.
func WithdrawExpense(tx *gorm.DB, deps *shared.Deps, u *shared.AuthUser, id string) error {
	var i Instance
	q := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("template_code='wf_expense' AND related_biz_type='expense' AND related_biz_id=? AND status='RUNNING'", id).Take(&i)
	if errors.Is(q.Error, gorm.ErrRecordNotFound) {
		return nil
	}
	if q.Error != nil {
		return q.Error
	}
	if !u.IsAdmin && !sameUserID(i.InitiatorID, u.ID) {
		return errForbidden
	}
	var task Task
	if err := tx.Where("instance_id=? AND state='PENDING' AND task_type='APPROVE'", i.ID).Take(&task).Error; err != nil {
		return err
	}
	return (&Service{deps: deps}).apply(tx, u, i.ID, task.ID, ActionRequest{Action: "withdraw", Comment: "申请人变更报销单"}, "")
}
