package synergy

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

func round1(v float64) float64 { return math.Round(v*10) / 10 }
func rate(n, d float64) float64 {
	if d <= 0 || math.IsInf(d, 0) {
		return 0
	}
	v := round1(n * 100 / d)
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}
func pct(n, d int) float64 { return rate(float64(n), float64(d)) }

type fact map[string]any

func (f fact) text(keys ...string) string {
	for _, k := range keys {
		if s, ok := f[k].(string); ok && s != "" {
			return s
		}
	}
	return ""
}
func (f fact) num(k string) float64 { v, _ := f[k].(float64); return v }
func (f fact) flag(k string) bool   { return f[k] == true }
func (f fact) owner() string {
	return f.text("ownerId", "salesOwnerId", "owner", "salesOwner", "ownerName")
}
func (f fact) signed() bool {
	return f.text("projectStatus", "status") == "签约" || f.text("stage") == "合同签约"
}
func (f fact) done() bool {
	switch f.text("status") {
	case "已完成", "完成", "已闭环", "已结清":
		return true
	}
	return false
}

type dataSet map[string][]fact

// 只读取当前页面需要的列。各业务域分期上线，缺表返回空集，已上线表的查询错误必须上抛。
const commonFields = "id owner_id owner_name owner dept_id dept_name dept sales_owner_id sales_owner pre_sales_owner_id pre_sales_owner after_sales_owner_id after_sales_owner engineer_id engineer status date"

var sources = map[string]string{
	"tgt_sales_targets":      "year product_target_wan renew_target_wan strategic_target_wan",
	"tgt_quarter_ratios":     "year q1 q2 q3 q4",
	"chn_partners":           "year actual_amount",
	"sal_projects":           "code name customer_name brand stage project_status expected_sign_date expected_amount risk_type strategy_plan win_status follow_mode operation_mode is_key_project stagnant_days stage_stay_days stage_entered_at tech_approved has_proposal_file proposal_file_name",
	"com_sales_contracts":    "sign_date amount received_amount progress brand business_type erp_synced due_date accurate timely",
	"com_purchase_orders":    "order_date amount paid_amount progress due_date",
	"com_loan_contracts":     "",
	"crm_customers":          "name tier last_visit_at is_msp_client satisfaction industry1 msp_tenant_code project_count total_amount unfollowed_days",
	"srv_tickets_400":        "progress",
	"srv_msp_synced_tickets": "",
	"del_pmp_orders":         "pmp_review_scores",
	"syn_daily_reports":      "report_date work_mode",
	"syn_business_trainings": "",
	"syn_expense_accounts":   "amount",
}

func sourceList(role string) []string {
	switch role {
	case "portal":
		return []string{"tgt_sales_targets", "tgt_quarter_ratios", "chn_partners", "com_sales_contracts", "sal_projects"}
	case "sales":
		return []string{"sal_projects", "crm_customers", "com_sales_contracts", "tgt_sales_targets", "srv_tickets_400", "syn_daily_reports", "syn_business_trainings", "syn_expense_accounts"}
	case "presales":
		return []string{"sal_projects", "syn_business_trainings"}
	case "aftersales":
		return []string{"crm_customers", "del_pmp_orders", "srv_tickets_400", "srv_msp_synced_tickets"}
	case "business":
		return []string{"com_sales_contracts", "com_purchase_orders", "com_loan_contracts"}
	}
	return nil
}

func periodStart(now time.Time, period string) time.Time {
	month := time.January
	if period == "month" {
		month = now.Month()
	} else if period == "quarter" {
		month = (now.Month()-1)/3*3 + 1
	}
	return time.Date(now.Year(), month, 1, 0, 0, 0, 0, china)
}

func firstColumn(cols map[string]bool, keys ...string) string {
	for _, key := range keys {
		if cols[key] {
			return key
		}
	}
	return ""
}

func (m *Module) load(c *gin.Context, role, period string, now time.Time) (dataSet, error) {
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	db := m.db(ctx)
	tables := sourceList(role)
	var columns []struct{ TableName, ColumnName string }
	err := db.Raw(`SELECT table_name,column_name FROM information_schema.columns
 WHERE table_schema=current_schema() AND table_name IN ?`, tables).Scan(&columns).Error
	if err != nil {
		return nil, err
	}
	schema := map[string]map[string]bool{}
	for _, col := range columns {
		if schema[col.TableName] == nil {
			schema[col.TableName] = map[string]bool{}
		}
		schema[col.TableName][col.ColumnName] = true
	}
	commerce := m.deps.Features == nil || m.deps.Features.IsEnabled(ctx, "commerce.salesContract")
	start := periodStart(now, period)
	end := start.AddDate(0, map[string]int{"year": 12, "month": 1, "quarter": 3}[period], 0)
	data := dataSet{}
	for _, table := range tables {
		cols := schema[table]
		data[table] = []fact{}
		if cols == nil || (!commerce && table == "com_sales_contracts") || (role == "portal" && table == "sal_projects" && commerce && schema["com_sales_contracts"] != nil) {
			continue
		}
		q := db.Table(table)
		owner := firstColumn(cols, "owner_id", "sales_owner_id", "engineer_id", "owner", "sales_owner", "engineer")
		if role != "portal" {
			if owner == "" && !u.IsAdmin {
				continue
			}
			q = m.scopeFacts(q, u, cols, owner)
			if filter := c.Query("owner"); filter != "" && filter != "全部可见" {
				names := []string{}
				for _, k := range []string{owner, "owner_name", "sales_owner", "engineer"} {
					if cols[k] {
						names = append(names, k)
					}
				}
				if role == "presales" || table == "crm_customers" {
					for _, k := range []string{"pre_sales_owner_id", "pre_sales_owner", "after_sales_owner_id", "after_sales_owner"} {
						if cols[k] {
							names = append(names, k)
						}
					}
				}
				if len(names) == 0 {
					continue
				}
				q = q.Where("? IN ("+strings.Join(names, ",")+")", filter)
			}
		}
		if cols["year"] {
			q = q.Where("year=?", now.Year())
		}
		if date := firstColumn(cols, "report_date", "expected_sign_date", "sign_date", "order_date", "date"); date != "" {
			q = q.Where(date+">=? AND "+date+"<?", start.Format(time.DateOnly), end.Format(time.DateOnly))
		}
		fields := []string{}
		for _, key := range strings.Fields(commonFields + " " + sources[table]) {
			if cols[key] {
				parts := strings.Split(key, "_")
				for i := 1; i < len(parts); i++ {
					parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
				}
				fields = append(fields, key+` AS "`+strings.Join(parts, "")+`"`)
			}
		}
		if len(fields) == 0 {
			continue
		}
		if cols["id"] {
			q = q.Order("id")
		}
		var raw string
		if err := db.Raw("SELECT COALESCE(json_agg(src),'[]')::text FROM (?) src", q.Select(strings.Join(fields, ","))).Row().Scan(&raw); err != nil {
			return nil, err
		}
		var rows []fact
		if err := json.Unmarshal([]byte(raw), &rows); err != nil {
			return nil, err
		}
		data[table] = rows
	}
	if !commerce || schema["com_sales_contracts"] == nil {
		data["projectFallback"] = data["sal_projects"]
		for _, p := range data["sal_projects"] {
			if p.signed() {
				data["com_sales_contracts"] = append(data["com_sales_contracts"], fact{"ownerId": p.owner(), "amount": p.num("expectedAmount"), "brand": p.text("brand"), "date": p["expectedSignDate"]})
			}
		}
	}
	return data, nil
}

func (m *Module) scopeFacts(q *gorm.DB, u *shared.AuthUser, cols map[string]bool, owner string) *gorm.DB {
	col := func(names ...string) string {
		if s := firstColumn(cols, names...); s != "" {
			return s
		}
		return owner
	}
	return m.deps.Perm.ApplyDataScope(q, u, shared.ScopeColumns{
		OwnerCol: owner, DeptCol: col("dept_id"),
		SalesCol:       col("sales_owner_id", "sales_owner"),
		PreSalesCol:    col("pre_sales_owner_id", "pre_sales_owner"),
		AfterSalesCol:  col("after_sales_owner_id", "after_sales_owner"),
		CollabArrayCol: col("collaborators"),
	})
}

type rank struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Subtitle string  `json:"subtitle"`
	Actual   float64 `json:"actualWan"`
	Target   float64 `json:"targetWan"`
	Value    float64 `json:"value"`
}

func ranks(groups map[string]*rank) ([]rank, float64) {
	rows := make([]rank, 0, len(groups))
	sum := 0.0
	for _, r := range groups {
		r.Value = rate(r.Actual, r.Target)
		r.Subtitle = fmt.Sprintf("¥%.0f万 / %.0f万", r.Actual, r.Target)
		sum += r.Value
		rows = append(rows, *r)
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Value == rows[j].Value {
			return rows[i].ID < rows[j].ID
		}
		return rows[i].Value > rows[j].Value
	})
	if len(rows) == 0 {
		return rows, 0
	}
	return rows, round1(sum / float64(len(rows)))
}

func portalStats(data dataSet, period string, now time.Time) gin.H {
	weight, channelWeight := 1.0, 1.0
	if period == "quarter" {
		quarter := int(now.Month()-1) / 3
		weight = []float64{.15, .15, .30, .40}[quarter]
		if ratios := data["tgt_quarter_ratios"]; len(ratios) > 0 {
			weight = ratios[0].num(fmt.Sprintf("q%d", quarter+1)) / 100
		}
		channelWeight = .35
	}
	var signed, strategic, received, direct, target, strategicTarget float64
	// 按签约日期分六段累计，未标日期的渠道业绩只计入最新一期。
	var trend [6][4]float64
	start := periodStart(now, period)
	end := start.AddDate(1, 0, 0)
	if period == "quarter" {
		end = start.AddDate(0, 3, 0)
	}
	amounts := map[string]float64{}
	for _, c := range data["com_sales_contracts"] {
		a := c.num("amount") / 10000
		amounts[c.owner()] += a
		direct += a
		signed += a
		s := 0.0
		switch c.text("brand") {
		case "深信服", "华为", "长亭", "安恒":
			s = a
		}
		paid := c.num("receivedAmount") / 10000
		if c["receivedAmount"] == nil {
			paid = a * c.num("progress") / 100
		}
		strategic += s
		received += paid
		slot := 5
		if d := c.text("signDate", "date"); len(d) >= 10 {
			if t, err := time.ParseInLocation(time.DateOnly, d[:10], china); err == nil && !t.Before(start) && t.Before(end) {
				slot = int(t.Sub(start) * 6 / end.Sub(start))
			}
		}
		for j := slot; j < 6; j++ {
			trend[j][0] += a
			trend[j][1] += s
			trend[j][2] += paid
			trend[j][3] += a
		}
	}
	for _, c := range data["chn_partners"] {
		a := c.num("actualAmount") * channelWeight
		amounts[c.owner()] += a
		signed += a
		strategic += a * .45
	}
	people, teams := map[string]*rank{}, map[string]*rank{}
	for _, t := range data["tgt_sales_targets"] {
		id, name := t.owner(), t.text("ownerName", "owner", "salesOwner", "ownerId")
		dept := strings.Split(t.text("deptName", "dept", "deptId"), "（")[0]
		k := t.text("deptId")
		if k == "" {
			k = dept
		}
		goal := (t.num("productTargetWan") + t.num("renewTargetWan")) * weight
		target += goal
		strategicTarget += t.num("strategicTargetWan") * weight
		if teams[k] == nil {
			teams[k] = &rank{ID: "dept-" + k, Name: dept}
		}
		if people[id] == nil {
			a := amounts[id]
			if name != id {
				a += amounts[name]
			}
			people[id] = &rank{ID: "emp-" + id, Name: name, Actual: a}
			teams[k].Actual += a
		}
		people[id].Target += goal
		teams[k].Target += goal
	}
	personal, pm := ranks(people)
	team, tm := ranks(teams)
	metrics := []gin.H{}
	_, fallback := data["projectFallback"]
	trend[5] = [4]float64{signed, strategic, received, direct}
	for i, pair := range [][2]float64{{signed, target}, {strategic, strategicTarget}, {received, direct}} {
		title := []string{"销售目标完成率", "战略产品完成率", "公司回款完成率"}[i]
		if period == "quarter" {
			title = []string{"本季销售完成率", "本季战略产品率", "本季回款完成率"}[i]
		}
		spark := make([]float64, 6)
		for j, point := range trend {
			denom := pair[1]
			if i == 2 {
				denom = point[3]
			}
			spark[j] = rate(point[i], denom)
		}
		to := []string{"/application/analysis/salesBoardQuarterlyStatistics", "/application/analysis/strategicProductsStatistics", "/application/commerce/contractsOverview"}[i]
		if i == 2 && fallback {
			to = "/application/sales/projectManage"
		}
		metrics = append(metrics, gin.H{"key": []string{"sales", "strategic", "collection"}[i], "title": title, "actualWan": pair[0], "targetWan": pair[1], "rate": rate(pair[0], pair[1]), "hasTarget": pair[1] > 0, "sparkline": spark, "to": to})
	}
	return gin.H{"period": period, "metrics": metrics, "salesRate": metrics[0]["rate"], "strategicRate": metrics[1]["rate"], "collectRate": metrics[2]["rate"],
		"degradedFromProjects": fallback, "personalRankings": personal, "teamRankings": team, "personalMean": pm, "teamMean": tm}
}
func (m *Module) overview(c *gin.Context) {
	period := c.DefaultQuery("period", "year")
	if period != "year" && period != "quarter" {
		finish(c, nil, errInvalid)
		return
	}
	now := nowCN()
	data, err := m.load(c, "portal", period, now)
	if err != nil {
		finish(c, nil, err)
		return
	}
	out := portalStats(data, period, now)
	out["articles"], err = m.articles(c, true)
	finish(c, out, err)
}

func funnel(projects []fact) ([]gin.H, float64) {
	rows := []gin.H{}
	weighted := 0.0
	for i, stage := range []string{"需求挖掘", "方案评估", "项目立项", "采购准备", "采购执行", "项目中标", "合同签约"} {
		win := []float64{20, 30, 50, 60, 70, 90, 100}[i]
		count, amount := 0, 0.0
		for _, p := range projects {
			if p.text("stage") == stage && p.text("projectStatus", "status") != "丢单" {
				count++
				amount += p.num("expectedAmount")
			}
		}
		wan := math.Round(amount/100) / 100
		forecast := math.Round(wan*win) / 100
		weighted += forecast
		rows = append(rows, gin.H{"stage": stage, "winRate": win, "count": count, "amountWan": wan, "weightedAmountWan": forecast})
	}
	return rows, math.Round(weighted*100) / 100
}

func salesStats(data dataSet) gin.H {
	overdue, key, following := []fact{}, []fact{}, []fact{}
	var lead, quote, withOpp, withRev, stale, visits, calls, done, open, late int
	var amount, goal, contracts, cost float64
	for _, p := range data["sal_projects"] {
		amount += p.num("expectedAmount")
		switch p.text("followMode") {
		case "主导项目":
			lead++
		case "选型报价":
			quote++
		}
		if p.text("projectStatus", "status") != "跟单中" {
			continue
		}
		following = append(following, p)
		if p.num("stagnantDays") > 15 {
			overdue = append(overdue, p)
		}
		if w := p.text("winStatus"); w == "必签" || w == "可控" {
			key = append(key, p)
		}
	}
	sort.SliceStable(overdue, func(i, j int) bool { return overdue[i].num("stagnantDays") > overdue[j].num("stagnantDays") })
	sort.SliceStable(key, func(i, j int) bool { return key[i].num("expectedAmount") > key[j].num("expectedAmount") })
	if len(key) == 0 {
		key = following
	}
	for _, c := range data["crm_customers"] {
		if c.num("projectCount") > 0 {
			withOpp++
		}
		if c.num("totalAmount") > 0 {
			withRev++
		}
		if c.num("unfollowedDays") > 15 {
			stale++
		}
	}
	for _, r := range data["syn_daily_reports"] {
		switch r.text("workMode") {
		case "现场上门":
			visits++
		case "远程电话":
			calls++
		}
		if r.done() {
			done++
		}
	}
	for _, r := range data["srv_tickets_400"] {
		if !r.done() {
			open++
			if r.num("progress") < 50 {
				late++
			}
		}
	}
	for _, r := range data["tgt_sales_targets"] {
		goal += r.num("productTargetWan") + r.num("renewTargetWan")
	}
	for _, r := range data["com_sales_contracts"] {
		contracts += r.num("amount") / 10000
	}
	for _, r := range data["syn_expense_accounts"] {
		cost += r.num("amount") / 10000
	}
	n := len(data["sal_projects"])
	return gin.H{"overdueProjectList": overdue, "overdueProjects": len(overdue), "keyFollowingProjects": key, "overdueCustomers": stale,
		"activeCustWithOpp": withOpp, "activeCustWithRev": withRev, "leadModePct": pct(lead, n), "quoteModePct": pct(quote, n), "coopModePct": pct(n-lead-quote, n),
		"onsiteVisits": visits, "remoteCalls": calls, "newProjWan": math.Round(amount / 10000), "targetAchievePct": math.Min(100, math.Round(rate(contracts, goal))),
		"custConvPct": math.Min(100, math.Round(pct(withRev, withOpp))), "expenseRatioPct": rate(cost, contracts), "totalExpenseWan": round1(cost),
		"trainingCount": len(data["syn_business_trainings"]), "todayPlanCount": len(data["syn_daily_reports"]), "todayDoneCount": done, "openTicketCount": open, "overdueTicketCount": late}
}

func presales(data dataSet, now time.Time) gin.H {
	var signed, tech, proposal, fast, mid, slow int
	var totalAmt, signedAmt float64
	following, tracker := []fact{}, []gin.H{}
	for _, p := range data["sal_projects"] {
		a := p.num("expectedAmount")
		totalAmt += a
		if p.signed() {
			signed++
			signedAmt += a
		} else if p.text("projectStatus", "status") == "跟单中" {
			following = append(following, p)
		}
		if p.flag("techApproved") {
			tech++
		}
		if p.flag("hasProposalFile") {
			proposal++
		}
		days := p.num("stageStayDays")
		if p["stageStayDays"] == nil {
			t, err := time.Parse(time.RFC3339, p.text("stageEnteredAt"))
			if err != nil || t.After(now) {
				continue
			}
			days = math.Floor(now.Sub(t).Hours() / 24)
		}
		state := "emerald"
		switch {
		case days < 3:
			fast++
		case days <= 5:
			mid++
			state = "brand"
		default:
			slow++
			state = "amber"
		}
		if len(tracker) < 18 {
			detail := "方案推进中"
			if p.flag("techApproved") {
				detail = "技术已认可"
			}
			tracker = append(tracker, gin.H{"id": p["id"], "label": p.text("name") + "（" + p.text("stage") + "）", "status": state, "detail": fmt.Sprintf("当前停留 %.0f 天 · %s", days, detail)})
		}
	}
	n, timed := len(data["sal_projects"]), fast+mid+slow
	return gin.H{"presalesTrackerItems": tracker, "preSalesStats": gin.H{
		"totalCount": n, "following": following, "signedCount": signed, "winAmtRate": rate(signedAmt, totalAmt), "winCountRate": pct(signed, n),
		"techOkRate": pct(tech, n), "techOkCount": tech, "proposalCount": proposal, "trainingCount": len(data["syn_business_trainings"]),
		"signedAmtWan": round1(signedAmt / 10000), "totalAmtWan": round1(totalAmt / 10000), "lt3Cnt": fast, "d3to5Cnt": mid, "gt5Cnt": slow,
		"lt3Pct": pct(fast, timed), "d3to5Pct": pct(mid, timed), "gt5Pct": pct(slow, timed), "slaPassRate": pct(fast+mid, timed)}}
}

func active(rows []fact) int {
	n := 0
	for _, r := range rows {
		if !r.done() {
			n++
		}
	}
	return n
}
func aftersales(data dataSet) gin.H {
	totals := map[string]float64{}
	counts := map[string]int{}
	for _, d := range data["del_pmp_orders"] {
		scores, _ := d["pmpReviewScores"].([]any)
		for _, v := range scores {
			s, _ := v.(map[string]any)
			label, _ := s["label"].(string)
			score, ok := s["score"].(float64)
			if ok {
				totals[label] += score
				counts[label]++
			}
		}
	}
	for _, c := range data["crm_customers"] {
		if s, ok := c["satisfaction"].(float64); ok {
			totals["客户"] += s
			counts["客户"]++
		}
	}
	scores := []gin.H{}
	sum := 0.0
	for _, label := range []string{"及时性", "推荐度", "解决问题", "专业技能", "服务态度"} {
		key := label
		if counts[key] == 0 {
			key = "客户"
		}
		score := 0.0
		if counts[key] > 0 {
			score = math.Round(totals[key]*100/float64(counts[key])) / 100
		}
		scores = append(scores, gin.H{"label": label, "score": score})
		sum += score
	}
	return gin.H{"afterSalesScores": scores, "avgAfterSalesScore": math.Round(sum*20) / 100, "activeDeliveries": active(data["del_pmp_orders"]),
		"active400": active(data["srv_tickets_400"]), "activeMsp": active(data["srv_msp_synced_tickets"]), "mspTotal": len(data["srv_msp_synced_tickets"]), "scopedCustomers": data["crm_customers"]}
}

func business(data dataSet, now time.Time) gin.H {
	sc, pc := data["com_sales_contracts"], data["com_purchase_orders"]
	stats := gin.H{"pendingSales": active(sc), "pendingPurchase": active(pc), "pendingLoans": active(data["com_loan_contracts"]), "salesTotal": len(sc), "purchaseTotal": len(pc), "donePurchase": len(pc) - active(pc)}
	today, limit := now.Format(time.DateOnly), now.AddDate(0, 0, 7).Format(time.DateOnly)
	var stages [6]int
	var quality [2]struct {
		count, accurate, timely, checked, timed int
		amount                                  float64
	}
	var total float64
	var synced int
	for _, r := range sc {
		total += r.num("amount")
		if r.flag("erpSynced") {
			synced++
		}
		p := r.num("progress")
		switch {
		case r.done():
			stages[0]++
		case p >= 70:
			stages[1]++
		case p >= 50:
			stages[2]++
		case p >= 30:
			stages[3]++
		case p > 10:
			stages[4]++
		default:
			stages[5]++
		}
		q := &quality[0]
		if r.text("businessType") == "过单" {
			q = &quality[1]
		}
		q.count++
		q.amount += r.num("amount")
		if r["accurate"] != nil {
			q.checked++
			if r.flag("accurate") {
				q.accurate++
			}
		}
		if r["timely"] != nil {
			q.timed++
			if r.flag("timely") {
				q.timely++
			}
		}
	}
	for i, k := range []string{"selfOwned", "passThrough"} {
		q := quality[i]
		stats[k+"Count"] = q.count
		stats[k+"Wan"] = round1(q.amount / 10000)
		stats[k+"Pct"] = math.Round(pct(q.count, len(sc)))
		stats[k+"AccuracyRate"] = pct(q.accurate, q.checked)
		stats[k+"TimelyRate"] = pct(q.timely, q.timed)
	}
	salesDonut := []gin.H{}
	for i, k := range []string{"doneSales", "waitPay", "waitInvoice", "waitDeliver", "waitProc", "waitApprove"} {
		stats[k] = stages[i]
		if stages[i] > 0 {
			salesDonut = append(salesDonut, gin.H{"name": []string{"已完成", "待核销收款", "待开票归档", "待出库交付", "待采购处理", "待审批启动"}[i], "value": stages[i]})
		}
	}
	stats["totalSalesAmtWan"] = round1(total / 10000)
	stats["erpSyncPct"] = pct(synced, len(sc))
	stats["closedRatePct"] = pct(stages[0], len(sc))
	bars := []gin.H{}
	for i, rows := range [][]fact{sc, pc} {
		prefix := []string{"ar", "ap"}[i]
		paid := []string{"receivedAmount", "paidAmount"}[i]
		var amounts [2]float64
		var counts [2]int
		for _, r := range rows {
			due := r.text("dueDate")
			if len(due) < 10 || r.done() {
				continue
			}
			due = due[:10]
			if !validDate(due) || due > limit {
				continue
			}
			left := r.num("amount") - r.num(paid)
			if r[paid] == nil {
				left = r.num("amount") * (100 - r.num("progress")) / 100
			}
			if left <= 0 {
				continue
			}
			idx := 0
			if due < today {
				idx = 1
			}
			amounts[idx] += left
			counts[idx]++
		}
		for j, suffix := range []string{"DueSoon", "Overdue"} {
			k := prefix + suffix
			wan := round1(amounts[j] / 10000)
			stats[k+"Cnt"] = counts[j]
			stats[k+"Wan"] = wan
			bars = append(bars, gin.H{"key": k, "amountWan": wan, "count": counts[j]})
		}
		if i == 0 {
			stats["overdueCntPct"] = math.Round(pct(counts[1], len(sc)))
			stats["overdueAmtPct"] = math.Min(100, math.Round(rate(amounts[1], total)))
		}
	}
	return gin.H{"bizStats": stats, "arApAlerts": bars, "salesDonutData": salesDonut, "purchaseDonutData": []gin.H{{"name": "已完成", "value": stats["donePurchase"]}, {"name": "执行中", "value": stats["pendingPurchase"]}}}
}

func (m *Module) dashboard(c *gin.Context) {
	role, period := c.Param("role"), c.DefaultQuery("period", "year")
	if sourceList(role) == nil || role == "portal" || (period != "year" && period != "quarter" && period != "month") {
		finish(c, nil, errInvalid)
		return
	}
	now := nowCN()
	data, err := m.load(c, role, period, now)
	if err != nil {
		finish(c, nil, err)
		return
	}
	var out gin.H
	switch role {
	case "sales":
		out = gin.H{"salesStats": salesStats(data)}
	case "presales":
		out = presales(data, now)
	case "aftersales":
		out = aftersales(data)
	case "business":
		out = business(data, now)
	}
	if role == "sales" || role == "presales" {
		out["funnelMetrics"], out["weightedForecastWan"] = funnel(data["sal_projects"])
	}
	out["role"], out["period"] = role, period
	out["owner"], out["syncedAt"] = c.DefaultQuery("owner", "全部可见"), now
	summary := gin.H{}
	fields := out
	for _, key := range []string{"salesStats", "bizStats", "preSalesStats"} {
		if stats, ok := out[key].(gin.H); ok {
			fields = stats
		}
	}
	for k, v := range fields {
		switch v.(type) {
		case int, float64:
			summary[k] = v
		}
	}
	out["summary"] = summary
	out["projectCount"], out["salesContractCount"] = len(data["sal_projects"]), len(data["com_sales_contracts"])
	finish(c, out, nil)
}
