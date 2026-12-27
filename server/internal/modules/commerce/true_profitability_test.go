package commerce

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"strings"
	"testing"
)

func TestServiceProfitAndMask(t *testing.T) {
	p := profitInput{Revenue: 10000000, Expense: 500000, Delivery: 16000, Budget: 12000, Labor: 2000000}
	out := p.result("pure", true)
	if out["grossProfit"] != money(10000000) || out["afterExpenseProfit"] != money(9500000) || out["trueOperatingProfit"] != money(7500000) || out["trueOperatingMarginPct"] != money(7500) {
		t.Fatal(out)
	}
	masked := p.result("pure", false)
	for k, v := range masked {
		if k != "targetId" && k != "masked" && k != "laborSummary" && v != nil {
			t.Fatal(k, v)
		}
	}
	l := masked["laborSummary"].(gin.H)
	if masked["masked"] != true || l["totalLaborCost"] != nil || l["totalManDays"] != 20.0 || l["manDayOverrunWarning"] != true {
		t.Fatal(masked)
	}
	p.Revenue = 0
	out = p.result("zero", true)
	b, err := json.Marshal(out)
	if err != nil || out["trueOperatingMarginPct"] != money(0) || !strings.Contains(string(b), `"trueOperatingProfit":-25000.00`) {
		t.Fatal(out, err)
	}
}
