package methodology

import (
	"encoding/json"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// 合同发起与确认赢单是两个动作。商务模块负责合同、明细、审批和幂等，
// 项目在终审、签章和最终校验完成前仍留在“项目中标”。
func (s service) startSalesContract(c *gin.Context) {
	var in struct {
		Title, BusinessType, IdempotencyKey string
		Amount                              json.Number
		PaymentTermDays                     *int
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Title) == "" || (in.BusinessType != "自产" && in.BusinessType != "过单") ||
		in.PaymentTermDays == nil || *in.PaymentTermDays < 0 || !amountPattern.MatchString(in.Amount.String()) || decimal(in.Amount).Sign() <= 0 {
		response.BadRequest(c, "请填写合同名称、业务类型、金额和账期")
		return
	}
	if workflow.StartContract == nil {
		response.ServerError(c, "合同服务不可用")
		return
	}
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	id := c.Param("id")
	var form json.RawMessage
	err := s.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, err := s.lockProject(tx, u, id)
		if err != nil {
			return err
		}
		if _, err = s.ready(ctx, tx, &p, "3-3", "合同签约"); err != nil {
			return err
		}
		var customerCount int64
		customers := s.deps.Perm.ApplyDataScope(tx.Table("crm_customers"), u, shared.ScopeColumns{
			OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
		})
		if err := customers.Where("id=? AND name=?", p.CustomerID, p.CustomerName).Count(&customerCount).Error; err != nil {
			return err
		}
		if customerCount != 1 || strings.TrimSpace(p.CustomerName) == "" {
			return invalid("请先关联项目客户")
		}
		if decimal(in.Amount).Cmp(decimal(p.ExpectedAmount)) != 0 {
			return invalid("合同金额与项目不一致，请核对报价")
		}
		// 只把对客明细交给商务，不接受请求覆盖客户、数量、单价或成本。
		var items []struct {
			ProductName string      `json:"productName"`
			Quantity    int         `json:"quantity"`
			UnitPrice   json.Number `json:"unitPrice"`
			VendorBrand string      `json:"-"`
		}
		if err = tx.Table("sal_project_products").Select("coalesce(nullif(product_name,''),product_model) AS product_name,quantity,CASE WHEN is_gift THEN 0 ELSE unit_price END AS unit_price,vendor_brand").Where("project_id=?", id).Order("line_no,id").Find(&items).Error; err != nil {
			return err
		}
		if len(items) == 0 {
			return invalid("请先补全项目产品明细")
		}
		form, err = json.Marshal(gin.H{"linkedProjectId": id, "customerId": p.CustomerID, "customerName": p.CustomerName, "brand": items[0].VendorBrand, "items": items, "businessType": in.BusinessType, "paymentTermDays": *in.PaymentTermDays})
		return err
	})
	if err != nil {
		reply(c, nil, err)
		return
	}
	key := strings.TrimSpace(in.IdempotencyKey)
	if key == "" {
		key = "sales-contract:" + id
	}
	workflow.StartContract(c, s.deps, workflow.StartRequest{TemplateCode: "wf_sales_contract", Title: strings.TrimSpace(in.Title), Amount: in.Amount, RelatedBizType: "project", RelatedBizID: id, FormData: form, IdempotencyKey: key})
}

// 只读取已签章的不可编辑合同，避免与商务签章的“先合同、后项目”锁序相反。
func (s service) signedContract(tx *gorm.DB, u *shared.AuthUser, p project, id string) (string, error) {
	// 项目已按当前账号的范围加锁。签约核验与合同读取分开，隐藏合同只参与唯一性判断。
	visible := s.deps.Perm.ApplyDataScope(tx.Table("com_sales_contracts AS v"), u, shared.ScopeColumns{
		OwnerCol: "v.owner_id", DeptCol: "v.dept_id", SalesCol: "v.owner_id", PreSalesCol: "v.owner_id", AfterSalesCol: "v.owner_id", CollabArrayCol: "v.collaborators",
	}).Select("v.id")
	q := tx.Table("com_sales_contracts AS c").Joins("LEFT JOIN (?) AS visible ON visible.id=c.id", visible).Where(`c.project_id=? AND c.customer_id=? AND c.customer_id<>'' AND c.customer_name=?
        AND EXISTS (SELECT 1 FROM crm_customers customer WHERE customer.id=c.customer_id AND customer.name=c.customer_name)
        AND c.total_amount=?::numeric
        AND c.sealed AND c.sealed_at IS NOT NULL AND c.sealed_pdf_key<>''
        AND c.status IN ('履约中','已审批','已完成') AND c.fulfillment_node<>'待审批'
        AND (SELECT w.status='APPROVED' AND w.amount=c.total_amount FROM wf_instances w
            WHERE w.template_code='wf_sales_contract' AND w.related_biz_type='salesContract' AND w.related_biz_id=c.id
            ORDER BY w.created_at DESC,w.id DESC LIMIT 1)`, p.ID, p.CustomerID, p.CustomerName, p.ExpectedAmount)
	// 只有项目负责人可在不指定合同编号时确认代办合同。显式指定和其他账号仍受合同权限限制。
	if id != "" {
		q = q.Where("visible.id=?", id)
	} else if u.ID != p.OwnerID {
		q = q.Where("visible.id IS NOT NULL")
	}
	var matches []struct{ ID string }
	if err := q.Select("coalesce(visible.id,'') AS id").Limit(2).Find(&matches).Error; err != nil {
		return "", err
	}
	if len(matches) == 0 {
		return "", invalid("请核对项目客户和金额，并完成销售合同审批与签章")
	}
	if len(matches) > 1 {
		if matches[0].ID == "" || matches[1].ID == "" {
			return "", invalid("请联系商务核对项目关联的销售合同")
		}
		return "", invalid("请指定已签章的销售合同")
	}
	return matches[0].ID, nil
}
