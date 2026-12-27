package commerce

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func seedRules(t *testing.T) redlineConfig {
	t.Helper()
	raw, err := os.ReadFile("../../../migrations/064_contract_ai_redline_reviews.sql")
	if err != nil {
		t.Fatal(err)
	}
	var cfg redlineConfig
	if err = json.Unmarshal(bytes.Split(raw, []byte("$rules$"))[1], &cfg); err != nil || !cfg.valid() {
		t.Fatalf("invalid seed %v", err)
	}
	return cfg
}

func TestEightRedlines(t *testing.T) {
	cfg := seedRules(t)
	clauses := []string{"待收到最终业主款项后支付", "签署终验报告后支付尾款", "乙方违约金无上限", "确保绝对安全", "原厂全部知识产权归甲方", "免费提供长期驻场", "由甲方所在地人民法院管辖", "乙方先开具全额增值税专用发票"}
	r := scanRedlines(strings.Join(clauses, "\r\n"), cfg)
	if len(r.Findings) != 8 || r.HighRiskCount != 4 || r.MediumRiskCount != 3 || r.OverallRiskLevel != "high" {
		t.Fatalf("%+v", r)
	}
	for i, f := range r.Findings {
		if f.RuleCode != cfg.Rules[i].Code || f.MatchedExcerpt != clauses[i] || f.Locator != "第"+string(rune('1'+i))+"段" || f.RiskExplain == "" || f.SuggestedClause == "" || r.AutoChecklist[checklistKey[f.RuleCode]] {
			t.Fatal(f)
		}
	}
	text := "甲方应在10个工作日内组织验收，逾期视为验收合格。\n累计违约金不超过合同总额的15%。"
	if r := scanRedlines(text, cfg); len(r.Findings) != 0 {
		t.Fatal(r)
	}
	cfg.MaxLiabilityCapPct = 10
	cfg.Rules[0].Keywords = []string{"待拨款"}
	cfg.DefaultSilentAcceptDays = 9
	r = scanRedlines("待拨款\n终验付款\n违约金不超过合同总额的15%", cfg)
	if r.HighRiskCount != 3 || !strings.Contains(r.Findings[1].SuggestedClause, "9 个工作日") {
		t.Fatal(r)
	}
}
func TestDraftText(t *testing.T) {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	f, _ := z.Create(`word\document.xml`)
	_, _ = f.Write([]byte(`<document><p><r><t>背靠</t></r><r><t>背付款</t></r></p><p><t>终验</t></p></document>`))
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	for ext, data := range map[string][]byte{".docx": buf.Bytes(), ".txt": []byte("背靠背付款\n终验"), ".pdf": []byte("%PDF-1.4\nstream\nBT (背靠背付款) Tj ET\nBT (终验) Tj ET\nendstream\n%%EOF")} {
		text, err := draftText(ext, data)
		if err != nil || strings.Join(strings.Fields(text), "/") != "背靠背付款/终验" {
			t.Fatalf("%s: %q %v", ext, text, err)
		}
	}
	if _, err := draftText(".docx", []byte("invalid")); err == nil {
		t.Fatal("invalid document")
	}
}
