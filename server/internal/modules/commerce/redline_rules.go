package commerce

import (
	"encoding/json"
	"fmt"
	"reflect"
	"regexp"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// TenantID 只读取服务端认证主体，兼容尚未加入 TenantID 的单租户版本。
func TenantID(u *shared.AuthUser) string {
	if u != nil {
		f := reflect.ValueOf(u).Elem().FieldByName("TenantID")
		if f.Kind() == reflect.String && f.String() != "" {
			return f.String()
		}
	}
	return "default"
}

type redlineRule struct {
	Enabled         *bool    `json:"enabled,omitempty"`
	Code            string   `json:"code"`
	Name            string   `json:"name"`
	Severity        string   `json:"severity"`
	Keywords        []string `json:"keywords"`
	MustAlsoContain []string `json:"mustAlsoContain,omitempty"`
	Suggestion      string   `json:"suggestion"`
}
type redlineConfig struct {
	RequireReviewBeforeCustomSeal bool          `json:"requireReviewBeforeCustomSeal"`
	MaxLiabilityCapPct            float64       `json:"maxLiabilityCapPct"`
	DefaultSilentAcceptDays       int           `json:"defaultSilentAcceptDays"`
	Rules                         []redlineRule `json:"rules"`
}

func (r redlineConfig) valid() bool {
	if len(r.Rules) != 8 || r.MaxLiabilityCapPct <= 0 || r.MaxLiabilityCapPct > 100 || r.DefaultSilentAcceptDays <= 0 || r.DefaultSilentAcceptDays > 365 {
		return false
	}
	seen := map[string]bool{}
	for _, rule := range r.Rules {
		if seen[rule.Code] || checklistKey[rule.Code] == "" || strings.TrimSpace(rule.Name) == "" || strings.TrimSpace(rule.Suggestion) == "" || len(rule.Keywords) == 0 || (rule.Severity != "high" && rule.Severity != "medium" && rule.Severity != "low") {
			return false
		}
		seen[rule.Code] = true
		for _, words := range [][]string{rule.Keywords, rule.MustAlsoContain} {
			if len(words) > 100 {
				return false
			}
			for _, word := range words {
				if strings.TrimSpace(word) == "" || len(word) > 512 {
					return false
				}
			}
		}
	}
	return true
}

// 054 的主键是全局 rule_key。非默认租户单独存储，不能读取其他企业的定制规则。
func legalKey(tenant string) string {
	if tenant == "default" {
		return "legal_redlines"
	}
	return "legal_redlines:" + tenant
}

func loadRedlines(db *gorm.DB, tenant string) (redlineConfig, error) {
	var cfg redlineConfig
	err := ReadRule(db, legalKey(tenant), &cfg)
	if err == nil && len(cfg.Rules) == 0 && tenant != "default" {
		err = ReadRule(db, "legal_redlines_seed", &cfg)
	}
	return cfg, err
}
func (m module) legalRules(c *gin.Context) {
	u := shared.CurrentUser(c)
	tenant := TenantID(u)
	if c.Request.Method == "GET" {
		cfg, err := loadRedlines(m.db(c), tenant)
		RuleResult(c, cfg, err)
		return
	}
	var cfg redlineConfig
	if !bind(c, &cfg) {
		return
	}
	if !cfg.valid() {
		response.BadRequest(c, "请检查八项红线、责任上限和验收期限")
		return
	}
	raw, _ := json.Marshal(cfg)
	err := m.db(c).Exec(`INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload,updated_by)
 VALUES (?,'非标合同法务红线',?::jsonb,?) ON CONFLICT(rule_key) DO UPDATE SET payload=excluded.payload,
 updated_by=excluded.updated_by,updated_at=now(),version=sys_business_rule_sets.version+1`, legalKey(tenant), string(raw), u.ID).Error
	RuleResult(c, cfg, err)
}

var checklistKey = map[string]string{
	"BACK_TO_BACK_PAY": "paymentTerms", "NO_SILENT_ACCEPT": "paymentTerms", "INVOICE_BEFORE_ACCEPT": "paymentTerms",
	"UNLIMITED_PENALTY": "liabilityCap", "SECURITY_SLA_UNBOUNDED": "liabilityCap", "ONSITE_SCOPE_CREEP": "liabilityCap",
	"IP_OWNERSHIP_TRAP": "ipOwnership", "JURISDICTION_CHECK": "disputeJurisdiction",
}
var liabilityPct = regexp.MustCompile(`(?:不超过|上限为|以合同|最高为|封顶)[^。；\n%％]{0,24}?([0-9]+(?:\.[0-9]+)?)\s*[%％]`)
var silentDays = regexp.MustCompile(`([0-9]+)\s*个?(?:工作|自然)?日内?`)
var silentTime = regexp.MustCompile(`([0-9]+|[一二三四五六七八九十百]+)\s*个?(?:工作|自然)?[日天]`)

func firstHit(s string, words []string) int {
	pos := -1
	for _, word := range words {
		if i := strings.Index(s, word); i >= 0 && (pos < 0 || i < pos) {
			pos = i
		}
	}
	return pos
}
func scanRedlines(text string, cfg redlineConfig) review {
	result := review{OverallRiskLevel: "low", Findings: []finding{}, AutoChecklist: map[string]bool{"liabilityCap": true, "ipOwnership": true, "paymentTerms": true, "disputeJurisdiction": true}}
	paragraphs := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	for _, rule := range cfg.Rules {
		if rule.Enabled != nil && !*rule.Enabled {
			continue
		}
		safe := firstHit(text, rule.MustAlsoContain) >= 0
		explain := "合同涉及" + rule.Name
		suggestion := rule.Suggestion
		if len(rule.MustAlsoContain) > 0 {
			explain = "未找到约定的保护条款：" + strings.Join(rule.MustAlsoContain, "、")
		}
		switch rule.Code {
		case "NO_SILENT_ACCEPT":
			safe = false
			for _, paragraph := range paragraphs {
				if firstHit(paragraph, rule.MustAlsoContain) >= 0 && silentTime.MatchString(paragraph) && strings.Contains(paragraph, "视为") {
					safe = true
					break
				}
			}
			suggestion = silentDays.ReplaceAllString(suggestion, fmt.Sprintf("%d 个工作日内", cfg.DefaultSilentAcceptDays))
			explain = "未明确逾期未验收时的默认通过期限"
		case "UNLIMITED_PENALTY":
			safe = false
			for _, paragraph := range paragraphs {
				if firstHit(paragraph, rule.MustAlsoContain) >= 0 && (strings.Contains(paragraph, "违约") || strings.Contains(paragraph, "赔偿") || strings.Contains(paragraph, "责任")) {
					safe = true
					break
				}
			}
			suggestion = strings.ReplaceAll(suggestion, "10%~20%", fmt.Sprintf("%g%%", cfg.MaxLiabilityCapPct))
			for _, match := range liabilityPct.FindAllStringSubmatch(text, -1) {
				pct, _ := strconv.ParseFloat(match[1], 64)
				if pct > cfg.MaxLiabilityCapPct {
					safe = false
					explain = fmt.Sprintf("赔偿比例超过约定上限 %g%%", cfg.MaxLiabilityCapPct)
					break
				}
			}
		}
		if safe {
			continue
		}
		for i, p := range paragraphs {
			pos := firstHit(p, rule.Keywords)
			if pos < 0 {
				continue
			}
			excerpt := []rune(p)
			start := max(0, len([]rune(p[:pos]))-64)
			result.Findings = append(result.Findings, finding{rule.Code, rule.Name, rule.Severity, fmt.Sprintf("第%d段", i+1), strings.TrimSpace(string(excerpt[start:min(len(excerpt), start+280)])), explain, suggestion})
			result.AutoChecklist[checklistKey[rule.Code]] = false
			switch rule.Severity {
			case "high":
				result.HighRiskCount++
				result.OverallRiskLevel = "high"
			case "medium":
				result.MediumRiskCount++
				if result.HighRiskCount == 0 {
					result.OverallRiskLevel = "medium"
				}
			}
		}
	}
	return result
}
