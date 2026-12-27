package operation

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"strings"
	"testing"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/shared"
)

func TestRebateTiersAndMask(t *testing.T) {
	p := policy{Tiers: []tier{{500000000, 500}, {800000000, 800}}}
	for _, tc := range []struct{ amount, rate, estimate, gap, gain commerce.Yuan }{
		{0, 0, 0, 500000000, 25000000},
		{500000000, 500, 25000000, 300000000, 39000000},
		{762000000, 500, 38100000, 38000000, 25900000},
		{800000000, 800, 64000000, 0, 0},
	} {
		d := p.overview("深信服", tc.amount, 999, true)
		if d["currentTierPct"] != tc.rate || d["estimatedRebateAmount"] != tc.estimate || d["nextTierGapAmount"] != tc.gap || d["nextTierExtraGain"] != tc.gain {
			t.Fatal(d)
		}
	}
	d := p.overview("深信服", 762000000, 999, false)
	for _, k := range []string{"tiers", "currentTierPct", "nextTierPct", "signedAmount", "estimatedRebateAmount", "nextTierThreshold", "nextTierGapAmount", "nextTierExtraGain", "availableVoucherBalance"} {
		if d[k] != nil {
			t.Fatal(k, d)
		}
	}
	if d["masked"] != true || d["progressPct"] != commerce.Yuan(9525) {
		t.Fatal(d)
	}
	start, end, ok := periodBounds("2026-Q4")
	if !ok || start.Month() != 10 || end.Year() != 2027 || end.Month() != 1 {
		t.Fatal(start, end)
	}
	if _, _, ok = periodBounds("2026-Q5"); ok {
		t.Fatal("invalid period")
	}
}

func testRebateRoutes(t *testing.T, deps *shared.Deps, exec func(string)) {
	exec(`ALTER TABLE sys_upstream_vendors ADD COLUMN IF NOT EXISTS enabled boolean DEFAULT true;
 ALTER TABLE com_sales_contract_items ADD COLUMN IF NOT EXISTS brand text;
 UPDATE com_sales_contracts SET created_at='2026-04-01 00:00:00+08',sealed_at=NULL WHERE id='s';
 INSERT INTO com_sales_contract_items(id,contract_id,brand,quantity,unit_price,product_name)
 VALUES ('hw','s','华为技术',2,50,'产品'),('ip','s','IPG',1,23.45,'授权')`)
	exec(migration(t, "066"))
	u := &shared.AuthUser{ID: "u", DataScope: shared.ScopeSelfOnly}
	router := gin.New()
	router.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(router.Group(""), deps)
	call := func(method, path, body string, want int) string {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/operation/vendor-rebates/"+path, strings.NewReader(body)))
		if w.Code != want {
			t.Fatal(path, w.Code, w.Body)
		}
		return w.Body.String()
	}
	call("PUT", "policies", `{"vendorCode":"HUAWEI","periodLabel":"2026-Q2","tiers":[{"thresholdYuan":100,"rebatePct":5}]}`, 200)
	call("POST", "vouchers", `{"vendorCode":"HUAWEI","voucherNo":"123","periodLabel":"2026-Q1","grantedAmount":88}`, 200)
	if !strings.Contains(call("GET", "vouchers?status=available&vendorCode=HUAWEI", "", 200), `"remainingAmount":88.00`) {
		t.Fatal("missing voucher")
	}
	var out struct {
		Data []struct {
			VendorCode                                                   string
			SignedAmount, EstimatedRebateAmount, AvailableVoucherBalance float64
		}
	}
	body := call("GET", "overview?period=2026-Q2", "", 200)
	if json.Unmarshal([]byte(body), &out) != nil || len(out.Data) != 20 {
		t.Fatal(body)
	}
	if hw := out.Data[1]; hw.VendorCode != "huawei" || hw.SignedAmount != 100 || hw.EstimatedRebateAmount != 5 || hw.AvailableVoucherBalance != 88 || out.Data[8].SignedAmount != 23.45 {
		t.Fatal(out)
	}
	u.ID = "x"
	if body = call("GET", "overview?period=2026-Q2", "", 200); !strings.Contains(body, `"masked":true`) || strings.Contains(body, `"tiers"`) {
		t.Fatal(body)
	}
	call("GET", "vouchers", "", 403)
}
