package commerce

import (
	"cmp"
	"math"
	"slices"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type workload struct {
	UserID    string `json:"userId"`
	UserName  string `json:"userName"`
	Normal    int    `json:"normalSalesCount"`
	Abnormal  int    `json:"abnormalSalesCount"`
	Purchases int    `json:"purchaseCount"`
	Loans     int    `json:"loanCount"`
	Total     int    `json:"totalCount"`
}
type stageCount struct {
	Stage  string `json:"stage"`
	Count  int    `json:"count"`
	Amount money  `json:"amount"`
}

type breakdown []stageCount

func (b *breakdown) add(stage string, amount money) {
	for i := range *b {
		if (*b)[i].Stage == stage {
			(*b)[i].Count++
			(*b)[i].Amount += amount
			return
		}
	}
	*b = append(*b, stageCount{stage, 1, amount})
}

func boardDates(c *gin.Context, grain string, now time.Time) (string, string, error) {
	today := formatDateOnly(now)
	switch grain {
	case "WEEK":
		return formatDateOnly(now.In(beijing).AddDate(0, 0, -6)), today, nil
	case "MONTH":
		return today[:7] + "-01", today, nil
	case "YEAR":
		return today[:4] + "-01-01", today, nil
	case "CUSTOM":
		start, end := c.Query("startDate"), c.Query("endDate")
		if (start == "" || validDay(start)) && (end == "" || validDay(end) && start <= end) {
			return start, end, nil
		}
	}
	return "", "", badRequest("请检查统计周期与起止日期")
}

func boardOptions(opts map[string]string) []gin.H {
	out := []gin.H{}
	for id, name := range opts {
		if id != "" {
			out = append(out, gin.H{"id": id, "name": name})
		}
	}
	slices.SortFunc(out, func(a, b gin.H) int { return cmp.Compare(a["id"].(string), b["id"].(string)) })
	return out
}

func (m module) commerceBoard(c *gin.Context) {
	now := time.Now()
	grain := c.DefaultQuery("granularity", "MONTH")
	start, end, err := boardDates(c, grain, now)
	if err != nil {
		reply(c, nil, err)
		return
	}
	inRange := func(date string) bool { return date >= start && (end == "" || date <= end) }
	ctx := c.Request.Context()
	f := m.flags(ctx)
	u := shared.CurrentUser(c)
	db := m.db(c)
	channel := m.deps.Features.IsEnabled(ctx, "basics.channel")
	canSeeCost := m.unmasked(c)
	work := map[string]*workload{}
	channels, customers, handlers := map[string]string{}, map[string]string{}, map[string]string{}
	handler := func(id, name string) *workload {
		if work[id] == nil {
			work[id] = &workload{UserID: id, UserName: name}
		}
		work[id].Total++
		return work[id]
	}
	var salesCount, purchaseCount, loanCount, abnormal int
	var salesAmount, purchaseAmount, receivable money
	saleStages, purchaseStages := breakdown{}, breakdown{}
	var sales []contract
	if err = m.contracts(db, u, f).Order("c.id").Find(&sales).Error; err != nil {
		reply(c, nil, err)
		return
	}
	rules, err := loadCommerce(db)
	if err != nil {
		reply(c, nil, err)
		return
	}
	scoped := map[string]contract{}
	for _, s := range sales {
		if !channel {
			s.ChannelID, s.ChannelName = "", ""
		}
		if s.CommerceHandlerID == "" {
			s.CommerceHandlerID, s.CommerceHandlerName = s.OwnerID, s.OwnerName
		}
		channels[s.ChannelID], customers[s.CustomerID], handlers[s.CommerceHandlerID] = s.ChannelName, s.CustomerName, s.CommerceHandlerName
		if !matchQuery(c, "channelId", s.ChannelID) || !matchQuery(c, "customerId", s.CustomerID) {
			continue
		}
		scoped[s.ID] = s
		if !inRange(formatDateOnly(s.CreatedAt)) || !matchQuery(c, "handlerId", s.CommerceHandlerID) {
			continue
		}
		s.advance(f)
		s.warn(now, rules.OverdueWarningDays)
		saleStages.add(s.FulfillmentNode, s.TotalAmount)
		salesCount++
		salesAmount += s.TotalAmount
		receivable += max(0, s.TotalAmount-s.ReceivedAmount)
		w := handler(s.CommerceHandlerID, s.CommerceHandlerName)
		if s.IsAbnormal || s.Warning != "" {
			abnormal++
			w.Abnormal++
		} else {
			w.Normal++
		}
	}
	if f.purchase && !m.purchaseDenied(c) {
		var orders []purchase
		if err = m.purchaseQuery(c).Order("p.id").Find(&orders).Error; err != nil {
			reply(c, nil, err)
			return
		}
		for _, p := range orders {
			s, ok := scoped[p.ContractID]
			if !ok || !inRange(formatDateOnly(p.CreatedAt)) || !matchQuery(c, "handlerId", s.CommerceHandlerID) {
				continue
			}
			p.enrich(s.OwnerName)
			if !canSeeCost {
				p.TotalAmount = 0
			}
			purchaseStages.add(p.Status, p.TotalAmount)
			purchaseCount++
			purchaseAmount += p.TotalAmount
			handler(s.CommerceHandlerID, s.CommerceHandlerName).Purchases++
		}
	}
	if m.canLinkLoan(c) {
		var loans []loanRow
		if err = m.loanScope(db, u, loanTable).Find(&loans).Error; err != nil {
			reply(c, nil, err)
			return
		}
		for _, row := range loans {
			l, err := row.decode()
			if err != nil {
				reply(c, nil, err)
				return
			}
			if handlers[row.OwnerID] == "" {
				handlers[row.OwnerID] = l.OwnerName
			}
			if l.CustomerID != "" {
				customers[l.CustomerID] = l.CustomerName
			}
			if channel && l.ChannelID != "" {
				channels[l.ChannelID] = l.ChannelName
			}
			if !inRange(l.LoanDate) || !matchQuery(c, "handlerId", row.OwnerID) || !matchQuery(c, "channelId", l.ChannelID) || !matchQuery(c, "customerId", l.CustomerID) {
				continue
			}
			loanCount++
			handler(row.OwnerID, l.OwnerName).Loans++
		}
	}
	ranking := []*workload{}
	for _, w := range work {
		ranking = append(ranking, w)
	}
	slices.SortFunc(ranking, func(a, b *workload) int {
		return cmp.Or(cmp.Compare(b.Total, a.Total), cmp.Compare(a.UserID, b.UserID))
	})
	var rejects []salesRejection
	q := db.Table("com_contract_rejections").Where("contract_id IN (?)", m.scoped(db, u).Select("c.id")).Order("created_at DESC,id")
	if err = q.Find(&rejects).Error; err != nil {
		reply(c, nil, err)
		return
	}
	recent, categories, details := []gin.H{}, []gin.H{}, []gin.H{}
	cat, detail := map[string]int{}, map[string]int{}
	total := 0
	for _, r := range rejects {
		s, ok := scoped[r.ContractID]
		if !ok || !inRange(formatDateOnly(r.CreatedAt)) || !matchQuery(c, "handlerId", r.ReviewerID) {
			continue
		}
		cat[r.MajorCategory]++
		detail[r.DetailReason]++
		total++
		if len(recent) < 20 {
			recent = append(recent, r.view(s))
		}
	}
	for _, name := range []string{"厂家原因", "商务原因", "渠道原因"} {
		if channel || name != "渠道原因" {
			categories = append(categories, gin.H{"category": name, "count": cat[name]})
		}
	}
	for k, v := range detail {
		details = append(details, gin.H{"reason": k, "count": v, "sharePct": math.Round(1000*float64(v)/float64(total)) / 10})
	}
	slices.SortFunc(details, func(a, b gin.H) int {
		return cmp.Or(cmp.Compare(b["count"].(int), a["count"].(int)), cmp.Compare(a["reason"].(string), b["reason"].(string)))
	})
	response.OK(c, gin.H{"granularity": grain, "kpis": gin.H{"salesContractCount": salesCount, "salesContractAmount": salesAmount, "purchaseContractCount": purchaseCount, "purchaseContractAmount": purchaseAmount, "loanOrderCount": loanCount, "abnormalContractCount": abnormal, "receivableAmount": receivable},
		"workloadRanking": ranking, "salesStageBreakdown": saleStages, "purchaseStageBreakdown": purchaseStages, "rejectionByCategory": categories, "rejectionByDetail": details, "recentRejections": recent, "handlers": boardOptions(handlers), "channels": boardOptions(channels), "customers": boardOptions(customers)})
}
