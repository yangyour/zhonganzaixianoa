package commerce

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type lineDetails struct {
	ProductLine    string  `json:"productLine"`
	ServiceMode    string  `json:"serviceMode"`
	Brand          string  `json:"brand"`
	ProductID      string  `json:"productId"`
	Model          string  `json:"model"`
	Spec           string  `json:"spec"`
	Unit           string  `json:"unit"`
	CostPrice      money   `json:"costPrice"`
	TaxRate        float64 `json:"taxRate"`
	IsStrategic    bool    `json:"isStrategic"`
	WarrantyMonths int     `json:"warrantyMonths"`
}

type salesInput struct {
	SalesTerms
	FulfillmentMode, ContractTemplateMode, ClausePreset, DraftFileKey, CollectionOwnerID                                          string
	Details                                                                                                                       []lineDetails `json:"-"`
	Title, Customer, CustomerName, CustomerID, LinkedProjectID, ProjectID, Brand, BusinessType, ContractMode, ExpiryDate, DueDate string
	Amount, TotalAmount                                                                                                           money
	PaymentTermDays                                                                                                               int
	Items                                                                                                                         []item
}

// 保留原审批入口的 qty/quantity 兼容逻辑，扩展列只从同一组明细中读取。
func decodeDetails(raw []byte, in *salesInput) error {
	var extra struct{ Items []lineDetails }
	if err := json.Unmarshal(raw, &extra); err != nil {
		return err
	}
	in.Details = extra.Items
	return nil
}
func (d *documentInput) UnmarshalJSON(raw []byte) error {
	type base documentInput
	if err := json.Unmarshal(raw, (*base)(d)); err != nil {
		return err
	}
	return decodeDetails(raw, &d.salesInput)
}

func (m module) saveSale(c *gin.Context) {
	u := shared.CurrentUser(c)
	id := c.Param("id")
	f := m.flags(c.Request.Context())
	var result contract
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		old, err := m.lock(tx, u, id, "")
		if err != nil {
			return err
		}
		if old.Sealed || old.Status != "待审批" {
			return badRequest("仅可修改待审批的未签章合同")
		}
		if active, err := runningContract(tx, id); err != nil {
			return err
		} else if active {
			return badRequest("审批中的合同不能修改")
		}
		in := salesInput{SalesTerms: old.SalesTerms, Title: old.Title, Customer: old.CustomerName, CustomerID: old.CustomerID, LinkedProjectID: old.ProjectID, Brand: old.Brand, BusinessType: old.ContractMode, PaymentTermDays: old.PaymentTermDays, Amount: old.TotalAmount, ExpiryDate: old.DueDate}
		if len(in.ServiceStartDate) > 10 {
			in.ServiceStartDate = in.ServiceStartDate[:10]
		}
		if len(in.ServiceEndDate) > 10 {
			in.ServiceEndDate = in.ServiceEndDate[:10]
		}
		if len(in.ExpiryDate) > 10 {
			in.ExpiryDate = in.ExpiryDate[:10]
		}

		var raw json.RawMessage
		if c.ShouldBindJSON(&raw) != nil || json.Unmarshal(raw, &in) != nil || decodeDetails(raw, &in) != nil {
			return badRequest("请检查合同信息和金额")
		}
		if err := in.normalize(); err != nil {
			return err
		}
		if err := m.writeSale(tx, u, id, old, in); err != nil {
			return err
		}
		if err := m.contracts(tx, u, f).Where("c.id=?", id).Take(&result).Error; err != nil {
			return err
		}
		rules, err := loadCommerce(tx)
		if err != nil {
			return err
		}
		result.warn(time.Now(), rules.OverdueWarningDays)
		return nil
	})
	reply(c, result, err)
}

func (in *salesInput) normalize() error {
	if err := in.SalesTerms.normalize(); err != nil {
		return err
	}
	if in.CustomerName != "" {
		in.Customer = in.CustomerName
	}
	if in.ProjectID != "" {
		in.LinkedProjectID = in.ProjectID
	}
	if in.ContractMode != "" {
		in.BusinessType = in.ContractMode
	}
	if in.TotalAmount != 0 {
		in.Amount = in.TotalAmount
	}
	if in.DueDate != "" {
		in.ExpiryDate = in.DueDate
	}
	if in.BusinessType == "" {
		in.BusinessType = "自产"
	}
	switch in.FulfillmentMode {
	case "", "warehouse", "pure_service", "direct_ship", "software_license":
	default:
		return badRequest("请选择履约方式")
	}
	switch in.ContractTemplateMode {
	case "", "standard", "party_a_custom":
	default:
		return badRequest("请选择合同模板")
	}
	switch in.ClausePreset {
	case "", "hardware", "software", "service":
	default:
		return badRequest("请选择合同条款")
	}
	if len(in.CollectionOwnerID) > 64 || len(in.DraftFileKey) > 255 {
		return badRequest("请检查催收负责人或草稿文件")
	}
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" || in.Amount <= 0 || in.PaymentTermDays < 0 || (in.BusinessType != "自产" && in.BusinessType != "过单") {
		return badRequest("请检查合同名称、金额、账期和业务类型")
	}
	return nil
}

func (m module) writeSale(tx *gorm.DB, u *shared.AuthUser, id string, old contract, in salesInput) error {
	scope := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"}
	var party struct{ CustomerID, CustomerName string }
	if old.ID != "" && in.LinkedProjectID == old.ProjectID && in.CustomerID == old.CustomerID && in.Customer == old.CustomerName {
		party.CustomerID, party.CustomerName = old.CustomerID, old.CustomerName
	} else if in.LinkedProjectID != "" {
		q := m.deps.Perm.ApplyDataScope(tx.Table("sal_projects"), u, scope)
		if err := q.Select("customer_id,customer_name").Where("id=?", in.LinkedProjectID).Take(&party).Error; err != nil {
			return err
		}
		if in.CustomerID != "" && in.CustomerID != party.CustomerID {
			return badRequest("项目与客户不一致")
		}
	} else {
		q := m.deps.Perm.ApplyDataScope(tx.Table("crm_customers"), u, scope)
		if in.CustomerID != "" {
			q = q.Where("id=?", in.CustomerID)
		} else if strings.TrimSpace(in.Customer) != "" {
			q = q.Where("name=?", strings.TrimSpace(in.Customer))
		} else {
			return badRequest("请选择合同客户")
		}
		if err := q.Select("id AS customer_id,name AS customer_name").Take(&party).Error; err != nil {
			return err
		}
	}
	var due any
	if in.ExpiryDate != "" {
		if _, err := time.Parse(time.DateOnly, in.ExpiryDate); err != nil {
			return badRequest("请检查到期日")
		}
		due = in.ExpiryDate
	} else if in.PaymentTermDays > 0 {
		due = time.Now().In(beijing).AddDate(0, 0, in.PaymentTermDays).Format(time.DateOnly)
	}
	data := map[string]any{"title": in.Title, "project_id": in.LinkedProjectID, "customer_id": party.CustomerID, "customer_name": party.CustomerName, "brand": in.Brand, "contract_mode": in.BusinessType, "total_amount": in.Amount, "payment_term_days": in.PaymentTermDays, "due_date": due}
	if in.SalesTerms != (SalesTerms{}) {
		if err := m.bindSalesTerms(tx, u, in.SalesTerms, data); err != nil {
			return err
		}
	}
	for key, value := range map[string]string{"fulfillment_mode": in.FulfillmentMode, "contract_template_mode": in.ContractTemplateMode, "clause_preset": in.ClausePreset, "draft_file_key": in.DraftFileKey, "collection_owner_id": in.CollectionOwnerID} {
		if value != "" {
			data[key] = value
		}
	}
	if old.ID == "" {
		now := time.Now()
		number, err := NextNumber(tx, "sales_contract", now, "ZA-XS-"+now.In(beijing).Format("20060102")+"-"+strings.ToUpper(id[:8]))
		if err != nil {
			return err
		}
		data["id"], data["contract_no"] = id, number
		data["owner_id"], data["owner_name"], data["dept_id"] = u.ID, u.Name, u.DeptID
		if err := tx.Table("com_sales_contracts").Create(data).Error; err != nil {
			return err
		}
		if len(in.Items) == 0 {
			in.Items = []item{{in.Title, in.Amount, 1}}
		}
	} else {
		if ok, err := exists(tx, milestoneTable); err != nil {
			return err
		} else if ok {
			var n int64
			if err := tx.Table(milestoneTable).Where("contract_id=?", id).Count(&n).Error; err != nil {
				return err
			}
			if n > 0 {
				if in.Amount != old.TotalAmount {
					return badRequest("已有分期计划，不能修改合同金额")
				}
				delete(data, "due_date")
			}
		}
		if err := tx.Table("com_sales_contracts").Where("id=?", id).Updates(data).Error; err != nil {
			return err
		}
		if in.Items == nil && in.Amount == old.TotalAmount && in.Title == old.Title {
			return nil
		}
		if in.Items == nil {
			if err := tx.Table("com_sales_contract_items").Where("contract_id=?", id).Order("id").Find(&in.Items).Error; err != nil {
				return err
			}
			if upgraded, err := exists(tx, milestoneTable); err != nil {
				return err
			} else if upgraded {
				if err := tx.Table("com_sales_contract_items").Where("contract_id=?", id).Order("id").Find(&in.Details).Error; err != nil {
					return err
				}
			}
			if len(in.Items) == 1 && in.Items[0].Quantity == 1 {
				in.Items[0].UnitPrice = in.Amount
				if in.Items[0].ProductName == old.Title {
					in.Items[0].ProductName = in.Title
				}
			}
		}
	}
	if err := validateLines(in.Items, in.Amount); err != nil {
		return err
	}
	if err := tx.Exec("DELETE FROM com_sales_contract_items WHERE contract_id=?", id).Error; err != nil {
		return err
	}
	for i, line := range in.Items {
		row := map[string]any{"id": uuid.NewString(), "contract_id": id, "product_name": line.ProductName, "quantity": line.Quantity, "unit_price": line.UnitPrice}
		if i < len(in.Details) && in.Details[i] != (lineDetails{}) {
			d := in.Details[i]
			if d.TaxRate < 0 || d.TaxRate > 100 || d.WarrantyMonths < 0 {
				return badRequest("请检查税率和维保期限")
			}
			if d.ProductLine != "" || d.ServiceMode != "" {
				row["product_line"], row["service_mode"] = d.ProductLine, d.ServiceMode
			}
			row["brand"], row["product_id"], row["model"], row["spec"], row["unit"] = d.Brand, d.ProductID, d.Model, d.Spec, d.Unit
			row["cost_price"], row["tax_rate"], row["is_strategic"], row["warranty_months"] = d.CostPrice, d.TaxRate, d.IsStrategic, d.WarrantyMonths
		}
		if err := tx.Table("com_sales_contract_items").Create(row).Error; err != nil {
			return err
		}
	}
	return nil
}

func validateLines(lines []item, total money) error {
	for _, line := range lines {
		if strings.TrimSpace(line.ProductName) == "" || line.Quantity <= 0 || line.UnitPrice > total/money(line.Quantity) {
			return badRequest("请核对商品明细和金额")
		}
		total -= line.UnitPrice * money(line.Quantity)
	}
	if total != 0 {
		return badRequest("明细合计与单据金额不符")
	}
	return nil
}

func (m module) addReturn(c *gin.Context) {
	var in struct {
		ContractID, PurchaseOrderID, Kind, Remark string
		ProductName, Reason                       string
		Quantity                                  int
		RefundAmount                              *money
		SNCodes                                   []string
		Amount                                    money
	}
	if !bind(c, &in) {
		return
	}
	if strings.Contains(c.FullPath(), "/purchase-orders/") {
		in.PurchaseOrderID = c.Param("id")
	} else if c.Param("id") != "" {
		in.ContractID = c.Param("id")
		if in.PurchaseOrderID != "" {
			response.BadRequest(c, "请选择销售退还")
			return
		}
	}
	if in.RefundAmount != nil {
		in.ProductName = strings.TrimSpace(in.ProductName)
		in.Reason = strings.TrimSpace(in.Reason)
		if in.PurchaseOrderID != "" || in.Quantity <= 0 || in.ProductName == "" || in.Reason == "" || len(in.SNCodes) > in.Quantity || in.Amount != 0 && in.Amount != *in.RefundAmount {
			response.BadRequest(c, "请检查退货商品、数量和金额")
			return
		}
		in.Amount, in.Remark = *in.RefundAmount, in.Reason
	}
	var result gin.H
	if in.Kind == "" {
		in.Kind = "销售退还"
		if in.PurchaseOrderID != "" {
			in.Kind = "采购退款"
		}
	}
	if (in.Kind != "销售退还" && in.Kind != "采购退款") || (in.Kind == "采购退款") != (in.PurchaseOrderID != "") {
		response.BadRequest(c, "请核对退还类型和关联单据")
		return
	}
	if in.PurchaseOrderID != "" && !m.unmasked(c) {
		response.Forbidden(c, "无采购退款权限")
		return
	}
	id := uuid.NewString()
	u := shared.CurrentUser(c)
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if in.PurchaseOrderID != "" {
			var p purchase
			if err := tx.Table("com_purchase_orders").Select("contract_id").Where("id=?", in.PurchaseOrderID).Take(&p).Error; err != nil {
				return err
			}
			if in.ContractID != "" && in.ContractID != p.ContractID {
				return badRequest("单据不匹配")
			}
			in.ContractID = p.ContractID
		}
		s, err := m.lock(tx, u, in.ContractID, "")
		if err != nil {
			return err
		}
		if err := checkSaleApproval(tx, s); err != nil {
			return err
		}
		total := s.TotalAmount
		row := map[string]any{"id": id, "contract_id": s.ID, "amount": in.Amount, "kind": in.Kind, "remark": in.Remark, "operator_id": u.ID}
		q := tx.Table("com_contract_returns").Where("contract_id=? AND kind=?", s.ID, in.Kind)
		if in.PurchaseOrderID != "" {
			var po purchase
			if err := tx.Table("com_purchase_orders").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND contract_id=?", in.PurchaseOrderID, s.ID).Take(&po).Error; err != nil {
				return err
			}
			if !po.approved() {
				return badRequest("请先完成采购审批")
			}
			row["purchase_order_id"] = po.ID
			total = po.TotalAmount
			q = q.Where("purchase_order_id=?", po.ID)
		}
		var used money
		if err = q.Select("coalesce(sum(amount),0)::text").Row().Scan(&used); err != nil {
			return err
		}
		if err = checkAmount(total, used, in.Amount, in.Kind); err != nil {
			return err
		}
		if in.RefundAmount != nil {
			codes, err := cleanSerials(in.SNCodes)
			if err != nil {
				return err
			}
			var qty int
			if err = tx.Table("com_sales_contract_items").Select("coalesce(sum(quantity),0)").Where("contract_id=? AND product_name=?", s.ID, in.ProductName).Row().Scan(&qty); err != nil {
				return err
			}
			if qty == 0 && in.ProductName == s.Title {
				var names []string
				if err = tx.Table("com_sales_contract_items").Where("contract_id=?", s.ID).Distinct("product_name").Pluck("product_name", &names).Error; err != nil {
					return err
				}
				if len(names) == 1 {
					in.ProductName = names[0]
					if err = tx.Table("com_sales_contract_items").Select("coalesce(sum(quantity),0)").Where("contract_id=?", s.ID).Row().Scan(&qty); err != nil {
						return err
					}
				}
			}
			var returned int
			if err = tx.Table("com_contract_returns").Where("contract_id=? AND kind='销售退还' AND product_name=?", s.ID, in.ProductName).Select("coalesce(sum(quantity),0)").Row().Scan(&returned); err != nil {
				return err
			}
			if in.Quantity > qty-returned {
				return badRequest("请核对合同商品与可退数量")
			}
			if len(codes) > 0 {
				var dup int64
				if err = tx.Table("com_contract_returns").Where("contract_id=? AND kind='销售退还' AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(sn_codes) AS sn WHERE sn IN ?)", s.ID, codes).Count(&dup).Error; err != nil {
					return err
				}
				if dup > 0 {
					return badRequest("该设备已登记退还")
				}
			}
			raw, err := json.Marshal(codes)
			if err != nil {
				return err
			}
			now := time.Now()
			row["product_name"], row["quantity"], row["sn_codes"], row["operator_name"], row["created_at"] = in.ProductName, in.Quantity, string(raw), u.Name, now
			result = salesReturn{ID: id, ContractID: s.ID, ProductName: in.ProductName, Quantity: in.Quantity, Amount: in.Amount, SNCodes: raw, Remark: in.Remark, OperatorID: u.ID, OperatorName: u.Name, CreatedAt: now}.view(s)
		}
		return tx.Table("com_contract_returns").Create(row).Error
	})
	if result != nil {
		reply(c, result, err)
		return
	}
	reply(c, gin.H{"id": id, "code": id, "kind": "return", "type": in.Kind, "amount": in.Amount, "remark": in.Remark, "operator": u.Name, "date": time.Now().In(beijing).Format(time.DateOnly)}, err)
}
