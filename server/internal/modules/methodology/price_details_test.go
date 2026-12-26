package methodology

import (
	"encoding/json"
	"testing"
)

func TestEmptyPurchaseDetails(t *testing.T) {
	items := []PriceItem{{Quantity: 1, ListPrice: "600000", SalesUnitPrice: "588000", PurchaseUnitPrice: "430000", TaxRate: "0.13"}}
	fin, err := CalculatePriceFinancials(items, "1234.56", "0.18")
	if err != nil || fin.NetMargin != "156765.44" || fin.PurchaseCost != "430000.00" {
		t.Fatalf("unexpected quote: %+v (%v)", fin, err)
	}
	a := Approval{ID: "quote", Items: items, Financials: fin}
	if err := prepareDetails(&a); err != nil {
		t.Fatal(err)
	}
	if len(a.Payments) != 0 || a.SalesPaymentCycle != "" || a.IsSpecial {
		t.Fatal("invented terms on quote")
	}
	a.Payments = []Payment{{PurchaseAmount: "430000", VendorApprovalNo: "  ", PaymentCycle: " "}}
	if err := prepareDetails(&a); err != nil || a.IsSpecial || a.Payments[0].VendorApprovalNo != "" || a.Payments[0].PaymentCycle != "" {
		t.Fatal("blank vendor approval changed pricing", err)
	}
	a.mask()
	raw, err := json.Marshal(a)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err = json.Unmarshal(raw, &fields); err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"purchaseCost", "payments", "netMargin", "marginRate", "purchaseDiscountRate", "excl"} {
		if _, ok := fields[field]; ok {
			t.Fatal("masked quote exposed", field)
		}
	}
}
