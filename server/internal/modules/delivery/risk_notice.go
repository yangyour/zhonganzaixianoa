package delivery

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

// 风险待阅独立于交付复核。待阅可能被委托或再次传阅，不能把客户、合同、
// 风险说明和应对措施复制进流程，查看详情仍须走原交付单的数据权限。
func (h handler) riskNotice(tx *gorm.DB, o *order, r risk, actor *shared.AuthUser) error {
	ctx := tx.Statement.Context
	if h.Perm == nil || h.Features == nil || !h.Features.IsEnabled(ctx, "sales.priceApproval") {
		return nil // 流程中心和「我的待阅」使用同一套餐开关。
	}
	resource, template, subject := "consign.pmpDelivery", "wf_delivery", "项目交付"
	if o.OrderType == "POC_TEST" {
		resource, template, subject = "consign.poc", "wf_test", "POC 测试"
	}
	// 019 归档的售后管理角色与当前交付管理岗只用于筛选候选人，不赋予任何权限。
	var candidates []org.User
	candidatesFor := tx.Where("id=?", o.OwnerID)
	if o.ProjectID != "" {
		candidatesFor = candidatesFor.Or("id IN (?)", tx.Table("sal_projects").Select("owner_id").Where("id=? AND customer_id=?", o.ProjectID, o.CustomerID))
	}
	if o.ContractID != "" {
		candidatesFor = candidatesFor.Or("id IN (?)", tx.Table("com_sales_contracts").Select("owner_id").Where("id=? AND customer_id=?", o.ContractID, o.CustomerID))
	}
	rules, err := loadRules(tx)
	if err != nil {
		return err
	}
	candidatesFor = candidatesFor.Or(`title IN ?
 OR jsonb_exists_any(role_ids,ARRAY['SYS251229094708954','SYS251229094723585'])
 OR id=(SELECT manager_id FROM sys_users WHERE id=? AND status='active' AND manager_id<>'')`, rules.RiskNoticeTitles, o.TechLeadID)
	if err := tx.Table("sys_users").Select("id,username,name,dept_id,dept_name,manager_id,role_ids,role_name,is_admin,is_dept_lead,data_scope").
		Where("status='active'").Where(candidatesFor).
		Order("id").Find(&candidates).Error; err != nil {
		return err
	}
	var recipients []workflow.Person
	for _, c := range candidates {
		u := &shared.AuthUser{ID: c.ID, Username: c.Username, Name: c.Name, DeptID: c.DeptID, Department: c.Department,
			ManagerID: c.ManagerID, RoleIDs: c.RoleIDs, Role: c.Role, IsAdmin: c.IsAdmin, IsDeptLead: c.IsDeptLeader, DataScope: c.DataScope}
		if !h.Perm.HasAction(ctx, u, resource, "view") || !h.Perm.HasAction(ctx, u, "workflow.unread", "view") {
			continue
		}
		var n int64
		if err := scoped(tx, h.Perm, u).Where("id=?", o.ID).Count(&n).Error; err != nil {
			return err
		}
		if n == 1 {
			recipients = append(recipients, workflow.Person{ID: u.ID, Name: u.Name})
		}
	}
	if len(recipients) == 0 {
		return nil
	}
	// CC 节点不阻塞审批，只有待阅任务，无审批动作、合同回写或外发事件。
	now := time.Now()
	label := subject + " · " + r.RiskLevel + "预警"
	instance := workflow.Instance{ID: uuid.NewString(), InstanceNo: "PMP-RISK-" + r.ID + "-" + r.RiskLevel, TemplateCode: template, TemplateName: subject + "风险传阅",
		Title: label, InitiatorID: actor.ID, InitiatorName: actor.Name, DeptName: actor.Department,
		Status: "APPROVED", CurrentNodeIndex: 2, Version: 1, Amount: "0", FormData: []byte("{}"),
		RelatedBizType: "deliveryRisk", RelatedBizID: o.ID, SLADeadline: now,
		Nodes: []workflow.Node{{Type: "SUBMIT", Label: "风险上报"}, {Type: "CC", Label: label, Assignees: recipients}, {Type: "END", Label: "已通知"}}}
	// 同一风险每个升级等级仅生成一次传阅，补充措施不重复通知。
	saved := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "instance_no"}}, DoNothing: true}).Create(&instance)
	if saved.Error != nil || saved.RowsAffected == 0 {
		return saved.Error
	}
	tasks := make([]workflow.Task, 0, len(recipients))
	for _, p := range recipients {
		tasks = append(tasks, workflow.Task{ID: uuid.NewString(), InstanceID: instance.ID, NodeIndex: 1, NodeName: label,
			AssigneeID: p.ID, AssigneeName: p.Name, TaskType: "CC", State: "PENDING", Result: "待处理", Version: 1})
	}
	if err := tx.Create(&tasks).Error; err != nil {
		return err
	}
	return tx.Create(&workflow.ApprovalLog{InstanceID: instance.ID, NodeIndex: 0, ActorID: actor.ID, ActorName: actor.Name, Action: "start"}).Error
}
