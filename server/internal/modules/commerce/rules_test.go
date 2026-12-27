package commerce

import (
	"fmt"
	"strings"
	"testing"
	"time"
	"unicode/utf16"
)

func TestNumberingFormats(t *testing.T) {
	now := time.Date(2026, 12, 31, 16, 0, 0, 0, time.UTC)
	for _, tc := range []struct{ date, sep, want string }{
		{"YYYYMMDD", "-", "XS-20270101-0023"}, {"YYYYMM", "_", "XS_202701_0023"},
		{"YYYY", "", "XS20270023"}, {"NONE", "-", "XS-0023"},
	} {
		r := numberingRule{Prefix: "XS", BizName: "销售", DateFormat: tc.date, Separator: tc.sep, SeqDigits: 4}
		if !r.valid() || r.format(now, 23) != tc.want {
			t.Fatal(tc)
		}
		r.SeqDigits = 3
		if r.valid() {
			t.Fatal("流水号不能少于四位")
		}
	}
}

func TestConfiguredWarningsAndPDF(t *testing.T) {
	now := time.Date(2026, 12, 31, 16, 0, 0, 0, time.UTC)
	due := time.Date(2027, 1, 11, 0, 0, 0, 0, time.UTC)
	sale := contract{PaymentTermDays: 30, DueDate: "2027-01-11", TotalAmount: 100}
	sale.warn(now, 10)
	if sale.Warning != "10天临期" {
		t.Fatal(sale.Warning)
	}
	po := purchase{DueDate: &due, TotalAmount: 100}
	po.warn(now, 9)
	if po.Warning != "" || po.DaysToExpiry == nil || *po.DaysToExpiry != 10 {
		t.Fatal(po)
	}
	po.warn(now, 10)
	if po.Warning != "10天临期" {
		t.Fatal(po)
	}
	po.warn(now.AddDate(0, 0, 11), 10)
	if po.Warning != "超期" {
		t.Fatal(po)
	}
	po.PaidAmount = 100
	po.warn(now, 10)
	if po.Warning != "" || po.DaysToExpiry != nil {
		t.Fatal(po)
	}
	tmpl := contractTemplate{Code: "custom", TemplateType: "custom", Name: "定制合同", CompanyName: "甲乙公司", TaxNo: "TAX55", BankName: "开户银行", BankAccount: "123456", SealText: "合同章", SealCode: "SEAL45", PaymentMilestones: []milestone{{"预付", 25, "签约"}, {"余款", 75, "验收"}}, Clauses: []clauseText{{"服务范围", "定期巡检"}}}
	if !tmpl.valid() {
		t.Fatal(tmpl)
	}
	pdf := string(contractPDF(sale, nil, tmpl))
	for _, part := range []string{tmpl.Name, tmpl.CompanyName, tmpl.TaxNo, tmpl.BankName, tmpl.BankAccount, tmpl.SealText, tmpl.SealCode, "预付 25% 签约", "余款 75% 验收", "服务范围 定期巡检"} {
		var encoded strings.Builder
		for _, v := range utf16.Encode([]rune(part)) {
			fmt.Fprintf(&encoded, "%04X", v)
		}
		if !strings.Contains(pdf, encoded.String()) {
			t.Error("PDF 缺少", part)
		}
	}
	tmpl.PaymentMilestones[0].Ratio = 30
	if tmpl.valid() {
		t.Error("比例合计应为 100%")
	}
}
