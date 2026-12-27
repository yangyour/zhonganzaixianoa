package delivery

import (
	"encoding/json"
	"slices"
	"strings"

	"gorm.io/gorm"

	ruleconfig "zhonganoa-server/internal/modules/analytics"
)

type gradeThresholds struct{ SS, S, A float64 }
type checkItem struct {
	Key, Stage string
	Required   bool
}
type deliveryRules struct {
	KCPRequiredGrades                []string
	GradeThresholdsWan               gradeThresholds
	RequireReviewApprovalBeforePush  bool
	RiskNoticeTitles                 []string
	DeliveryChecklist, TestChecklist []checkItem
}

func defaultRules() deliveryRules {
	return deliveryRules{GradeThresholdsWan: gradeThresholds{200, 100, 50}, RiskNoticeTitles: []string{"交付总监", "交付经理", "售后总监", "售后经理"}}
}

func loadRules(tx *gorm.DB) (deliveryRules, error) {
	r := defaultRules()
	if err := ruleconfig.LoadBusinessRule(tx, "delivery", &r); err != nil {
		return r, err
	}
	if r.KCPRequiredGrades == nil && tx.Migrator().HasTable("sys_configs") {
		var row struct{ ConfigValue string }
		if err := tx.Table("sys_configs").Select("config_value").Where("config_key=?", "consign.kcp.required_grades").Limit(1).Find(&row).Error; err != nil {
			return r, err
		}
		var grades []string
		if json.Unmarshal([]byte(row.ConfigValue), &grades) == nil {
			r.KCPRequiredGrades = grades
		}
	}
	return r, nil
}

func (r deliveryRules) keys(kind, stage string, requiredOnly bool) []string {
	items := r.DeliveryChecklist
	if kind == "POC_TEST" {
		items = r.TestChecklist
	}
	if items == nil {
		return required[kind][stage]
	}
	var keys []string
	for _, item := range items {
		if item.Stage == stage && item.Key != "" && (!requiredOnly || item.Required) {
			keys = append(keys, item.Key)
		}
	}
	return keys
}

func (r deliveryRules) needsKCP(o *order) bool {
	grades := r.KCPRequiredGrades
	if grades == nil {
		grades = []string{"SS", "S", "A"}
	}
	return o.IsIronTriangle || slices.Contains(grades, strings.TrimSpace(o.GradeLevel))
}

// 已完成的单据保留历史等级，新门槛同时作用于在途单据的显示和评审。
func (r deliveryRules) currentGrade(o *order) {
	if o.PMPStage != "完成" && o.ContractAmount > 0 {
		o.GradeLevel = ComputeDeliveryGrade(o.ContractAmount, o.IsIronTriangle, r.GradeThresholdsWan)
	}
}
