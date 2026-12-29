package assetchannel

import (
	"encoding/json"
	"fmt"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"math"
	"time"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type evaluationWeight struct {
	DimensionCode, DimensionName string
	WeightPct                    int
}

// Use the same visible contracts and customers as the channel drawer. A missing
// previous year is not evidence of growth, and no synthetic sales are added.
func (s service) evaluate(c *gin.Context, p partner, contracts []gin.H, customers int) {
	var saved struct{ Rules json.RawMessage }
	if err := s.db(c).Table("chn_lifecycle_rules").Where("tenant_id=?", shared.TenantOf(c)).Limit(1).Find(&saved).Error; err != nil {
		fail(c, err)
		return
	}
	rules := []evaluationWeight{{"time", "时间", 10}, {"finance", "经营", 20}, {"industry", "行业", 10}, {"customer", "客户", 20}, {"product", "产品", 15}, {"tech", "技术", 10}, {"relation", "关系", 15}}
	if len(saved.Rules) > 0 {
		if err := json.Unmarshal(saved.Rules, &rules); err != nil {
			fail(c, err)
			return
		}
	}
	now := time.Now().In(china)
	year := now.Year()
	years := max(0, year-p.CreatedAt.In(china).Year())
	annual := map[int]float64{}
	renewed := 0
	for _, v := range contracts {
		annual[v["year"].(int)] += v["amount"].(float64) / 10000
		if v["isRenewed"] == true {
			renewed++
		}
	}
	yearly := []gin.H{}
	for i := year - 2; i <= year; i++ {
		yearly = append(yearly, gin.H{"year": i, "amount": round1(annual[i])})
	}
	actual := annual[year]
	previous := annual[year-1]
	target := p.Targets[year].AnnualTarget
	yoy, rate := 0.0, 0.0
	if previous > 0 {
		yoy = round1((actual/previous - 1) * 100)
	}
	if target > 0 {
		rate = actual * 100 / target
	}
	days := partnerOverdueDays(p.LastVisitAt, now)
	stage := func(intro, risk bool) string {
		if intro {
			return "引入期"
		}
		if risk {
			return "转型期"
		}
		return "成熟期"
	}
	score := func(high, mid bool, a, b, d int) int {
		if high {
			return a
		}
		if mid {
			return b
		}
		return d
	}
	follow := "尚无跟进记录"
	if p.LastVisitAt != nil {
		follow = fmt.Sprintf("距上次跟进 %d 天", days)
	}
	n := len(p.Brands)
	facts := map[string]struct {
		score          int
		hint, evidence string
	}{
		"time":     {score(years >= 3, years >= 2, 88, 74, 58), stage(years <= 1, yoy < -5), fmt.Sprintf("建档于 %d 年，已签约 %d 份合同", p.CreatedAt.Year(), len(contracts))},
		"finance":  {score(yoy >= 12 && rate >= 95, actual > 0 && yoy >= 0, 92, 78, 54), stage(actual < 350 && years <= 1, yoy < -5), fmt.Sprintf("%d 年签约 %.2f 万元，年度目标 %.2f 万元", year, actual, target)},
		"industry": {score(p.TierGroup == "高价值渠道" || p.TierGroup == "基本盘渠道", true, 86, 72, 0), stage(years <= 1, days > 25), p.Region + " " + p.Profile.Industry + " " + p.TierGroup},
		"customer": {score(customers >= 18, customers >= 8, 90, 76, 56), stage(customers < 6, yoy < -5), fmt.Sprintf("关联 %d 家客户，已续签 %d 份合同", customers, renewed)},
		"product":  {score(n >= 3, n == 2, 89, 78, 60), stage(n <= 1, yoy < -8), fmt.Sprintf("经营 %d 个品牌", n)},
		"tech":     {score(p.Profile.CreditLevel == "AAA", p.Profile.CreditLevel == "AA", 88, 77, 64), stage(years <= 1, p.Profile.CreditLevel == "A"), "资信等级 " + p.Profile.CreditLevel},
		"relation": {score(days <= 7, days <= 14, 91, 79, 52), stage(years <= 1, days > 20), follow},
	}
	dimensions := []gin.H{}
	sum := 0
	for _, r := range rules {
		f := facts[r.DimensionCode]
		sum += r.WeightPct * f.score
		dimensions = append(dimensions, gin.H{"dimensionCode": r.DimensionCode, "dimensionName": r.DimensionName, "weightPct": r.WeightPct, "score": f.score, "stageHint": f.hint, "evidence": f.evidence})
	}
	health := int(math.Round(float64(sum) / 100))
	state := stage(years <= 1 || actual < 380, yoy < -5 || days > 20 || (target > 0 && rate < 72))
	intensity := "低频合作"
	switch {
	case health >= 85:
		intensity = "深度合作"
	case health >= 72:
		intensity = "稳定合作"
	case health >= 58:
		intensity = "需要跟进"
	}
	suggestions := map[string][]string{"引入期": {"确认首批目标客户", "安排售前培训与样机测试"}, "成熟期": {"核对到期合同", "跟进现有客户的增购需求"}, "转型期": {"回访渠道负责人", "梳理未续费原因和在途项目"}}[state]
	response.OK(c, gin.H{"id": uuid.NewString(), "partnerId": p.ID, "healthScore": health, "lifecycleStage": state, "cooperationIntensity": intensity,
		"yoyGrowthPct": yoy, "yearlySales": yearly, "dimensionScores": dimensions, "generatedBy": "规则评估", "createdAt": now.Format("2006-01-02 15:04"),
		"executiveSummary": fmt.Sprintf("%s处于%s。%d 年签约 %.2f 万元，关联 %d 家客户。%s。", p.Name, state, year, actual, customers, follow), "actionSuggestions": suggestions})
}
