package delivery

import (
	"slices"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	ruleconfig "zhonganoa-server/internal/modules/analytics"
	"zhonganoa-server/internal/shared"
)

// DispatchApprovedContract 在销售合同终审回写成功后、同一事务提交前调用。
// 自动派发和人工补单都先锁合同，重复终审不会重置已经推进的交付单。
func DispatchApprovedContract(tx *gorm.DB, deps *shared.Deps, contractID string) error {
	if deps.Features == nil || !deps.Features.IsEnabled(tx.Statement.Context, "consign.pmpDelivery") {
		return nil
	}
	var c struct {
		ID, Title, OwnerID, OwnerName, DeptID, CustomerID, CustomerName, ProjectID string
		TotalAmount                                                                float64
		Collaborators                                                              []string `gorm:"serializer:json"`
	}
	if err := tx.Table("com_sales_contracts").Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id=? AND status IN ('履约中','已审批') AND fulfillment_node<>'待审批' AND delivered_at IS NULL", contractID).Take(&c).Error; err != nil {
		return err
	}
	if found, err := hasDelivery(tx, c.ID); err != nil || found {
		return err
	}
	in := OrderInput{OrderType: "DELIVERY", ContractID: c.ID, ProjectID: c.ProjectID, CustomerID: c.CustomerID, CustomerName: c.CustomerName,
		ContractAmount: c.TotalAmount, ServiceProviderType: "我司服务", Collaborators: c.Collaborators,
		HandoverSummary: map[string]string{"title": c.Title, "salesOwner": c.OwnerName}}
	if err := contractTeam(tx, &in, true); err != nil {
		return err
	}
	rules, err := loadRules(tx)
	if err != nil {
		return err
	}
	o := rules.newOrder(in, &shared.AuthUser{ID: c.OwnerID, DeptID: c.DeptID})
	return createOrder(tx, &o)
}

// 仅在持有销售合同行锁时调用。POC 测试不占用正式交付名额。
func hasDelivery(tx *gorm.DB, contractID string) (bool, error) {
	var n int64
	err := tx.Model(&order{}).Where("contract_id=? AND order_type='DELIVERY'", contractID).Count(&n).Error
	return n != 0, err
}

func createOrder(tx *gorm.DB, o *order) error {
	kind := "delivery_order"
	if o.OrderType == "POC_TEST" {
		kind = "test_order"
	}
	number, err := ruleconfig.NextBusinessNumber(tx, kind, o.OrderNo, time.Now())
	if err != nil {
		return err
	}
	o.OrderNo = number
	// 一并返回数据库按定级生成的初始预算。
	insert := tx
	if tx.Dialector.Name() == "postgres" {
		insert = tx.Clauses(clause.Returning{})
	}
	if o.ContractID == "" {
		return insert.Create(o).Error
	}
	// 关联单据直接在库内复制分位金额，避免大额合同经过浮点转换。
	amount := o.ContractAmount
	if err := insert.Omit("ContractAmount").Create(o).Error; err != nil {
		return err
	}
	o.ContractAmount = amount
	return tx.Model(o).UpdateColumn("contract_amount", tx.Table("com_sales_contracts").Select("total_amount").Where("id=?", o.ContractID)).Error
}

func contractTeam(tx *gorm.DB, in *OrderInput, assign bool) error {
	var team struct {
		IsIronTriangle                            bool
		TechLeadID, TechLeadName, PreSalesOwnerID string
	}
	// 老合同可能没有项目，以对应客户的团队兜底。禁止从其他客户的项目取人。
	if err := tx.Raw(`SELECT coalesce(p.is_iron_triangle,c.is_iron_triangle,false) AS is_iron_triangle,
 coalesce(nullif(p.pre_sales_owner_id,''),c.pre_sales_owner_id,'') AS pre_sales_owner_id,
 u.id AS tech_lead_id,u.name AS tech_lead_name
 FROM (SELECT ?::text AS customer_id) ref
 LEFT JOIN crm_customers c ON c.id=ref.customer_id
 LEFT JOIN sal_projects p ON p.id=? AND p.customer_id=ref.customer_id
 LEFT JOIN sys_users u ON u.id=coalesce(nullif(p.delivery_owner_id,''),c.delivery_owner_id) AND u.status='active'`, in.CustomerID, in.ProjectID).Scan(&team).Error; err != nil {
		return err
	}
	in.IsIronTriangle = team.IsIronTriangle
	if assign {
		in.TechLeadID, in.TechLeadName = team.TechLeadID, team.TechLeadName
		if team.TechLeadName != "" {
			in.HandoverSummary["deliveryOwner"] = team.TechLeadName
		}
		if team.PreSalesOwnerID != "" && !slices.Contains(in.Collaborators, team.PreSalesOwnerID) {
			in.Collaborators = append(in.Collaborators, team.PreSalesOwnerID)
		}
	}
	return nil
}
