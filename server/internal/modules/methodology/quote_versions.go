package methodology

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

type equipmentLine struct {
	ID               string      `json:"id"`
	Brand            string      `json:"brand"`
	ProductName      string      `json:"productName"`
	InvoiceName      string      `json:"invoiceName"`
	Model            string      `json:"model"`
	Spec             string      `json:"spec"`
	Unit             string      `json:"unit"`
	Qty              int         `json:"qty"`
	OwnQty           int         `json:"ownQty,omitempty"`
	UnitPrice        json.Number `json:"unitPrice"`
	CostPrice        json.Number `json:"costPrice,omitempty"`
	ListPrice        json.Number `json:"listPrice,omitempty"`
	TaxRate          json.Number `json:"taxRate"`
	IsGift           bool        `json:"isGift,omitempty"`
	IsStrategic      bool        `json:"isStrategic"`
	ServiceType      string      `json:"serviceType,omitempty"`
	ServiceYears     int         `json:"serviceYears,omitempty"`
	ServiceStartDate string      `json:"serviceStartDate,omitempty"`
	ServiceEndDate   string      `json:"serviceEndDate,omitempty"`
	SNCode           string      `json:"snCode,omitempty"`
	GatewayID        string      `json:"gatewayId,omitempty"`
}

type quoteVersion struct {
	ID               string          `json:"id"`
	ProjectID        string          `json:"projectId"`
	VersionNo        int             `json:"versionNo"`
	VersionLabel     string          `json:"versionLabel"`
	TotalSalesAmount json.Number     `json:"totalSalesAmount"`
	TotalCostAmount  json.Number     `json:"totalCostAmount"`
	GrossMarginPct   json.Number     `json:"grossMarginPct"`
	Items            []equipmentLine `json:"items" gorm:"column:items_json;serializer:json;type:jsonb"`
	CreatedBy        string          `json:"createdBy"`
	CreatedAt        time.Time       `json:"createdAt"`
	Diff             []gin.H         `json:"diff" gorm:"-"`
}

func (v *quoteVersion) calculate() error {
	if len(v.Items) == 0 || len(v.Items) > 5000 {
		return invalid("请提交 1 至 5000 行设备明细")
	}
	items := make([]PriceItem, len(v.Items))
	for j := range v.Items {
		i := &v.Items[j]
		if strings.TrimSpace(i.ProductName) == "" && strings.TrimSpace(i.Model) == "" {
			return invalid("请填写产品名称或型号")
		}
		if i.ID == "" {
			i.ID = uuid.NewString()
		}
		if i.IsGift {
			i.UnitPrice = "0"
		}
		if i.CostPrice == "" {
			i.CostPrice = "0"
		}
		if i.TaxRate == "" {
			i.TaxRate = "0"
		}
		if !validPercent(i.TaxRate) {
			return invalid("请检查税率")
		}
		items[j] = PriceItem{Quantity: i.Qty, SalesUnitPrice: i.UnitPrice, PurchaseUnitPrice: i.CostPrice, ListPrice: i.ListPrice, TaxRate: percentToRate(i.TaxRate), IsGift: i.IsGift, ServiceYears: i.ServiceYears}
	}
	f, err := CalculatePriceFinancials(items, "0", "0")
	if err != nil {
		return err
	}
	v.TotalSalesAmount, v.TotalCostAmount = f.SalesTotal, f.PurchaseCost
	v.GrossMarginPct = pct(decimal(f.NetMargin), decimal(f.SalesTotal))
	return nil
}

func lineValues(i equipmentLine) (unit, cost, subtotal, profit *big.Rat) {
	unit, cost = new(big.Rat), new(big.Rat)
	if i.UnitPrice != "" && !i.IsGift {
		unit = decimal(i.UnitPrice)
	}
	if i.CostPrice != "" {
		cost = decimal(i.CostPrice)
	}
	qty := big.NewRat(int64(i.Qty), 1)
	subtotal = new(big.Rat).Mul(unit, qty)
	profit = new(big.Rat).Mul(new(big.Rat).Sub(unit, cost), qty)
	return
}

// 优先对齐两版共有的行 ID；重新导入后 ID 改变时，按品牌、型号和出现次序配对。
func quoteDiff(base, target []equipmentLine) []gin.H {
	type pair struct{ old, next equipmentLine }
	rows := map[string]*pair{}
	var order []string
	ids := map[string]int{}
	for side, list := range [][]equipmentLine{base, target} {
		for _, i := range list {
			if i.ID != "" {
				ids[i.ID] |= 1 << side
			}
		}
	}
	for side, list := range [][]equipmentLine{base, target} {
		seen := map[string]int{}
		for _, i := range list {
			k := anchorKey(i.Brand, i.Model, i.ProductName)
			if ids[i.ID] == 3 {
				k = "id:" + i.ID
			}
			seen[k]++
			key := fmt.Sprintf("%s#%d", k, seen[k])
			if rows[key] == nil {
				rows[key] = &pair{}
				order = append(order, key)
			}
			if side == 0 {
				rows[key].old = i
			} else {
				rows[key].next = i
			}
		}
	}
	out := make([]gin.H, 0, len(order))
	number := func(n *big.Rat) json.Number { return json.Number(n.FloatString(2)) }
	delta := func(a, b *big.Rat) json.Number { return number(new(big.Rat).Sub(b, a)) }
	for _, key := range order {
		a, b := rows[key].old, rows[key].next
		au, ac, at, ag := lineValues(a)
		bu, bc, bt, bg := lineValues(b)
		status, info := "unchanged", b
		switch {
		case a.Qty == 0:
			status = "added"
		case b.Qty == 0:
			status, info = "removed", a
		case a.Brand != b.Brand || a.Model != b.Model || a.ProductName != b.ProductName || a.Qty != b.Qty || au.Cmp(bu) != 0 || ac.Cmp(bc) != 0 || a.IsGift != b.IsGift:
			status = "changed"
		}
		baseRate, targetRate := pct(ag, at), pct(bg, bt)
		out = append(out, gin.H{"key": key, "brand": info.Brand, "model": info.Model, "productName": info.ProductName, "status": status,
			"baseQty": a.Qty, "targetQty": b.Qty, "qtyDelta": b.Qty - a.Qty, "baseUnitPrice": number(au), "targetUnitPrice": number(bu), "unitPriceDelta": delta(au, bu),
			"baseCostPrice": number(ac), "targetCostPrice": number(bc), "baseSubtotal": number(at), "targetSubtotal": number(bt), "subtotalDelta": delta(at, bt),
			"baseGrossProfit": number(ag), "targetGrossProfit": number(bg), "grossProfitDelta": delta(ag, bg),
			"baseGrossMarginPct": baseRate, "targetGrossMarginPct": targetRate, "grossMarginPctDelta": delta(decimal(baseRate), decimal(targetRate))})
	}
	return out
}

func (s service) quoteVersions(_ *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	if !u.IsAdmin && !sameUserAlias(u, p.OwnerID) {
		return nil, denied
	}
	rows := []quoteVersion{}
	if err := tx.Table("sal_quote_versions").Where("project_id=?", p.ID).Order("version_no DESC").Find(&rows).Error; err != nil {
		return nil, err
	}
	for j := range rows {
		rows[j].Diff = []gin.H{}
		if j+1 < len(rows) {
			rows[j].Diff = quoteDiff(rows[j+1].Items, rows[j].Items)
		}
	}
	return rows, nil
}

func (s service) saveQuoteVersion(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	if !u.IsAdmin && !sameUserAlias(u, p.OwnerID) {
		return nil, denied
	}
	var in struct {
		VersionLabel string
		Items        []equipmentLine
	}
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查报价明细")
	}
	v := quoteVersion{ID: uuid.NewString(), ProjectID: p.ID, CreatedBy: u.ID, VersionLabel: strings.TrimSpace(in.VersionLabel), Items: in.Items, Diff: []gin.H{}}
	if err := v.calculate(); err != nil {
		return nil, err
	}
	// withProject 已持有项目行锁，取号和写入在同一事务中。
	var prev quoteVersion
	err := tx.Table("sal_quote_versions").Where("project_id=?", p.ID).Order("version_no DESC").Take(&prev).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	v.VersionNo = prev.VersionNo + 1
	if v.VersionLabel == "" {
		v.VersionLabel = fmt.Sprintf("V%d", v.VersionNo)
	}
	if prev.VersionNo != 0 {
		v.Diff = quoteDiff(prev.Items, v.Items)
	}
	return &v, tx.Table("sal_quote_versions").Create(&v).Error
}
