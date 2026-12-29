package methodology

import (
	"encoding/json"
	"strings"
)

func validOpsRules(raw []byte) bool {
	var r struct {
		WeightedPoolWeights                                                                                       map[string]float64
		RenewalStagePcts                                                                                          map[string]float64
		ProjectBizModes, ProjectSourceModes, RenewalLostReasons                                                   []string
		ProjectStaleWarnDays, RenewalAutoMailLeadDays, RenewalStaleWarnDays, LoanDefaultDays, LoanOverdueWarnDays int
		RenewalExpiryWindows                                                                                      []int
		LoanDefaultDepositPct                                                                                     float64
		EnableUrgeNotify, RenewalAutoMailEnabled, LoanRequirePresalesApproval                                     bool
		TestWorkorderStages                                                                                       []struct {
			Code, Label string
			SlaDays     int
		}
	}
	if json.Unmarshal(raw, &r) != nil || r.ProjectStaleWarnDays < 1 || r.ProjectStaleWarnDays > 90 || r.RenewalStaleWarnDays < 1 || r.RenewalStaleWarnDays > 90 || r.RenewalAutoMailLeadDays < 7 || r.RenewalAutoMailLeadDays > 365 || r.LoanDefaultDays < 1 || r.LoanDefaultDays > 180 || r.LoanOverdueWarnDays < 1 || r.LoanOverdueWarnDays > 60 || r.LoanDefaultDepositPct < 0 || r.LoanDefaultDepositPct > 100 {
		return false
	}
	percentages := func(values map[string]float64, keys ...string) bool {
		for _, key := range keys {
			if n, ok := values[key]; !ok || n < 0 || n > 100 {
				return false
			}
		}
		return true
	}
	if !percentages(r.WeightedPoolWeights, "mustWin", "controllable", "participate", "lead") || !percentages(r.RenewalStagePcts, "coverage", "quote", "signed") {
		return false
	}
	for _, day := range r.RenewalExpiryWindows {
		if day < 1 {
			return false
		}
	}
	seen := map[string]bool{}
	for _, s := range r.TestWorkorderStages {
		if s.SlaDays < 0 || s.SlaDays > 60 || strings.TrimSpace(s.Label) == "" || s.Code == "" || seen[s.Code] {
			return false
		}
		seen[s.Code] = true
	}
	return len(seen) > 0
}

func validCustomFields(raw []byte) bool {
	type field struct {
		ID, Key, Label, Type, Placeholder, Unit string
		Required, ShowInTable, Enabled          bool
		SortOrder                               int
		Options                                 []string
	}
	var schema struct{ Entities map[string][]field }
	if json.Unmarshal(raw, &schema) != nil || len(schema.Entities) == 0 {
		return false
	}
	for entity, fields := range schema.Entities {
		switch entity {
		case "customer", "channel", "project", "contract", "loan", "renewal", "delivery", "ticket":
		default:
			return false
		}
		seen, ids := map[string]bool{}, map[string]bool{}
		for _, f := range fields {
			key := strings.TrimSpace(f.Key)
			if key == "" || key == "__proto__" || key == "constructor" || seen[key] || strings.TrimSpace(f.Label) == "" || f.ID == "" || ids[f.ID] || f.SortOrder < 0 {
				return false
			}
			seen[key], ids[f.ID] = true, true
			switch f.Type {
			case "text", "textarea", "number", "date", "switch":
			case "select":
				if len(f.Options) == 0 {
					return false
				}
				options := map[string]bool{}
				for _, label := range f.Options {
					label = strings.TrimSpace(label)
					if label == "" || options[label] {
						return false
					}
					options[label] = true
				}
			default:
				return false
			}
		}
	}
	return true
}
