package commerce

import (
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type SalesTerms struct {
	ChannelID          string   `json:"channelId"`
	ChannelName        string   `json:"channelName"`
	ChannelCategory    string   `json:"channelCategory"`
	OverallDiscountPct *float64 `json:"overallDiscountPct,omitempty"`
	PriceApprovalNo    string   `json:"priceApprovalNo"`
	IsAbnormal         bool     `json:"isAbnormal"`
	AbnormalType       string   `json:"abnormalType"`
	AbnormalNote       string   `json:"abnormalNote"`
	TrainingFee        money    `json:"trainingFee"`
	FundingInterest    money    `json:"fundingInterest"`
	ServiceStartDate   string   `json:"serviceStartDate"`
	ServiceEndDate     string   `json:"serviceEndDate"`
}

func (t *SalesTerms) normalize() error {
	if t.OverallDiscountPct != nil {
		if *t.OverallDiscountPct < 0 || *t.OverallDiscountPct > 100 {
			return badRequest("请检查综合折扣")
		}
		if *t.OverallDiscountPct < 70 {
			t.IsAbnormal = true
			t.AbnormalType = "超低折扣特批"
		}
	}
	if t.ServiceStartDate != "" && !validDay(t.ServiceStartDate) || t.ServiceEndDate != "" && (!validDay(t.ServiceEndDate) || t.ServiceStartDate > t.ServiceEndDate) {
		return badRequest("请检查服务起止日期")
	}
	return nil
}

func (m module) bindSalesTerms(tx *gorm.DB, u *shared.AuthUser, t SalesTerms, data map[string]any) error {
	if t.ChannelID != "" {
		if !m.deps.Features.IsEnabled(tx.Statement.Context, "basics.channel") {
			return badRequest("未开通渠道业务")
		}
		var partner struct{ Name, Level string }
		q := m.deps.Perm.ApplyDataScope(tx.Table("chn_partners"), u, shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators"})
		if err := q.Select("name,level").Where("id=?", t.ChannelID).Take(&partner).Error; err != nil {
			return err
		}
		data["channel_id"], data["channel_name"], data["channel_category"] = t.ChannelID, partner.Name, partner.Level
	}
	if t.OverallDiscountPct != nil {
		data["overall_discount_pct"] = *t.OverallDiscountPct
	}
	data["price_approval_no"], data["is_abnormal"], data["abnormal_type"], data["abnormal_note"] = t.PriceApprovalNo, t.IsAbnormal, t.AbnormalType, t.AbnormalNote
	data["training_fee"], data["funding_interest"] = t.TrainingFee, t.FundingInterest
	for col, v := range map[string]string{"service_start_date": t.ServiceStartDate, "service_end_date": t.ServiceEndDate} {
		if v == "" {
			data[col] = nil
		} else {
			data[col] = v
		}
	}
	return nil
}

func (m module) reviewSale(c *gin.Context) {
	var in struct{ ContractID, Decision, MajorCategory, DetailReason, Comment string }
	if !bind(c, &in) {
		return
	}
	id := c.Param("id")
	if in.ContractID != "" && in.ContractID != id || in.Decision != "approve" && in.Decision != "reject" {
		response.BadRequest(c, "请检查合同与审核操作")
		return
	}
	if in.Decision == "reject" {
		if !slices.Contains([]string{"厂家原因", "商务原因", "渠道原因"}, in.MajorCategory) || !slices.Contains([]string{"税率修改", "渠道更改", "价格调整", "项目类型", "服务类型", "业务归属", "基础信息", "付款方式", "服务时间"}, in.DetailReason) ||
			!m.deps.Features.IsEnabled(c.Request.Context(), "basics.channel") && (in.MajorCategory == "渠道原因" || in.DetailReason == "渠道更改") {
			response.BadRequest(c, "请选择驳回归属和细项")
			return
		}
		if strings.TrimSpace(in.Comment) == "" {
			in.Comment = in.MajorCategory + " · " + in.DetailReason
		}
	}
	now := time.Now()
	out := gin.H{"contractId": id, "decision": in.Decision, "reviewedAt": formatDateTime(&now)}
	u := shared.CurrentUser(c)
	var event string
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var s contract
		if err := m.scoped(tx, u).Where("c.id=?", id).Take(&s).Error; err != nil {
			return err
		}
		var err error
		event, err = workflow.ReviewCommerceTask(tx, m.deps, u, "salesContract", id, in.Decision, in.Comment)
		if err != nil {
			return err
		}
		fields := map[string]any{"commerce_handler_id": u.ID, "commerce_handler_name": u.Name}
		if in.Decision == "reject" {
			rejection := salesRejection{ID: uuid.NewString(), ContractID: id, MajorCategory: in.MajorCategory, DetailReason: in.DetailReason, Comment: in.Comment, ReviewerID: u.ID, ReviewerName: u.Name, CreatedAt: now}
			if err = tx.Table("com_contract_rejections").Create(&rejection).Error; err != nil {
				return err
			}
			out["rejectionLog"] = rejection.view(s)
			fields["is_abnormal"], fields["abnormal_type"], fields["abnormal_note"] = true, in.MajorCategory+"·"+in.DetailReason, in.Comment
		}
		if err = tx.Table("com_sales_contracts").Where("id=?", id).Updates(fields).Error; err != nil {
			return err
		}
		f := m.flags(c.Request.Context())
		var current contract
		if err = m.contracts(tx, u, f).Where("c.id=?", id).Take(&current).Error; err != nil {
			return err
		}
		current.advance(f)
		out["nextStageNode"] = current.FulfillmentNode
		return nil
	})
	if err == nil {
		workflow.PublishReview(m.deps, event)
	}
	reply(c, out, err)
}

type salesRejection struct {
	ID, ContractID, MajorCategory, DetailReason, Comment, ReviewerID, ReviewerName string
	CreatedAt                                                                      time.Time
}

func (r salesRejection) view(s contract) gin.H {
	return gin.H{"id": r.ID, "contractId": s.ID, "contractCode": s.ContractNo, "contractTitle": s.Title, "channelName": s.ChannelName, "customer": s.CustomerName, "majorCategory": r.MajorCategory, "detailReason": r.DetailReason, "comment": r.Comment, "reviewerId": r.ReviewerID, "reviewerName": r.ReviewerName, "createdAt": formatDateTime(&r.CreatedAt)}
}

type salesReturn struct {
	ID, ContractID, ProductName, Remark, OperatorID, OperatorName string
	Quantity                                                      int
	Amount                                                        money
	SNCodes                                                       json.RawMessage `gorm:"column:sn_codes;type:jsonb"`
	CreatedAt                                                     time.Time
}

func (r salesReturn) view(s contract) gin.H {
	return gin.H{"id": r.ID, "returnNo": "XSTH-" + r.ID, "contractId": s.ID, "contractCode": s.ContractNo, "productName": r.ProductName, "quantity": r.Quantity, "refundAmount": r.Amount, "snCodes": r.SNCodes, "reason": r.Remark, "status": "已登记", "operatorId": r.OperatorID, "operatorName": r.OperatorName, "createdAt": formatDateTime(&r.CreatedAt)}
}

func (m module) salesReturns(c *gin.Context) {
	var s contract
	if err := m.scoped(m.db(c), shared.CurrentUser(c)).Where("c.id=?", c.Param("id")).Take(&s).Error; err != nil {
		reply(c, nil, err)
		return
	}
	var rows []salesReturn
	err := m.db(c).Table("com_contract_returns").Where("contract_id=? AND kind='销售退还'", s.ID).Order("created_at DESC,id").Find(&rows).Error
	out := []gin.H{}
	for _, row := range rows {
		out = append(out, row.view(s))
	}
	reply(c, out, err)
}

func (m module) contractItemList(c *gin.Context, rows []contract) {
	lookup := map[string]contract{}
	ids := make([]string, 0, len(rows))
	for _, row := range rows {
		lookup[row.ID] = row
		ids = append(ids, row.ID)
	}
	var lines []struct {
		ID, ContractID, Brand, ProductName, ProductLine, Model, ServiceMode string
		Quantity                                                            int
		UnitPrice                                                           money
		TaxRate                                                             float64
	}
	err := m.db(c).Table("com_sales_contract_items").Where("contract_id IN ?", ids).Order("contract_id,id").Find(&lines).Error
	out := []gin.H{}
	for _, l := range lines {
		s := lookup[l.ContractID]
		if l.Brand == "" {
			l.Brand = s.Brand
		}
		if !hasKeyword(c, s.ContractNo, s.Title, s.ChannelName, s.CustomerName, l.Brand, l.ProductLine, l.ProductName, l.Model) {
			continue
		}
		out = append(out, gin.H{"id": l.ID, "contractId": s.ID, "contractCode": s.ContractNo, "contractTitle": s.Title, "channelId": s.ChannelID, "channelName": s.ChannelName, "channelCategory": s.ChannelCategory, "customer": s.CustomerName, "owner": s.OwnerName, "brand": l.Brand, "productLine": l.ProductLine, "productName": l.ProductName, "productModel": l.Model, "quantity": l.Quantity, "unitPrice": l.UnitPrice, "totalAmount": l.UnitPrice * money(l.Quantity), "taxRate": l.TaxRate, "serviceMode": l.ServiceMode, "overallDiscountPct": s.OverallDiscountPct, "isAbnormal": s.IsAbnormal, "stageNode": s.FulfillmentNode, "date": formatDateOnly(s.CreatedAt)})
	}
	reply(c, gin.H{"items": out}, err)
}

func (m module) changeAddress(c *gin.Context) {
	var in struct{ Address string }
	if !bind(c, &in) {
		return
	}
	address := strings.TrimSpace(in.Address)
	if address == "" {
		response.BadRequest(c, "请填写收货地址")
		return
	}
	u := shared.CurrentUser(c)
	id := c.Param("id")
	change := uuid.NewString()
	record := gin.H{"id": change, "kind": "address", "code": "ADDR-" + strings.ToUpper(change[:8]), "address": address, "operator": u.Name, "operatorId": u.ID, "date": formatDateOnly(time.Now()), "remark": "收货地址变更为：" + address}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if _, err := m.lock(tx, u, id, ""); err != nil {
			return err
		}
		f := m.flags(c.Request.Context())
		var s contract
		if err := m.contracts(tx, u, f).Where("c.id=?", id).Take(&s).Error; err != nil {
			return err
		}
		s.advance(f)
		if s.FulfillmentNode != "待审批" && s.FulfillmentNode != "待采购" || s.LinkedPurchaseCode != "" {
			return badRequest("已进入采购，无法修改收货地址")
		}
		raw, err := json.Marshal([]gin.H{record})
		if err != nil {
			return err
		}
		return tx.Table("com_sales_contracts").Where("id=?", id).Update("address_records", gorm.Expr("?::jsonb || address_records", string(raw))).Error
	})
	reply(c, record, err)
}
