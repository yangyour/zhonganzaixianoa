package commerce

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type splitLine struct {
	SalesItemID string `json:"salesItemId"`
	Qty         int    `json:"qty"`
	UnitCost    money  `json:"unitCost"`
}
type splitGroup struct {
	SupplierID string      `json:"supplierId"`
	ExpiryDate string      `json:"expiryDate"`
	Items      []splitLine `json:"items"`
}
type saleLine struct {
	ID           string      `json:"id"`
	ProductName  string      `json:"productName"`
	UnitPrice    money       `json:"unitPrice"`
	Quantity     int         `json:"qty"`
	PurchasedQty int         `json:"purchasedQty"`
	DeliveredQty int         `json:"deliveredQty"`
	LineDetails  lineDetails `gorm:"embedded" json:"-"`
}

func planPurchase(g splitGroup, byID map[string]*saleLine) (purchaseInput, error) {
	var in purchaseInput
	if len(g.Items) == 0 || strings.TrimSpace(g.SupplierID) == "" {
		return in, badRequest("请选择供应商和采购明细")
	}
	if g.ExpiryDate != "" {
		due, err := time.Parse(time.DateOnly, g.ExpiryDate)
		if err != nil || due.Year() < 1 {
			return in, badRequest("请检查付款到期日")
		}
		in.DueDate = &due
	}
	const limit money = 999999999999999999
	for _, line := range g.Items {
		s := byID[line.SalesItemID]
		if s == nil || line.Qty <= 0 || line.Qty > s.Quantity-s.PurchasedQty {
			return in, badRequest("采购数量超过合同明细可采数量")
		}
		if line.UnitCost <= 0 || line.UnitCost > (limit-in.Amount)/money(line.Qty) {
			return in, badRequest("请核对采购单价和金额")
		}
		s.PurchasedQty += line.Qty
		in.Amount += money(line.Qty) * line.UnitCost
		in.Items = append(in.Items, item{s.ProductName, line.UnitCost, line.Qty})
		if in.Brand == "" {
			in.Brand = s.LineDetails.Brand
		}
	}
	return in, nil
}

func (m module) splitPurchases(c *gin.Context) {
	if m.purchaseDenied(c) {
		response.Forbidden(c, "无权新建采购合同")
		return
	}
	var in struct {
		Groups         []splitGroup
		IdempotencyKey string
	}
	if !bind(c, &in) {
		return
	}
	u, id := shared.CurrentUser(c), c.Param("id")
	f := m.flags(c.Request.Context())
	var out json.RawMessage
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		s, err := m.lock(tx, u, id, "")
		if err != nil {
			return err
		}
		out, err = once(tx, u, id, "split", in.IdempotencyKey, in, func() (any, error) {
			if len(in.Groups) == 0 {
				return nil, badRequest("请选择采购明细")
			}
			var lines []saleLine
			if err := tx.Table("com_sales_contract_items").Where("contract_id=?", id).Order("id").Clauses(clause.Locking{Strength: "UPDATE"}).Find(&lines).Error; err != nil {
				return nil, err
			}
			var counts []struct {
				SalesItemID string
				Qty         int
			}
			if err := tx.Table("com_purchase_orders p").Joins("JOIN com_purchase_order_items l ON l.purchase_order_id=p.id").Where("p.contract_id=?", id).Select("l.sales_item_id,coalesce(sum(l.quantity) FILTER (WHERE " + activeOrder + "),0) AS qty").Group("l.sales_item_id").Scan(&counts).Error; err != nil {
				return nil, err
			}
			byID := map[string]*saleLine{}
			for i := range lines {
				byID[lines[i].ID] = &lines[i]
			}
			// 旧单没有来源行，不能将其余量当作可采购数量。
			for _, v := range counts {
				if v.Qty > 0 && byID[v.SalesItemID] == nil {
					return nil, badRequest("已有未关联明细的采购单")
				}
			}
			for _, v := range counts {
				if l := byID[v.SalesItemID]; l != nil {
					l.PurchasedQty = v.Qty
				}
			}
			orders := make([]purchase, 0, len(in.Groups))
			for _, g := range in.Groups {
				po, err := m.startSplit(tx, u, f, s, g, byID)
				if err != nil {
					return nil, err
				}
				orders = append(orders, po)
			}
			for _, l := range lines {
				if err := tx.Table("com_sales_contract_items").Where("id=?", l.ID).Update("purchased_qty", l.PurchasedQty).Error; err != nil {
					return nil, err
				}
			}
			updated, err := salesItems(tx, id, true)
			return gin.H{"createdOrders": orders, "updatedItems": updated}, err
		})
		return err
	})
	reply(c, out, err)
}

func (m module) startSplit(tx *gorm.DB, u *shared.AuthUser, f features, s contract, g splitGroup, byID map[string]*saleLine) (purchase, error) {
	var po purchase
	in, err := planPurchase(g, byID)
	if err != nil {
		return po, err
	}
	var supplier struct{ Name string }
	err = tx.Table("ast_suppliers").Select("name").Where("id=? AND status='启用'", g.SupplierID).Clauses(clause.Locking{Strength: "SHARE"}).Take(&supplier).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return po, badRequest("请选择已启用的供应商")
	}
	if err != nil {
		return po, err
	}
	in.ContractID, in.SupplierName, in.Title = s.ID, supplier.Name, s.Title+" · "+supplier.Name
	ids := make([]string, len(g.Items))
	for i, l := range g.Items {
		ids[i] = l.SalesItemID
	}
	po, err = m.createPurchase(tx, u, f, in, ids...)
	if err != nil {
		return po, err
	}
	if err = tx.Table("com_purchase_orders").Where("id=?", po.ID).Update("supplier_id", g.SupplierID).Error; err != nil {
		return po, err
	}
	raw, err := json.Marshal(gin.H{"contractId": s.ID, "linkedContractCode": s.ContractNo, "supplierId": g.SupplierID, "supplierName": supplier.Name, "expiryDate": g.ExpiryDate, "items": in.Items, "allocations": g.Items})
	if err != nil {
		return po, err
	}
	wf, err := workflow.StartInTx(tx, m.deps, u, workflow.StartRequest{TemplateCode: "wf_purchase_contract", Title: po.Title, Amount: json.Number(in.Amount.String()), FormData: raw, RelatedBizType: "purchaseContract", RelatedBizID: po.ID})
	if err != nil {
		return po, err
	}
	po.WorkflowID = wf.ID
	po.mask(true)
	return po, nil
}

func salesItems(tx *gorm.DB, id string, unmask bool) ([]json.RawMessage, error) {
	cost := ""
	if unmask {
		cost = ",'costPrice',cost_price"
	}
	return records(tx.Table("com_sales_contract_items").Where("contract_id=?", id).Order("id"), `jsonb_build_object('id',id,'brand',brand,'productLine',to_jsonb(com_sales_contract_items)->>'product_line','serviceMode',to_jsonb(com_sales_contract_items)->>'service_mode','productName',product_name,'productId',product_id,'model',model,'spec',spec,'unit',unit,'qty',quantity,'quantity',quantity,'unitPrice',unit_price,'taxRate',tax_rate,'isStrategic',is_strategic,'warrantyMonths',warranty_months,'purchasedQty',purchased_qty,'deliveredQty',delivered_qty`+cost+")")
}
