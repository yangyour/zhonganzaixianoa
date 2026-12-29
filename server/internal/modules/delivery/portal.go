package delivery

import (
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type stageDef struct {
	Code   string   `json:"code"`
	Label  string   `json:"label"`
	Checks []string `json:"checks"`
}
type stageTemplate struct {
	TenantID    string     `json:"-" gorm:"primaryKey"`
	ServiceType string     `json:"serviceType" gorm:"primaryKey"`
	Stages      []stageDef `json:"stages" gorm:"serializer:json;type:jsonb"`
	UpdatedBy   string     `json:"updatedBy"`
	UpdatedAt   time.Time  `json:"updatedAt"`
	ID          string     `json:"id" gorm:"-"`
}

func (stageTemplate) TableName() string { return "del_stage_templates" }

var serviceTypes = []string{"总代服务", "服务中心", "渠道服务", "原厂服务", "无服务"}

func (h handler) templates(c *gin.Context) {
	u := shared.CurrentUser(c)
	tenant := u.TenantID
	if tenant == "" {
		tenant = "default"
	}
	db := h.DB.WithContext(c.Request.Context())
	if c.Request.Method == "GET" {
		rows := []stageTemplate{}
		if err := db.Where("tenant_id=?", tenant).Order("service_type").Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		for n := range rows {
			rows[n].ID = "dst:" + rows[n].ServiceType
		}
		response.OK(c, rows)
		return
	}
	if !u.IsAdmin {
		response.Forbidden(c, "无权修改交付模板")
		return
	}
	var in stageTemplate
	if !bind(c, &in) {
		return
	}
	if !slices.Contains(serviceTypes, in.ServiceType) || len(in.Stages) == 0 {
		response.BadRequest(c, "请选择服务类型并填写交付阶段")
		return
	}
	seen := map[string]bool{}
	for n := range in.Stages {
		st := &in.Stages[n]
		st.Code, st.Label = strings.TrimSpace(st.Code), strings.TrimSpace(st.Label)
		if st.Label == "" || st.Code == "" || seen[st.Code] {
			response.BadRequest(c, "请核对阶段名称和编号")
			return
		}
		seen[st.Code] = true
		if st.Checks == nil {
			st.Checks = []string{}
		}
		for i, check := range st.Checks {
			st.Checks[i] = strings.TrimSpace(check)
			if st.Checks[i] == "" {
				response.BadRequest(c, "请填写检查项")
				return
			}
		}
	}
	in.TenantID, in.ID, in.UpdatedBy, in.UpdatedAt = tenant, "dst:"+in.ServiceType, u.Name, time.Now()
	if err := db.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "tenant_id"}, {Name: "service_type"}}, DoUpdates: clause.AssignmentColumns([]string{"stages", "updated_by", "updated_at"})}).Create(&in).Error; err != nil {
		fail(c, err)
		return
	}
	h.audit(c, "delivery.template", in.ID, nil)
	response.OK(c, in)
}
func portalMode(mode string) string {
	switch mode {
	case "我司服务":
		return "总代服务"
	case "第三方服务":
		return "渠道服务"
	}
	return mode
}
func (h handler) portalOverview(c *gin.Context) {
	q := h.visible(c)
	if q == nil {
		return
	}
	now := time.Now().In(time.FixedZone("CST", 8*3600))
	if n := map[string]int{"quarter": 3, "6m": 6, "12m": 12}[c.Query("range")]; n > 0 {
		start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
		q = q.Where("created_at>=? AND created_at<?", start.AddDate(0, 1-n, 0), start.AddDate(0, 1, 0))
	}
	var rows []order
	if err := q.Where("order_type='DELIVERY'").Order("created_at DESC,id").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, portalSummary(rows, now, portalMode(c.Query("serviceMode")), c.Query("region"), c.Query("owner")))
}

type engineerSummary struct {
	Name             string  `json:"name"`
	Total            int     `json:"totalCount"`
	Done             int     `json:"completedCount"`
	Days             float64 `json:"manDays"`
	Rate             float64 `json:"onTimeRate"`
	measured, onTime int
}

func portalSummary(rows []order, now time.Time, mode, region, owner string) gin.H {
	counts, stages, cats := map[string]int{}, map[string]int{}, map[string]int{}
	brands, open := map[string]int{}, map[string]int{}
	engineers := map[string]*engineerSummary{}
	regions, owners := map[string]bool{}, map[string]bool{}
	details := []gin.H{}
	late := [5]int{}
	escalated, unfinished := 0, 0
	for _, o := range rows {
		hs := o.HandoverSummary
		kind := portalMode(o.ServiceProviderType)
		if slices.Contains(serviceTypes, hs["serviceType"]) {
			kind = hs["serviceType"]
		}
		area, tech, brand := hs["region"], o.TechLeadName, hs["brand"]
		if area != "" {
			regions[area] = true
		}
		if tech != "" {
			owners[tech] = true
		}
		if mode != "" && mode != "全部" && mode != kind || region != "" && area != region || owner != "" && tech != owner {
			continue
		}
		counts[kind]++
		done := o.PMPStage == "完成"
		if kind == "总代服务" {
			stages[o.PMPStage]++
			if !done {
				unfinished++
			}
		}
		if brand != "" {
			brands[brand]++
			if !done {
				open[brand]++
			}
		}
		if cat := hs["projectCategory"]; cat != "" {
			cats[cat]++
		}
		toVendor := hs["escalatedToVendor"] == "true"
		if toVendor {
			escalated++
		}
		due, err := time.Parse(time.DateOnly, hs["dueDate"])
		days := 0
		if err == nil {
			end := now
			if done {
				end = o.UpdatedAt.In(now.Location())
			}
			endDate, _ := time.Parse(time.DateOnly, end.Format(time.DateOnly))
			days = max(0, int(endDate.Sub(due).Hours()/24))
			if !done {
				idx := 0
				for _, n := range []int{3, 7, 15, 30} {
					if days >= n {
						idx++
					}
				}
				late[idx]++
			}
		}
		if tech != "" {
			e := engineers[tech]
			if e == nil {
				e = &engineerSummary{Name: tech}
				engineers[tech] = e
			}
			e.Total++
			e.Days += o.ActualManDays
			if done {
				e.Done++
				if err == nil {
					e.measured++
					if days == 0 {
						e.onTime++
					}
				}
			}
		}
		details = append(details, gin.H{"id": o.ID, "code": o.OrderNo, "projectName": hs["title"], "customer": o.CustomerName, "channelName": hs["channelName"], "region": area, "brand": brand, "serviceType": kind, "stage": o.PMPStage, "engineer": tech, "manDays": o.ActualManDays, "dueDate": hs["dueDate"], "overdueDays": days, "escalatedToVendor": toVendor})
	}
	pct := func(n, total int) float64 {
		if total == 0 {
			return 0
		}
		return 100 * float64(n) / float64(total)
	}
	services, buckets := []gin.H{}, []gin.H{}
	for n, name := range serviceTypes {
		services = append(services, gin.H{"name": name, "count": counts[name], "color": []string{"#2356D8", "#0E7490", "#0F8A5F", "#4338CA", "#94A3B8"}[n], "pct": pct(counts[name], len(details))})
		buckets = append(buckets, gin.H{"bucket": []string{"正常", "超期3天", "超期7天", "超期15天", "超期30天+"}[n], "count": late[n], "severity": []string{"normal", "warn", "warn", "high", "critical"}[n], "color": []string{"#0F8A5F", "#0E7490", "#D97706", "#EA580C", "#DC2626"}[n]})
	}
	rank := []engineerSummary{}
	for _, e := range engineers {
		e.Rate = pct(e.onTime, e.measured)
		rank = append(rank, *e)
	}
	sort.Slice(rank, func(i, j int) bool {
		if rank[i].Total != rank[j].Total {
			return rank[i].Total > rank[j].Total
		}
		return rank[i].Name < rank[j].Name
	})
	names := func(m map[string]bool) []string {
		out := []string{}
		for k := range m {
			out = append(out, k)
		}
		sort.Strings(out)
		return out
	}
	group := func(m map[string]int, key string) []gin.H {
		out := []gin.H{}
		for k, n := range m {
			v := gin.H{key: k, "count": n}
			if key == "brand" {
				v["unfinishedCount"] = open[k]
			}
			out = append(out, v)
		}
		sort.Slice(out, func(i, j int) bool { return out[i][key].(string) < out[j][key].(string) })
		return out
	}
	return gin.H{"byServiceType": services, "unfinishedDistributorCount": unfinished, "distributorTotalCount": counts["总代服务"], "byStage": group(stages, "stage"), "byProjectCategory": group(cats, "name"), "escalatedVendorCount": escalated, "escalatedVendorPct": pct(escalated, len(details)), "byProductLine": group(brands, "brand"), "overdueRiskBuckets": buckets, "top5Engineers": rank[:min(5, len(rank))], "detailSummaryRows": details, "regions": names(regions), "owners": names(owners)}
}
