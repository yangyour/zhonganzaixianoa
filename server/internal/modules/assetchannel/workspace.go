package assetchannel

import (
	"encoding/json"
	"fmt"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"sort"
	"strconv"
	"strings"
	"time"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type partnerProfile struct {
	VendorLiaison     string `json:"vendorLiaison"`
	EmployeeScale     string `json:"employeeScale"`
	Industry          string `json:"industry"`
	MainBusiness      string `json:"mainBusiness"`
	RegAddress        string `json:"regAddress"`
	OfficeAddress     string `json:"officeAddress"`
	UpstreamChannel   string `json:"upstreamChannel"`
	PresalesOwnerName string `json:"presalesOwnerName"`
	CreditLevel       string `json:"creditLevel"`
	SeaReason         string `json:"seaReason"`
	SeaEnteredAt      string `json:"seaEnteredAt"`
	AssignedBy        string `json:"assignedBy"`
	AssignedAt        string `json:"assignedAt"`
}
type channelTarget struct {
	AnnualTarget  float64            `json:"annualTarget"`
	OppTarget     float64            `json:"oppTarget"`
	NewSignTarget float64            `json:"newSignTarget"`
	QTargets      map[string]float64 `json:"qTargets"`
	DevGoalNote   string             `json:"devGoalNote"`
	WorkPlanNote  string             `json:"workPlanNote"`
}

func (t *channelTarget) validate() error {
	if t.AnnualTarget < 0 || t.OppTarget < 0 || t.NewSignTarget < 0 {
		return inputError("目标不能小于零")
	}
	if len(t.QTargets) == 0 {
		t.QTargets = map[string]float64{"Q1": t.AnnualTarget * .2, "Q2": t.AnnualTarget * .24, "Q3": t.AnnualTarget * .26, "Q4": t.AnnualTarget * .30}
	}
	if len(t.QTargets) != 4 {
		return inputError("请填写四个季度的目标")
	}
	for _, k := range []string{"Q1", "Q2", "Q3", "Q4"} {
		if v, ok := t.QTargets[k]; !ok || v < 0 {
			return inputError("请核对季度目标")
		}
	}
	return nil
}
func (p partner) MarshalJSON() ([]byte, error) {
	type plain partner
	year := p.ReportYear
	if year == 0 {
		year = time.Now().In(china).Year()
	}
	target := p.Targets[year]
	if target.QTargets == nil {
		target.QTargets = map[string]float64{"Q1": 0, "Q2": 0, "Q3": 0, "Q4": 0}
	}
	if p.CoopStage == "公海渠道" {
		p.OwnerName = "公海待认领"
	}
	if p.Logs == nil {
		p.Logs = []followLog{}
	}
	return json.Marshal(struct {
		plain
		partnerProfile
		channelTarget
		IsPublicSea    bool    `json:"isPublicSea"`
		ActualAmount   float64 `json:"actualAmount"`
		CreditLimitWan float64 `json:"creditLimitWan"`
		Overdue        int     `json:"overdueFollowDays"`
	}{plain(p), p.Profile, target, p.CoopStage == "公海渠道", yuanToWan(p.AnnualOutput), yuanToWan(p.CreditLimit), partnerOverdueDays(p.LastVisitAt, time.Now())})
}
func (p *partner) applyFields(raw []byte, u *shared.AuthUser, update bool) error {
	var form struct {
		AnnualTarget                 *float64
		CreditLimitWan, ActualAmount *float64
	}
	trusted := p.Profile
	if json.Unmarshal(raw, &p.Profile) != nil || json.Unmarshal(raw, &form) != nil {
		return inputError("请核对渠道信息")
	}
	p.Profile.AssignedBy, p.Profile.AssignedAt = trusted.AssignedBy, trusted.AssignedAt
	p.Profile.SeaEnteredAt, p.Profile.SeaReason = trusted.SeaEnteredAt, trusted.SeaReason
	if !update {
		p.Profile.AssignedBy = u.Name
		p.Profile.AssignedAt = time.Now().In(china).Format(time.DateOnly)
	}
	if form.CreditLimitWan != nil {
		p.CreditLimit = json.Number(strconv.FormatFloat(*form.CreditLimitWan*10000, 'f', 2, 64))
	}
	if form.ActualAmount != nil {
		p.AnnualOutput = json.Number(strconv.FormatFloat(*form.ActualAmount*10000, 'f', 2, 64))
	}
	if form.AnnualTarget != nil {
		year := time.Now().In(china).Year()
		if p.Targets == nil {
			p.Targets = map[int]channelTarget{}
		}
		t := p.Targets[year]
		if json.Unmarshal(raw, &t) != nil {
			return inputError("请核对目标")
		}
		if err := t.validate(); err != nil {
			return err
		}
		p.Targets[year] = t
	}
	p.normalizePool("")
	return nil
}
func (p *partner) normalizePool(reason string) {
	if p.CoopStage == "公海渠道" || p.TierGroup == "公海渠道" {
		p.CoopStage, p.TierGroup, p.Status = "公海渠道", "公海渠道", "已冻结"
		if p.Profile.SeaEnteredAt == "" {
			p.Profile.SeaEnteredAt = time.Now().In(china).Format(time.DateOnly)
		}
		if reason != "" {
			p.Profile.SeaReason = reason
		}
	} else if p.Profile.SeaEnteredAt != "" {
		p.Status = "合作中"
		p.Profile.SeaEnteredAt, p.Profile.SeaReason = "", ""
	}
}
func (s service) saveTarget(c *gin.Context) {
	var payload struct {
		Year int
		channelTarget
	}
	if c.ShouldBindJSON(&payload) != nil {
		response.BadRequest(c, "请核对目标")
		return
	}
	if payload.Year == 0 {
		payload.Year = time.Now().In(china).Year()
	}
	if payload.Year < 2000 || payload.Year > 2200 {
		response.BadRequest(c, "请核对年份")
		return
	}
	if err := payload.validate(); err != nil {
		fail(c, err)
		return
	}
	var p partner
	u := shared.CurrentUser(c)
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		if err := s.scoped(tx, u).Clauses(lockRow).Take(&p, "id=?", c.Param("id")).Error; err != nil {
			return err
		}
		if p.Targets == nil {
			p.Targets = map[int]channelTarget{}
		}
		p.Targets[payload.Year] = payload.channelTarget
		p.ReportYear = payload.Year
		return tx.Model(&p).Select("Targets").Updates(&p).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "channel.targets", p.ID, gin.H{"year": payload.Year})
	response.OK(c, s.partnerView(u, p))
}
func (s service) batchChannels(c *gin.Context) {
	var in struct {
		Action                                                                  string   `binding:"required,oneof=assign handover to_sea claim_sea batch_update"`
		ChannelIDs                                                              []string `binding:"required,min=1,max=500"`
		TargetOwner, ServiceSpecialistName, CoopStage, Level, TierGroup, Reason string
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请核对批量操作和渠道")
		return
	}
	u := shared.CurrentUser(c)
	sort.Strings(in.ChannelIDs)
	t := transfer{TargetOwner: strings.TrimSpace(in.TargetOwner), Reason: in.Reason}
	for _, id := range in.ChannelIDs {
		if len(t.ChannelIDs) == 0 || t.ChannelIDs[len(t.ChannelIDs)-1] != id {
			t.ChannelIDs = append(t.ChannelIDs, id)
		}
	}
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var rows []partner
		if err := s.scoped(tx, u).Where("id IN ?", t.ChannelIDs).Order("id").Clauses(lockRow).Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) != len(t.ChannelIDs) {
			return gorm.ErrRecordNotFound
		}
		for _, p := range rows {
			switch in.Action {
			case "to_sea":
				p.CoopStage = "公海渠道"
			case "assign", "handover", "claim_sea":
				if in.Action == "claim_sea" {
					if p.CoopStage != "公海渠道" {
						return inputError("请刷新公海渠道")
					}
					t.ToOwnerID = u.ID
				} else if t.TargetOwner == "" {
					return inputError("请选择接收人")
				}
				if p.CoopStage == "公海渠道" {
					p.CoopStage, p.TierGroup, p.Status = "合作孵化", "待转化渠道", "合作中"
				}
				p.Profile.AssignedAt, p.Profile.AssignedBy = time.Now().In(china).Format(time.DateOnly), u.Name
			case "batch_update":
				if in.Level != "" {
					p.Level = in.Level
				}
				if in.CoopStage != "" {
					p.CoopStage = in.CoopStage
				}
				if in.TierGroup != "" {
					p.TierGroup = in.TierGroup
				}
			}
			if in.ServiceSpecialistName != "" {
				p.Specialist = in.ServiceSpecialistName
			}
			p.normalizePool(in.Reason)
			if err := p.prepare(); err != nil {
				return err
			}
			if err := tx.Model(&p).Select("Profile", "CoopStage", "TierGroup", "Level", "Status", "Specialist").Updates(&p).Error; err != nil {
				return err
			}
		}
		if in.Action == "assign" || in.Action == "handover" || in.Action == "claim_sea" {
			return s.handover(tx, u, &t)
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "channel."+in.Action, "", gin.H{"ids": t.ChannelIDs, "reason": in.Reason})
	response.OK(c, gin.H{"updatedCount": len(t.ChannelIDs)})
}
func (s service) partnerQuery(c *gin.Context) *gorm.DB {
	u := shared.CurrentUser(c)
	q := s.query(c).Model(&partner{})
	for param, col := range map[string]string{"coopStage": "coop_stage", "tierGroup": "tier_group", "ownerId": "owner_id", "specialistName": "specialist"} {
		if v := c.Query(param); v != "" && v != "全部" {
			q = q.Where(col+"=?", v)
		}
	}
	if v := c.Query("ownerName"); v != "" && v != "全部" {
		q = q.Where("owner_id IN (SELECT id FROM sys_users WHERE name=?)", v)
	}
	if c.Query("mode") == "operation" && (c.Query("tierGroup") == "" || c.Query("tierGroup") == "全部") {
		switch c.Query("opsPool") {
		case "基本盘":
			q = q.Where("tier_group IN ('基本盘渠道','高价值渠道')")
		case "高价值":
			q = q.Where("tier_group='高价值渠道'")
		}
	}
	switch c.Query("viewScope") {
	case "mine":
		q = q.Where("owner_id=? AND coop_stage<>'公海渠道'", u.ID)
	case "assigned_by_me":
		q = q.Where("profile->>'assignedBy'=?", u.Name)
	case "undertaken":
		q = q.Where("owner_id=? AND coop_stage<>'公海渠道' AND profile->>'assignedBy'<>''", u.ID)
	case "public_sea":
		q = q.Where("coop_stage='公海渠道'")
	case "recent_90d":
		q = q.Where(visitGap + "<=90")
	case "inactive":
		q = q.Where("coop_stage<>'公海渠道' AND (last_visit_at IS NULL OR " + visitGap + ">30)")
	}
	return q
}
func (s service) facets(c *gin.Context) {
	rows, err := s.channels(c)
	if err != nil {
		fail(c, err)
		return
	}
	u := shared.CurrentUser(c)
	counters := map[string]int{"myChannels": 0, "assignedByMe": 0, "undertaken": 0, "inactive": 0, "recentThreeMonths": 0, "publicSea": 0, "total": len(rows)}
	groups := map[string]map[string]int{"byCoopStage": {}, "byLevel": {}, "byRegion": {}, "byOwner": {}, "bySpecialist": {}}
	for _, p := range rows {
		groups["byCoopStage"][p.CoopStage]++
		groups["byLevel"][p.Level]++
		groups["byRegion"][p.Region]++
		if p.Profile.AssignedBy != "" && p.Profile.AssignedBy == u.Name {
			counters["assignedByMe"]++
		}
		days := partnerOverdueDays(p.LastVisitAt, time.Now())
		if p.LastVisitAt != nil && days <= 90 {
			counters["recentThreeMonths"]++
		}
		if p.CoopStage == "公海渠道" {
			counters["publicSea"]++
			continue
		}
		if p.OwnerID == u.ID {
			counters["myChannels"]++
			if p.Profile.AssignedBy != "" {
				counters["undertaken"]++
			}
		}
		if p.LastVisitAt == nil || days > 30 {
			counters["inactive"]++
		}
		if p.OwnerName != "" {
			groups["byOwner"][p.OwnerName]++
		}
		if p.Specialist != "" {
			groups["bySpecialist"][p.Specialist]++
		}
	}
	result := gin.H{}
	for k, v := range counters {
		result[k] = v
	}
	for k, m := range groups {
		list := []gin.H{}
		for v, n := range m {
			list = append(list, gin.H{"label": v, "id": v, "count": n})
		}
		sort.Slice(list, func(i, j int) bool { return fmt.Sprint(list[i]["label"]) < fmt.Sprint(list[j]["label"]) })
		result[k] = list
	}
	response.OK(c, result)
}
