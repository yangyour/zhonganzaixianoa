package analytics

import (
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strconv"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func addOption(values []string, val string) []string {
	if val != "" && !slices.Contains(values, val) {
		return append(values, val)
	}
	return values
}
func matchesFilter(filter, value string) bool {
	return filter == "" || filter == "全部" || filter == "ALL" || filter == value
}
func completion(actual, target float64) float64 {
	if target <= 0 {
		return 0
	}
	return roundOneDecimal(actual * 100 / target)
}

type screenSum struct {
	Amount, Target float64
	Count          int
}

func aggregate(groups map[string]*screenSum, key string, amount, target float64, count int) {
	if groups[key] == nil {
		groups[key] = &screenSum{}
	}
	g := groups[key]
	g.Amount += amount
	g.Target += target
	g.Count += count
}
func ranked(items []gin.H, limit int) []gin.H {
	sort.SliceStable(items, func(i, j int) bool {
		a, b := items[i]["amount"].(float64), items[j]["amount"].(float64)
		if a == b {
			return fmt.Sprint(items[i]) < fmt.Sprint(items[j])
		}
		return a > b
	})
	if limit > 0 && len(items) > limit {
		return items[:limit]
	}
	return items
}

func (m module) distributorScreen(c *gin.Context) {
	ctx := c.Request.Context()
	if !shared.Distributor(ctx) || !m.enabled(ctx, "basics.channel") || !m.enabled(ctx, "commerce.salesContract") {
		response.Forbidden(c, "未开通总代看板")
		return
	}
	b, ok := m.prepare(c)
	if !ok {
		return
	}
	db := m.db(c)
	var rows []struct {
		ID, Name, Level, Region, OwnerID, Owner, DeptID, DeptName, CoopStage, Targets, Brand, Line, ContractMode string
		Yr, Q, N                                                                                                 int
		Amount                                                                                                   float64
	}
	err := db.Raw(`WITH people AS (?), deals AS (
 SELECT coalesce(nullif(s.channel_id,''),p.channel_id) partner_id,s.brand,coalesce(nullif(p.product_line,''),s.brand) line,s.contract_mode,
 extract(year from coalesce(s.sealed_at,s.created_at) at time zone 'Asia/Shanghai') yr,extract(quarter from coalesce(s.sealed_at,s.created_at) at time zone 'Asia/Shanghai') q,
 count(*) n,sum(s.total_amount)/10000 amount FROM com_sales_contracts s JOIN people u ON u.id=s.owner_id
 LEFT JOIN sal_projects p ON p.id=s.project_id WHERE (s.sealed OR s.status IN ('已签约','已生效','履约中','已完成')) GROUP BY 1,2,3,4,5,6)
 SELECT ch.id,ch.name,ch.level,ch.region,ch.owner_id,u.name owner,u.dept_id,u.dept_name,ch.coop_stage,ch.targets::text targets,d.brand,d.line,d.contract_mode,d.yr,d.q,d.n,d.amount
 FROM chn_partners ch JOIN people u ON u.id=ch.owner_id LEFT JOIN deals d ON d.partner_id=ch.id ORDER BY ch.id,d.yr,d.q`, b.People).Scan(&rows).Error
	if err != nil {
		fail(c, err)
		return
	}
	options := map[string][]string{}
	for _, k := range []string{"regions", "brands", "channelLevels", "contractModes", "coopStages", "quarters"} {
		options[k] = []string{"全部"}
	}
	options["quarters"] = append(options["quarters"], "Q1", "Q2", "Q3", "Q4")
	owners := []gin.H{{"id": "全部", "name": "全部"}}
	years := []int{b.Year, b.Year - 1, b.Year - 2}
	seen := map[string]bool{}
	channels, lines, regions, teams, persons := map[string]*screenSum{}, map[string]*screenSum{}, map[string]*screenSum{}, map[string]*screenSum{}, map[string]*screenSum{}
	metadata := map[string]gin.H{}
	var total screenSum
	quarters := [4]screenSum{}
	levels := map[string]gin.H{}
	for _, v := range rows {
		for k, val := range map[string]string{"regions": v.Region, "brands": v.Brand, "channelLevels": v.Level, "contractModes": v.ContractMode, "coopStages": v.CoopStage} {
			options[k] = addOption(options[k], val)
		}
		if !seen[v.OwnerID] {
			owners = append(owners, gin.H{"id": v.OwnerID, "name": v.Owner})
			seen[v.OwnerID] = true
		}
		if v.Yr > 0 && !slices.Contains(years, v.Yr) {
			years = append(years, v.Yr)
		}
		if !matchesFilter(c.Query("region"), v.Region) || !matchesFilter(c.Query("ownerId"), v.OwnerID) || !matchesFilter(c.Query("channelLevel"), v.Level) || !matchesFilter(c.Query("coopStage"), v.CoopStage) || !matchesFilter(c.Query("brand"), v.Brand) || !matchesFilter(c.Query("contractMode"), v.ContractMode) {
			continue
		}
		if levels[v.Level] == nil {
			levels[v.Level] = gin.H{"level": v.Level, "y2024": 0.0, "y2025": 0.0, "y2026": 0.0}
		}
		if v.Yr >= 2024 && v.Yr <= 2026 {
			key := "y" + strconv.Itoa(v.Yr)
			levels[v.Level][key] = levels[v.Level][key].(float64) + v.Amount
		}
		if channels[v.ID] == nil {
			var targets map[int]struct {
				AnnualTarget float64
				QTargets     map[string]float64
			}
			if err = json.Unmarshal([]byte(v.Targets), &targets); err != nil {
				fail(c, err)
				return
			}
			t := targets[b.Year]
			target := t.AnnualTarget
			for i := range quarters {
				k := "Q" + strconv.Itoa(i+1)
				v, ok := t.QTargets[k]
				if !ok {
					v = t.AnnualTarget / 4
				}
				quarters[i].Target += v
				if b.Period == k {
					target = v
				}
			}
			metadata["c"+v.ID] = gin.H{"id": v.ID, "name": v.Name, "level": v.Level, "region": v.Region}
			metadata["p"+v.OwnerID] = gin.H{"userId": v.OwnerID, "userName": v.Owner, "deptName": v.DeptName, "region": v.Region}
			metadata["t"+v.DeptID] = gin.H{"deptName": v.DeptName, "leadName": ""}
			head := 0
			if persons[v.OwnerID] == nil {
				head = 1
			}
			aggregate(channels, v.ID, 0, target, 0)
			aggregate(regions, v.Region, 0, target, 1)
			aggregate(teams, v.DeptID, 0, target, head)
			aggregate(persons, v.OwnerID, 0, target, 0)
			total.Target += target
		}
		if v.Yr != b.Year || v.Q < 1 || v.Q > 4 {
			continue
		}
		quarters[v.Q-1].Amount += v.Amount
		if b.Period != "YEAR" && b.Period != "Q"+strconv.Itoa(v.Q) {
			continue
		}
		total.Amount += v.Amount
		total.Count += v.N
		aggregate(channels, v.ID, v.Amount, 0, v.N)
		aggregate(regions, v.Region, v.Amount, 0, 0)
		aggregate(teams, v.DeptID, v.Amount, 0, 0)
		aggregate(persons, v.OwnerID, v.Amount, 0, v.N)
		key := v.Line + "\x00" + v.Brand
		aggregate(lines, key, v.Amount, 0, v.N)
		metadata["l"+key] = gin.H{"line": v.Line, "brand": v.Brand}
	}
	groups := func(kind string, items map[string]*screenSum, limit int) []gin.H {
		out := []gin.H{}
		for k, v := range items {
			row := metadata[kind+k]
			if kind == "r" {
				row = gin.H{"region": k}
			}
			row["amount"] = v.Amount
			row["target"] = v.Target
			row["pct"] = completion(v.Amount, v.Target)
			switch kind {
			case "r":
				row["channelCount"] = v.Count
			case "t":
				row["headcount"] = v.Count
			case "l":
				row["count"] = v.Count
				row["sharePct"] = completion(v.Amount, total.Amount)
			default:
				row["dealCount"] = v.Count
				row["completionPct"] = row["pct"]
			}
			out = append(out, row)
		}
		return ranked(out, limit)
	}
	trend, compare, buckets := []gin.H{}, []gin.H{}, []gin.H{}
	for i, v := range quarters {
		trend = append(trend, gin.H{"quarter": "Q" + strconv.Itoa(i+1), "target": v.Target, "actual": v.Amount, "completionPct": completion(v.Amount, v.Target)})
	}
	for _, v := range levels {
		compare = append(compare, v)
	}
	sort.Slice(compare, func(i, j int) bool { return compare[i]["level"].(string) < compare[j]["level"].(string) })
	if m.enabled(ctx, "operation.renewal") {
		var renew []struct {
			Bucket         int
			Following, Won float64
			N              int
		}
		err = db.Raw(`SELECT width_bucket(estimated_amount,ARRAY[5000,20000,50000,100000]::numeric[]) bucket,
   sum(estimated_amount) FILTER(WHERE stage NOT IN ('续费成功','已续费','已签约','已弃续','弃续'))/10000 following,
   sum(estimated_amount) FILTER(WHERE stage IN ('续费成功','已续费','已签约'))/10000 won,count(*) n
   FROM op_renewal_projects o JOIN (?) u ON o.owner_id=u.id WHERE target_year=? AND service_end>=? AND service_end<?
   AND (?='' OR o.owner_id=?) AND (?='' OR vendor_brand=?) GROUP BY 1`, b.People, b.Year, b.Start, b.End, c.Query("ownerId"), c.Query("ownerId"), c.Query("brand"), c.Query("brand")).Scan(&renew).Error
		if err != nil {
			fail(c, err)
			return
		}
		for i, label := range []string{"5K以下", "5K-2W", "2W-5W", "5W-10W", "10W+"} {
			item := gin.H{"bucket": label, "followingAmount": 0, "wonAmount": 0, "count": 0}
			for _, r := range renew {
				if i == r.Bucket {
					item["followingAmount"] = r.Following
					item["wonAmount"] = r.Won
					item["count"] = r.N
				}
			}
			buckets = append(buckets, item)
		}
	}
	filters := gin.H{"owners": owners, "years": years}
	for k, v := range options {
		filters[k] = v
	}
	response.OK(c, gin.H{"summary": gin.H{"targetAmount": total.Target, "actualAmount": total.Amount, "completionPct": completion(total.Amount, total.Target), "activeChannelCount": len(channels), "dealCount": total.Count},
		"top10Channels": groups("c", channels, 10), "top10ProductLines": groups("l", lines, 10), "quarterlyTrend": trend, "byRegion": groups("r", regions, 0), "byTeam": groups("t", teams, 0), "byPerson": groups("p", persons, 0), "channelLevelYearlyCompare": compare, "renewalAmountBuckets": buckets, "filterOptions": filters})
}
