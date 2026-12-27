package methodology

import (
	"encoding/json"
	"math/big"
	"regexp"
	"strings"
)

func discountThreshold(discount []json.Number) *big.Rat {
	if len(discount) > 0 && validPercent(discount[0]) {
		return decimal(percentToRate(discount[0]))
	}
	return big.NewRat(4, 5)
}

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
func CalculatePriceFinancials(items []PriceItem, expense, redline json.Number, discount ...json.Number) (Financials, error) {
	threshold := discountThreshold(discount)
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
		IsSpecial: catalog.Sign() > 0 && ratio(sales, catalog).Cmp(threshold) < 0,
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
		p.SupplierName = strings.TrimSpace(p.SupplierName)
		p.BrandLine = strings.TrimSpace(p.BrandLine)
		p.PaymentCycle = strings.TrimSpace(p.PaymentCycle)
		p.VendorApprovalNo = strings.TrimSpace(p.VendorApprovalNo)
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

// CalculateTaxExcludedFinancials 按单品税率剥离增值税，输出不含税口径高精度损益。
func CalculateTaxExcludedFinancials(items []PriceItem, expense, redline json.Number, discount ...json.Number) (Financials, error) {
	threshold := discountThreshold(discount)
	if expense == "" {
		expense = "0"
	}
	if len(items) == 0 || !amountPattern.MatchString(string(expense)) || !ratePattern.MatchString(string(redline)) {
		return Financials{}, invalid("请检查产品、预估费用和毛利红线")
	}
	one := big.NewRat(1, 1)
	sales, cost, strategic, catalog := new(big.Rat), new(big.Rat), new(big.Rat), new(big.Rat)
	for _, item := range items {
		if item.Quantity <= 0 || item.Quantity > 2147483647 || item.ServiceYears < 0 || item.ServiceYears > 2147483647 ||
			!amountPattern.MatchString(string(item.PurchaseUnitPrice)) ||
			(!item.IsGift && !amountPattern.MatchString(string(item.SalesUnitPrice))) ||
			(item.ListPrice != "" && !amountPattern.MatchString(string(item.ListPrice))) ||
			(item.TaxRate != "" && !ratePattern.MatchString(string(item.TaxRate))) {
			return Financials{}, invalid("请检查产品数量、单价、税率和服务年限")
		}
		divisor := new(big.Rat).Set(one)
		if item.TaxRate != "" {
			divisor.Add(divisor, decimal(item.TaxRate))
		}
		qty := big.NewRat(int64(item.Quantity), 1)
		costUnit := new(big.Rat).Quo(decimal(item.PurchaseUnitPrice), divisor)
		cost.Add(cost, new(big.Rat).Mul(costUnit, qty))
		if item.IsGift {
			continue
		}
		salesUnit := new(big.Rat).Quo(decimal(item.SalesUnitPrice), divisor)
		line := new(big.Rat).Mul(salesUnit, qty)
		sales.Add(sales, line)
		if item.IsStrategic {
			strategic.Add(strategic, line)
		}
		if item.ListPrice != "" {
			listUnit := new(big.Rat).Quo(decimal(item.ListPrice), divisor)
			catalog.Add(catalog, new(big.Rat).Mul(listUnit, qty))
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
	if len(new(big.Rat).Abs(rate).FloatString(4)) > len("9999.9999") {
		return Financials{}, invalid("毛利率超出可保存范围")
	}
	return Financials{
		SalesTotal: json.Number(sales.FloatString(2)), PurchaseCost: json.Number(cost.FloatString(2)),
		ExpenseEstimate: json.Number(decimal(expense).FloatString(2)), NetMargin: json.Number(net.FloatString(2)),
		MarginRate: json.Number(rate.FloatString(4)), RedlineRate: json.Number(decimal(redline).FloatString(4)),
		BelowRedline: rate.Cmp(decimal(redline)) < 0, StrategicAmount: json.Number(strategic.FloatString(2)),
		IsSpecial: catalog.Sign() > 0 && ratio(sales, catalog).Cmp(threshold) < 0,
	}, nil
}

func computeAggregateDiscounts(items []PriceItem, payments []Payment) (salesDisc, purchaseDisc json.Number) {
	salesSum, paidCatalog, costSum, allCatalog := new(big.Rat), new(big.Rat), new(big.Rat), new(big.Rat)
	for _, item := range items {
		if item.Quantity <= 0 {
			continue
		}
		qty := big.NewRat(int64(item.Quantity), 1)
		var listLine *big.Rat
		if item.ListPrice != "" {
			if lp := decimal(item.ListPrice); lp != nil && lp.Sign() > 0 {
				listLine = new(big.Rat).Mul(lp, qty)
				allCatalog.Add(allCatalog, listLine)
			}
		}
		if item.PurchaseUnitPrice != "" {
			if cp := decimal(item.PurchaseUnitPrice); cp != nil {
				costSum.Add(costSum, new(big.Rat).Mul(cp, qty))
			}
		}
		if !item.IsGift {
			if sp := decimal(item.SalesUnitPrice); sp != nil {
				salesSum.Add(salesSum, new(big.Rat).Mul(sp, qty))
			}
			if listLine != nil {
				paidCatalog.Add(paidCatalog, listLine)
			}
		}
	}
	if paidCatalog.Sign() > 0 {
		salesDisc = json.Number(ratio(salesSum, paidCatalog).FloatString(4))
	}
	payNum, payDen := new(big.Rat), new(big.Rat)
	for _, p := range payments {
		amt, disc := decimal(p.PurchaseAmount), decimal(p.PurchaseDiscountRate)
		if amt != nil && amt.Sign() > 0 {
			payDen.Add(payDen, amt)
			if disc != nil && disc.Sign() > 0 {
				payNum.Add(payNum, new(big.Rat).Mul(amt, disc))
			}
		}
	}
	if payDen.Sign() > 0 && payNum.Sign() > 0 {
		purchaseDisc = json.Number(ratio(payNum, payDen).FloatString(4))
	} else if allCatalog.Sign() > 0 && costSum.Sign() > 0 {
		purchaseDisc = json.Number(ratio(costSum, allCatalog).FloatString(4))
	}
	return salesDisc, purchaseDisc
}

// EquipmentLineItem 和 PurchasePaymentLine 的税率、折扣以百分数传输。
func percentToRate(value json.Number) json.Number {
	if value == "" || !amountPattern.MatchString(string(value)) {
		return value
	}
	return json.Number(new(big.Rat).Quo(decimal(value), big.NewRat(100, 1)).FloatString(4))
}

func normalizeRate(value, fallback json.Number) json.Number {
	if value == "" {
		return fallback
	}
	if ratePattern.MatchString(string(value)) {
		return value
	}
	if amountPattern.MatchString(string(value)) {
		r := new(big.Rat).Quo(decimal(value), big.NewRat(100, 1))
		if r.Sign() >= 0 && r.Cmp(big.NewRat(1, 1)) <= 0 {
			return json.Number(r.FloatString(4))
		}
	}
	return value
}
