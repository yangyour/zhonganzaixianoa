package methodology

import (
	"encoding/json"
	"math/big"
	"regexp"
)

var (
	amountPattern = regexp.MustCompile(`^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$`)
	ratePattern   = regexp.MustCompile(`^(0(\.[0-9]{1,4})?|1(\.0{1,4})?)$`)
)

func decimal(n json.Number) *big.Rat {
	r, _ := new(big.Rat).SetString(string(n))
	return r
}

func ratio(n, d *big.Rat) *big.Rat {
	if d.Sign() == 0 {
		return new(big.Rat)
	}
	return new(big.Rat).Quo(n, d)
}

// CalculatePriceFinancials 使用含税成交单价。折扣用于对照，不重复抵扣，付款节点不重复计入采购。
func CalculatePriceFinancials(items []PriceItem, expense, redline json.Number) (Financials, error) {
	if expense == "" {
		expense = "0"
	}
	if len(items) == 0 || !amountPattern.MatchString(string(expense)) || !ratePattern.MatchString(string(redline)) {
		return Financials{}, invalid("请检查产品、预估费用和毛利红线")
	}
	sales, cost, strategic, catalog := new(big.Rat), new(big.Rat), new(big.Rat), new(big.Rat)
	for _, item := range items {
		if item.Quantity <= 0 || item.Quantity > 2147483647 || item.ServiceYears < 0 || item.ServiceYears > 2147483647 ||
			!amountPattern.MatchString(string(item.PurchaseUnitPrice)) ||
			(!item.IsGift && !amountPattern.MatchString(string(item.SalesUnitPrice))) ||
			(item.ListPrice != "" && !amountPattern.MatchString(string(item.ListPrice))) ||
			(item.TaxRate != "" && !ratePattern.MatchString(string(item.TaxRate))) {
			return Financials{}, invalid("请检查产品数量、单价、税率和服务年限")
		}
		qty := big.NewRat(int64(item.Quantity), 1)
		// 赠送只免收客户货款，采购成本仍按全部数量计算。
		cost.Add(cost, new(big.Rat).Mul(decimal(item.PurchaseUnitPrice), qty))
		if item.IsGift {
			continue
		}
		line := new(big.Rat).Mul(decimal(item.SalesUnitPrice), qty)
		sales.Add(sales, line)
		if item.IsStrategic {
			strategic.Add(strategic, line)
		}
		if item.ListPrice != "" {
			catalog.Add(catalog, new(big.Rat).Mul(decimal(item.ListPrice), qty))
		}
	}
	net := new(big.Rat).Sub(sales, cost)
	net.Sub(net, decimal(expense))
	rate := ratio(net, sales)
	for _, v := range []*big.Rat{sales, cost, net} {
		if !amountPattern.MatchString(new(big.Rat).Abs(v).FloatString(2)) {
			return Financials{}, invalid("金额超出可保存范围")
		}
	}
	// NUMERIC(8,4) 最多保留四位整数，按落库后的精度检查进位。
	if len(new(big.Rat).Abs(rate).FloatString(4)) > len("9999.9999") {
		return Financials{}, invalid("毛利率超出可保存范围")
	}
	return Financials{
		SalesTotal: json.Number(sales.FloatString(2)), PurchaseCost: json.Number(cost.FloatString(2)),
		ExpenseEstimate: json.Number(decimal(expense).FloatString(2)), NetMargin: json.Number(net.FloatString(2)),
		MarginRate: json.Number(rate.FloatString(4)), RedlineRate: json.Number(decimal(redline).FloatString(4)),
		BelowRedline: rate.Cmp(decimal(redline)) < 0, StrategicAmount: json.Number(strategic.FloatString(2)),
		IsSpecial: catalog.Sign() > 0 && ratio(sales, catalog).Cmp(big.NewRat(4, 5)) < 0,
	}, nil
}

func prepareDetails(a *Approval) error {
	for i := range a.Items {
		item := &a.Items[i]
		item.ApprovalID = a.ID
		if item.IsGift {
			item.SalesUnitPrice = "0.00"
		}
		if item.ListPrice == "" {
			item.ListPrice = "0"
		}
		if item.TaxRate == "" {
			item.TaxRate = "0"
		}
		list := decimal(item.ListPrice)
		item.SalesDiscount = json.Number(ratio(decimal(item.SalesUnitPrice), list).FloatString(4))
		item.PurchaseDiscount = json.Number(ratio(decimal(item.PurchaseUnitPrice), list).FloatString(4))
		if len(item.SalesDiscount) > len("9999.9999") || len(item.PurchaseDiscount) > len("9999.9999") {
			return invalid("请检查目录价和折扣")
		}
	}
	for i := range a.Payments {
		p := &a.Payments[i]
		p.ApprovalID = a.ID
		if p.PurchaseDiscountRate == "" {
			p.PurchaseDiscountRate = "0"
		}
		if !ratePattern.MatchString(string(p.PurchaseDiscountRate)) || !amountPattern.MatchString(string(p.PurchaseAmount)) {
			return invalid("请检查付款金额和采购折扣")
		}
		a.IsSpecial = a.IsSpecial || p.IsSpecialPurchase || p.VendorApprovalNo != ""
	}
	return nil
}

// EquipmentLineItem 和 PurchasePaymentLine 的税率、折扣以百分数传输。
func percentToRate(value json.Number) json.Number {
	if value == "" || !amountPattern.MatchString(string(value)) {
		return value
	}
	return json.Number(new(big.Rat).Quo(decimal(value), big.NewRat(100, 1)).FloatString(4))
}
