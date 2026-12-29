package commerce

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const salesWorkflow = `(SELECT w.id FROM wf_instances w WHERE w.related_biz_type='salesContract' AND w.related_biz_id=c.id ORDER BY w.created_at DESC,w.id DESC LIMIT 1) AS workflow_id`
const purchaseWorkflow = `(SELECT w.id FROM wf_instances w WHERE w.related_biz_type='purchaseContract' AND w.related_biz_id=p.id ORDER BY w.created_at DESC,w.id DESC LIMIT 1) AS workflow_id`

var errApplicant = errors.New("invalid contract applicant")
var errReplay = errors.New("conflicting start request")

type documentInput struct {
	salesInput
	ContractID, LinkedContractCode, SupplierName, Remark, Urgency, IdempotencyKey string
}

// Both the workflow drawer (qty) and contract API (quantity) submit product lines.
func (v *item) UnmarshalJSON(raw []byte) error {
	type line item
	var data struct {
		line
		Qty *int `json:"qty"`
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return err
	}
	*v = item(data.line)
	if data.Qty != nil {
		if v.Quantity != 0 && v.Quantity != *data.Qty {
			return badRequest("请检查明细数量")
		}
		v.Quantity = *data.Qty
	}
	return nil
}

func init() {
	workflow.StartContract = startFromDrawer
}

func startFromDrawer(c *gin.Context, deps *shared.Deps, r workflow.StartRequest) {
	m := module{deps}
	u := shared.CurrentUser(c)
	resource := "commerce.salesContract"
	isPurchase := r.TemplateCode == "wf_purchase_contract"
	if isPurchase {
		resource = "commerce.purchase"
	}
	if deps.Features == nil || deps.Perm == nil || !deps.Features.IsEnabled(c.Request.Context(), resource) || !deps.Perm.HasAction(c.Request.Context(), u, resource, "edit") || (isPurchase && !m.unmasked(c)) {
		response.Forbidden(c, "无权新建该合同")
		return
	}
	var in documentInput
	if json.Unmarshal(r.FormData, &in) != nil || in.Amount.Scan(r.Amount.String()) != nil || in.TotalAmount != 0 || in.ProjectID != "" || r.RelatedBizType == "" && r.RelatedBizID != "" {
		response.BadRequest(c, "请填写合同资料和金额")
		return
	}
	in.Title, in.IdempotencyKey = r.Title, r.IdempotencyKey
	if r.RelatedBizType == "project" {
		if in.LinkedProjectID != "" && in.LinkedProjectID != r.RelatedBizID {
			response.BadRequest(c, "关联项目不一致")
			return
		}
		in.LinkedProjectID = r.RelatedBizID
	}
	m.submitDocument(c, in, r.TemplateCode, r.FormData)
}

func (m module) createDocument(template string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in documentInput
		if bind(c, &in) {
			m.submitDocument(c, in, template, nil)
		}
	}
}

func (m module) submitDocument(c *gin.Context, in documentInput, template string, drawer json.RawMessage) {
	u := shared.CurrentUser(c)
	f := m.flags(c.Request.Context())
	isPurchase := template == "wf_purchase_contract"
	if key := c.GetHeader("Idempotency-Key"); key != "" {
		in.IdempotencyKey = key
	}
	if len(in.IdempotencyKey) > 256 {
		response.BadRequest(c, "提交标识过长")
		return
	}
	kind := "salesContract"
	var due *time.Time
	if isPurchase {
		if m.purchaseDenied(c) {
			response.Forbidden(c, "无权新建采购合同")
			return
		}
		if in.DueDate != "" && in.ExpiryDate != "" && in.DueDate != in.ExpiryDate {
			response.BadRequest(c, "付款到期日不一致")
			return
		}
		kind = "purchaseContract"
		in.SupplierName = strings.TrimSpace(in.SupplierName)
		if in.SupplierName == "" || (in.ContractID == "" && in.LinkedContractCode == "") {
			response.BadRequest(c, "请选择供应商和关联销售合同")
			return
		}
		if strings.TrimSpace(in.Title) == "" {
			in.Title = in.SupplierName + "采购合同"
		}
	}
	if err := in.normalize(); err != nil {
		reply(c, nil, err)
		return
	}
	if isPurchase && in.ExpiryDate != "" {
		date, err := time.Parse(time.DateOnly, in.ExpiryDate)
		if err != nil || date.Year() < 1 {
			response.BadRequest(c, "请检查付款到期日")
			return
		}
		due = &date
	}
	form := drawer
	if form == nil {
		var err error
		payload := gin.H{"customerId": in.CustomerID, "customerName": in.Customer, "linkedProjectId": in.LinkedProjectID, "brand": in.Brand,
			"businessType": in.BusinessType, "paymentTermDays": in.PaymentTermDays, "expiryDate": in.ExpiryDate, "contractId": in.ContractID,
			"linkedContractCode": in.LinkedContractCode, "supplierName": in.SupplierName, "items": in.Items, "remark": in.Remark, "urgency": in.Urgency}
		if !isPurchase && in.SalesTerms != (SalesTerms{}) {
			payload["overallDiscountPct"], payload["discountBelowPct"], payload["isAbnormal"] = in.OverallDiscountPct, in.OverallDiscountPct, in.IsAbnormal
			payload["channelId"], payload["priceApprovalNo"], payload["abnormalType"], payload["abnormalNote"] = in.ChannelID, in.PriceApprovalNo, in.AbnormalType, in.AbnormalNote
			payload["trainingFee"], payload["fundingInterest"], payload["serviceStartDate"], payload["serviceEndDate"] = in.TrainingFee, in.FundingInterest, in.ServiceStartDate, in.ServiceEndDate
			payload["lineDetails"] = in.Details
		}
		form, err = json.Marshal(payload)
		if err != nil {
			reply(c, nil, err)
			return
		}
	}
	r := workflow.StartRequest{TemplateCode: template, Title: in.Title, Amount: json.Number(in.Amount.String()), FormData: form, RelatedBizType: kind, IdempotencyKey: in.IdempotencyKey}
	var out any
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		previous, err := priorDocument(tx, u, &r)
		if err != nil {
			return err
		}
		if !previous {
			if isPurchase {
				po, err := m.createPurchase(tx, u, f, purchaseInput{DueDate: due, ContractID: in.ContractID, LinkedContractCode: in.LinkedContractCode, Title: in.Title, SupplierName: in.SupplierName, Brand: in.Brand, Amount: in.Amount, Remark: in.Remark, Items: in.Items})
				if err != nil {
					return err
				}
				r.RelatedBizID = po.ID
			} else {
				r.RelatedBizID = uuid.NewString()
				if err := m.writeSale(tx, u, r.RelatedBizID, contract{}, in.salesInput); err != nil {
					return err
				}
			}
		}
		instance, err := workflow.StartInTx(tx, m.deps, u, r)
		if err != nil {
			if previous {
				return errReplay
			}
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return badRequest("请先配置合同审批模板")
			}
			return err
		}
		rules, err := loadCommerce(tx)
		if err != nil {
			return err
		}
		if isPurchase {
			var p purchase
			if err := m.scoped(tx, u).Joins("JOIN com_purchase_orders p ON p.contract_id=c.id").Select("p.*,c.contract_no AS linked_contract_code,c.owner_name,"+purchaseWorkflow).Where("p.id=?", r.RelatedBizID).Take(&p).Error; err != nil {
				return err
			}
			p.enrich()
			p.warn(time.Now(), rules.PurchaseOverdueWarningDays)
			p.mask(m.unmasked(c))
			out = p
		} else {
			var sale contract
			if err := m.contracts(tx, u, f).Where("c.id=?", r.RelatedBizID).Take(&sale).Error; err != nil {
				return err
			}
			sale.warn(time.Now(), rules.OverdueWarningDays)
			out = sale
		}
		if drawer != nil {
			out = instance
		}
		return nil
	})
	reply(c, out, err)
}

// Acquire the workflow start lock before generating a business ID. StartInTx checks
// the complete request against the original snapshot and handles task dispatch.
func priorDocument(tx *gorm.DB, u *shared.AuthUser, r *workflow.StartRequest) (bool, error) {
	if r.IdempotencyKey == "" {
		return false, nil
	}
	actor := "user:" + strings.TrimPrefix(u.ID, "user:")
	if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "zhonganoa:wf:start:"+actor+":"+r.IdempotencyKey).Error; err != nil {
		return false, err
	}
	var prev struct{ RelatedBizID, RelatedBizType string }
	q := tx.Table("wf_approval_logs l").Joins("JOIN wf_instances w ON w.id=l.instance_id").Select("w.related_biz_id,w.related_biz_type").Where("l.actor_id=? AND l.action='start' AND l.idempotency_key=?", actor, r.IdempotencyKey).Limit(1).Find(&prev)
	if q.Error != nil || q.RowsAffected == 0 {
		return false, q.Error
	}
	if prev.RelatedBizID == "" || prev.RelatedBizType != r.RelatedBizType {
		return false, errReplay
	}
	r.RelatedBizID = prev.RelatedBizID
	return true, nil
}
