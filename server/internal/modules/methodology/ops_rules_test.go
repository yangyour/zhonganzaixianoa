package methodology

import (
	"strings"
	"testing"
)

func TestSalesRenewalAndCustomFields(t *testing.T) {
	const valid = `{"projectStaleWarnDays":14,"renewalAutoMailLeadDays":90,"renewalStaleWarnDays":14,"loanDefaultDays":30,"loanOverdueWarnDays":7,"loanDefaultDepositPct":30,"weightedPoolWeights":{"mustWin":90,"controllable":60,"participate":30,"lead":10},"renewalStagePcts":{"coverage":20,"quote":50,"signed":100},"testWorkorderStages":[{"code":"test","label":"测试","slaDays":0}]}`
	if !validRule("sales_renewal_ops", []byte(valid)) {
		t.Fatal("rejected valid settings")
	}
	for _, bad := range []string{strings.Replace(valid, "90", "0", 1), strings.Replace(valid, "100", "101", 1), strings.Replace(valid, "测试", "", 1)} {
		if validRule("sales_renewal_ops", []byte(bad)) {
			t.Fatal("accepted invalid settings")
		}
	}
	const field = `{"id":"a","key":"name","label":"姓名","type":"text"}`
	for _, tc := range []struct {
		fields string
		ok     bool
	}{{field, true}, {field + "," + field, false}, {strings.Replace(field, "text", "select", 1), false}, {strings.Replace(field, "text", "script", 1), false}} {
		if validRule("custom_fields", []byte(`{"entities":{"customer":[`+tc.fields+`]}}`)) != tc.ok {
			t.Fatal(tc)
		}
	}
}
