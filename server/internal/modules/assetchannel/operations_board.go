package assetchannel

import (
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (s service) lifecycle(c *gin.Context) {
	u := shared.CurrentUser(c)
	tenant := shared.TenantID(u.TenantID)
	db := s.db(c)
	if c.Request.Method == "GET" {
		var row struct{ Rules json.RawMessage }
		if err := db.Table("chn_lifecycle_rules").Where("tenant_id=?", tenant).Limit(1).Find(&row).Error; err != nil {
			fail(c, err)
			return
		}
		if len(row.Rules) == 0 {
			row.Rules = json.RawMessage("[]")
		}
		response.OK(c, row.Rules)
		return
	}
	var in struct {
		Rules []struct {
			ID        string `json:"id" binding:"required"`
			Code      string `json:"dimensionCode" binding:"required,oneof=time finance industry customer product tech relation"`
			Name      string `json:"dimensionName" binding:"required"`
			Weight    int    `json:"weightPct" binding:"min=0,max=100"`
			Intro     string `json:"introCriteria"`
			Mature    string `json:"matureCriteria"`
			Transform string `json:"transformCriteria"`
			Sort      int    `json:"sortOrder"`
		} `json:"rules" binding:"len=7,dive"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请核对七项评估维度")
		return
	}
	total := 0
	seen := map[string]bool{}
	for n, row := range in.Rules {
		seen[row.Code] = true
		total += row.Weight
		in.Rules[n].Sort = n + 1
	}
	if total != 100 || len(seen) != 7 {
		response.BadRequest(c, "评估维度不能重复，权重合计应为 100%")
		return
	}
	raw, _ := json.Marshal(in.Rules)
	if err := db.Exec("INSERT INTO chn_lifecycle_rules(tenant_id,rules,updated_by) VALUES(?,?::jsonb,?) ON CONFLICT(tenant_id) DO UPDATE SET rules=excluded.rules,updated_by=excluded.updated_by,updated_at=now()", tenant, string(raw), u.ID).Error; err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "channel.lifecycle", tenant, nil)
	response.OK(c, in.Rules)
}
func (s service) operationsBoard(c *gin.Context) {
	var in struct {
		Year   int    `form:"year" binding:"omitempty,min=2000,max=2200"`
		Month  int    `form:"month" binding:"min=0,max=12"`
		Period string `form:"period" binding:"omitempty,oneof=YEAR Q1 Q2 Q3 Q4"`
		Pool   string `form:"pool" binding:"omitempty,oneof=基本盘 高价值"`
	}
	if c.ShouldBindQuery(&in) != nil {
		response.BadRequest(c, "请核对统计时段")
		return
	}
	if in.Year == 0 {
		in.Year = time.Now().In(china).Year()
	}
	if in.Period == "" {
		in.Period = "YEAR"
	}
	if in.Pool == "" {
		in.Pool = "基本盘"
	}
	var partners []partner
	if err := s.query(c).Where("coop_stage<>'公海渠道'").Order("code").Find(&partners).Error; err != nil {
		fail(c, err)
		return
	}
	ctx := c.Request.Context()
	u := shared.CurrentUser(c)
	db := s.db(c)
	type monthKey struct {
		ChannelID   string
		Year, Month int
	}
	type metric struct {
		ChannelID   string
		Year, Month int
		Amount      float64
	}
	rev, opp := map[monthKey]float64{}, map[monthKey]float64{}
	if s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount") && s.deps.Features.IsEnabled(ctx, "sales.projects") && s.deps.Perm.HasAction(ctx, u, "sales.projects", "view") {
		projectScope := s.deps.Perm.ApplyDataScope(db.Table("sal_projects"), u, shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"}).Where("channel_id<>''").Select("id,channel_id,created_at,expected_amount")
		start := time.Date(in.Year-1, 1, 1, 0, 0, 0, 0, china)
		for _, sales := range []bool{false, true} {
			q := db.Table("(?) AS p", projectScope)
			dest, amount, date := opp, "p.expected_amount", "p.created_at"
			if sales {
				if !s.deps.Features.IsEnabled(ctx, "commerce.salesContract") || !s.deps.Perm.HasAction(ctx, u, "commerce.salesContract", "view") {
					continue
				}
				q = q.Joins("JOIN (?) AS s ON s.project_id=p.id", s.query(c).Table("com_sales_contracts").Where("status IN ('履约中','已完成')").Select("project_id,total_amount,coalesce(sealed_at,created_at) AS signed_at"))
				dest, amount, date = rev, "s.total_amount", "s.signed_at"
			}
			var items []metric
			fields := fmt.Sprintf("p.channel_id, extract(year from %s AT TIME ZONE 'Asia/Shanghai') AS year,extract(month from %s AT TIME ZONE 'Asia/Shanghai') AS month,sum(%s)/10000 AS amount", date, date, amount)
			if err := q.Select(fields).Where(date+">=? AND "+date+"<?", start, start.AddDate(2, 0, 0)).Group("1,2,3").Scan(&items).Error; err != nil {
				fail(c, err)
				return
			}
			for _, item := range items {
				dest[monthKey{item.ChannelID, item.Year, item.Month}] = item.Amount
			}
		}
	}
	type point struct {
		Label  string  `json:"label"`
		Target float64 `json:"target"`
		Actual float64 `json:"actual"`
		Rate   float64 `json:"rate"`
	}
	trend := []point{}
	periods := [13]int{}
	for month := 1; month <= 12; month++ {
		q := "Q" + strconv.Itoa((month-1)/3+1)
		if in.Period != "YEAR" && in.Period != q || in.Month > 0 && in.Month != month {
			continue
		}
		label := q
		if in.Period != "YEAR" || in.Month > 0 {
			label = fmt.Sprintf("%d月", month)
		}
		if len(trend) == 0 || trend[len(trend)-1].Label != label {
			trend = append(trend, point{Label: label})
		}
		periods[month] = len(trend)
	}
	pct := func(a, b float64) float64 {
		if b <= 0 {
			return 0
		}
		return round1(100 * a / b)
	}
	var rt, ra, ot, oa, prev, prevOpp, high, total, newTarget, newActual float64
	var buckets [4]int
	var added, pending int
	groups := map[string]int{}
	for _, p := range partners {
		groups[p.TierGroup]++
		if p.TierGroup == "待转化渠道" {
			pending++
		}
		isHigh := p.TierGroup == "高价值渠道"
		included := isHigh || in.Pool == "基本盘" && p.TierGroup == "基本盘渠道"
		t := p.Targets[in.Year]
		var target, actual float64
		for month, index := range periods {
			if index == 0 {
				continue
			}
			value := t.QTargets["Q"+strconv.Itoa((month-1)/3+1)] / 3
			key := monthKey{p.ID, in.Year, month}
			target += value
			actual += rev[key]
			if included {
				tr := &trend[index-1]
				tr.Target += value
				tr.Actual += rev[key]
				oa += opp[key]
				key.Year--
				prev += rev[key]
				prevOpp += opp[key]
			}
		}
		if in.Period == "YEAR" && in.Month == 0 {
			target = t.AnnualTarget
		}
		total += target
		if isHigh {
			high += target
		}
		if p.CreatedAt.In(china).Year() == in.Year {
			added++
			newActual += actual
		}
		factor := 1.
		if in.Month != 0 {
			factor = 1. / 12
		} else if in.Period != "YEAR" {
			factor = .25
		}
		newTarget += factor * t.NewSignTarget
		if !included {
			continue
		}
		rt += target
		ra += actual
		ot += factor * t.OppTarget
		switch {
		case target == 0:
			buckets[3]++
		case actual >= target:
			buckets[0]++
		case actual >= .8*target:
			buckets[1]++
		default:
			buckets[2]++
		}
	}
	for n := range trend {
		v := &trend[n]
		v.Rate = pct(v.Actual, v.Target)
		v.Target = round1(v.Target)
		v.Actual = round1(v.Actual)
	}
	groupRows := []gin.H{}
	for k, v := range groups {
		groupRows = append(groupRows, gin.H{"name": k, "count": v})
	}
	attainment := []gin.H{}
	for i, k := range []string{"over100", "80to100", "under80", "unset"} {
		attainment = append(attainment, gin.H{"key": k, "count": buckets[i], "label": []string{"达标", "稳健", "待追赶", "未设目标"}[i], "color": []string{"#0F8A5F", "#2356D8", "#D97706", "#94A3B8"}[i]})
	}
	response.OK(c, gin.H{"year": in.Year, "period": in.Period, "pool": in.Pool, "revenueTarget": round1(rt), "revenueActual": round1(ra), "revenueRate": pct(ra, rt), "revenueYoyPct": pct(ra-prev, prev), "oppTarget": round1(ot), "oppActual": round1(oa), "oppRate": pct(oa, ot), "oppYoyPct": pct(oa-prevOpp, prevOpp), "highValueTarget": round1(high), "totalPoolTarget": round1(total), "highValueSharePct": pct(high, total), "newSignTarget": round1(newTarget), "newSignActual": round1(newActual), "newSignPartnerCount": added, "pendingConvertCount": pending, "trendPoints": trend, "attainmentBuckets": attainment, "tierGroupCounts": groupRows})
}
