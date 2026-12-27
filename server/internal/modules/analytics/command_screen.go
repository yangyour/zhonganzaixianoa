package analytics

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"zhonganoa-server/internal/shared"
)

var canonicalRegions = []string{"华南大区", "华东大区", "华北大区", "西南大区"}

var funnelStageOrder = []struct {
	Stage string
	Label string
}{
	{Stage: "1-1", Label: "线索确认"},
	{Stage: "2-1", Label: "需求与方案"},
	{Stage: "2-2", Label: "POC 验证"},
	{Stage: "3-1", Label: "商务报价"},
	{Stage: "3-2", Label: "招投标决策"},
	{Stage: "3-3", Label: "合同审批"},
	{Stage: "4-1", Label: "赢单签约"},
}

var pmpStageOrder = []string{"启动", "执行", "收尾", "复核", "推送", "评价", "完成"}

type screenRegionStat struct {
	Region       string  `json:"region"`
	AmountWan    float64 `json:"amountWan"`
	DirectWan    float64 `json:"directWan"`
	ChannelWan   float64 `json:"channelWan"`
	TargetWan    float64 `json:"targetWan"`
	AchieveRate  float64 `json:"achieveRate"`
	ChannelCount int     `json:"channelCount"`
	ProjectCount int     `json:"projectCount"`
}

type screenBrandStat struct {
	Brand       string  `json:"brand"`
	TargetWan   float64 `json:"targetWan"`
	SignedWan   float64 `json:"signedWan"`
	NewWan      float64 `json:"newWan"`
	RenewWan    float64 `json:"renewWan"`
	PipelineWan float64 `json:"pipelineWan"`
	ClientCount int     `json:"clientCount"`
	AchieveRate float64 `json:"achieveRate"`
	IsStrategic bool    `json:"isStrategic"`
}

type screenFunnelStage struct {
	Stage      string  `json:"stage"`
	Label      string  `json:"label"`
	Count      int     `json:"count"`
	AmountWan  float64 `json:"amountWan"`
	MustWinWan float64 `json:"mustWinWan"`
}

type screenOwnerRank struct {
	OwnerID         string  `json:"ownerId"`
	Owner           string  `json:"owner"`
	Dept            string  `json:"dept"`
	TargetWan       float64 `json:"targetWan"`
	SignedWan       float64 `json:"signedWan"`
	AchieveRate     float64 `json:"achieveRate"`
	MustWinWan      float64 `json:"mustWinWan"`
	GapWan          float64 `json:"gapWan"`
	MustWinCoverage float64 `json:"mustWinCoverage"`
	IsCoverageAlert bool    `json:"isCoverageAlert"`
}

type screenKaClient struct {
	CustomerID      string  `json:"customerId"`
	CustomerName    string  `json:"customerName"`
	Tier            string  `json:"tier"`
	Industry        string  `json:"industry"`
	Owner           string  `json:"owner"`
	IsIronTriangle  bool    `json:"isIronTriangle"`
	HasPreSales     bool    `json:"hasPreSales"`
	HasDelivery     bool    `json:"hasDelivery"`
	AnnualTargetWan float64 `json:"annualTargetWan"`
	SignedWan       float64 `json:"signedWan"`
	AchieveRate     float64 `json:"achieveRate"`
	PipelineWan     float64 `json:"pipelineWan"`
}

type screenDeliveryStage struct {
	Stage     string  `json:"stage"`
	Count     int     `json:"count"`
	AmountWan float64 `json:"amountWan"`
}

type screenDeliveryItem struct {
	ID             string  `json:"id"`
	OrderNo        string  `json:"orderNo"`
	CustomerName   string  `json:"customerName"`
	Stage          string  `json:"stage"`
	GradeLevel     string  `json:"gradeLevel"`
	AmountWan      float64 `json:"amountWan"`
	ChecklistDone  int     `json:"checklistDone"`
	ChecklistTotal int     `json:"checklistTotal"`
	TechLead       string  `json:"techLead"`
	Owner          string  `json:"owner"`
	IsIronTriangle bool    `json:"isIronTriangle"`
	HasRisk        bool    `json:"hasRisk"`
}

type screenDeliverySummary struct {
	TotalCount         int                   `json:"totalCount"`
	ActiveCount        int                   `json:"activeCount"`
	CompletedCount     int                   `json:"completedCount"`
	IronTriangleCount  int                   `json:"ironTriangleCount"`
	ChecklistReadyRate float64               `json:"checklistReadyRate"`
	AvgReviewScore     float64               `json:"avgReviewScore"`
	NpsScore           int                   `json:"npsScore"`
	ReviewCount        int                   `json:"reviewCount"`
	Stages             []screenDeliveryStage `json:"stages"`
	Items              []screenDeliveryItem  `json:"items"`
}

type screenRenewalSummary struct {
	TotalCount   int     `json:"totalCount"`
	WonCount     int     `json:"wonCount"`
	RenewalRate  float64 `json:"renewalRate"`
	EstimatedWan float64 `json:"estimatedWan"`
	WonWan       float64 `json:"wonWan"`
	DueSoonCount int     `json:"dueSoonCount"`
}

type screenTicketItem struct {
	ID           string  `json:"id"`
	TicketNo     string  `json:"ticketNo"`
	CustomerName string  `json:"customerName"`
	Title        string  `json:"title"`
	VendorBrand  string  `json:"vendorBrand"`
	Severity     string  `json:"severity"`
	Status       string  `json:"status"`
	Assignee     string  `json:"assignee"`
	Source       string  `json:"source"`
	AgeHours     float64 `json:"ageHours"`
	IsOverdue    bool    `json:"isOverdue"`
}

type screenServiceSummary struct {
	TotalCount   int                `json:"totalCount"`
	OpenCount    int                `json:"openCount"`
	ClosedCount  int                `json:"closedCount"`
	OverdueCount int                `json:"overdueCount"`
	SlaRate      float64            `json:"slaRate"`
	Items        []screenTicketItem `json:"items"`
}

type screenRiskAlert struct {
	ID         string `json:"id"`
	Module     string `json:"module"`
	Severity   string `json:"severity"`
	Tone       string `json:"tone"`
	Name       string `json:"name"`
	Status     string `json:"status"`
	Owner      string `json:"owner"`
	Region     string `json:"region"`
	Detail     string `json:"detail"`
	TargetPath string `json:"targetPath"`
	sortRank   int
	sortValue  float64
}

type screenLiveEvent struct {
	ID         string `json:"id"`
	Time       string `json:"time"`
	Tag        string `json:"tag"`
	Region     string `json:"region"`
	Tone       string `json:"tone"`
	Owner      string `json:"owner"`
	Text       string `json:"text"`
	TargetPath string `json:"targetPath"`
	ts         time.Time
}

type screenContractBrief struct {
	ID           string  `json:"id"`
	ContractNo   string  `json:"contractNo"`
	Title        string  `json:"title"`
	CustomerName string  `json:"customerName"`
	Brand        string  `json:"brand"`
	Owner        string  `json:"owner"`
	Region       string  `json:"region"`
	Month        int     `json:"month"`
	AmountWan    float64 `json:"amountWan"`
	ReceivedWan  float64 `json:"receivedWan"`
	IsRenewal    bool    `json:"isRenewal"`
	IsOverdue    bool    `json:"isOverdue"`
	DueDate      string  `json:"dueDate"`
	Status       string  `json:"status"`
}

func inferRegion(texts ...string) string {
	joined := strings.Join(texts, " ")
	for _, r := range canonicalRegions {
		if strings.Contains(joined, r) {
			return r
		}
	}
	switch {
	case containsAny(joined, "华东", "上海", "杭州", "浙江", "江苏", "南京", "苏州", "无锡", "宁波", "合肥", "安徽", "青岛", "济南", "山东"):
		return "华东大区"
	case containsAny(joined, "华北", "北京", "天津", "河北", "石家庄", "太原", "山西", "内蒙", "沈阳", "大连", "辽宁", "长春", "哈尔滨"):
		return "华北大区"
	case containsAny(joined, "西南", "成都", "四川", "重庆", "昆明", "云南", "贵阳", "贵州", "西安", "陕西", "兰州", "西北"):
		return "西南大区"
	case containsAny(joined, "华南", "深圳", "广州", "广东", "珠海", "东莞", "佛山", "中山", "惠州", "厦门", "福州", "福建", "南宁", "广西", "海口", "海南", "长沙", "湖南", "武汉", "湖北", "比亚迪", "招商局", "腾讯", "平安", "中兴", "迈瑞", "汇川", "大疆", "思乐", "华润"):
		return "华南大区"
	default:
		return "华南大区"
	}
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}

func shortCompanyTitle(raw string) string {
	s := strings.TrimSpace(raw)
	for _, suffix := range []string{
		"电子股份有限公司", "网络股份有限公司", "科技股份有限公司", "技术股份有限公司",
		"信息技术有限公司", "计算机系统有限公司", "生物医疗电子股份有限公司",
		"（集团）股份有限公司", "集团有限公司", "股份有限公司", "科技有限公司",
		"技术有限公司", "网络有限公司", "有限公司",
	} {
		if strings.HasSuffix(s, suffix) && len(s) > len(suffix) {
			s = strings.TrimSuffix(s, suffix)
			break
		}
	}
	for _, prefix := range []string{"深圳市", "广州市", "北京市", "上海市", "杭州市", "成都市", "南京市", "苏州市"} {
		if strings.HasPrefix(s, prefix) && len(s) > len(prefix) {
			s = strings.TrimPrefix(s, prefix)
			break
		}
	}
	return s
}

func computeTimePacingPct(start, end, now time.Time) float64 {
	if !end.After(start) {
		return 0
	}
	if !now.After(start) {
		return 0
	}
	if !now.Before(end) {
		return 100
	}
	pct := float64(now.Sub(start)) / float64(end.Sub(start)) * 100
	return roundOneDecimal(math.Max(0, math.Min(100, pct)))
}

func countChecklistDone(raw string) (int, int) {
	if strings.TrimSpace(raw) == "" {
		return 0, 4
	}
	var m map[string]bool
	if err := json.Unmarshal([]byte(raw), &m); err != nil || len(m) == 0 {
		return 0, 4
	}
	done := 0
	for _, v := range m {
		if v {
			done++
		}
	}
	return done, len(m)
}

func (m module) command(c *gin.Context) {
	b, ok := m.prepare(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	db := m.db(c)
	now := time.Now().In(shanghai)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, shanghai)

	region := strings.TrimSpace(c.Query("region"))
	if region == "全部大区" {
		region = ""
	}
	activeRegion := region
	if activeRegion == "" {
		activeRegion = "全部大区"
	}

	finance := b.Contracts && m.enabled(ctx, "commerce.finance")
	channelEnabled := b.Available["chn_partners"] && m.enabled(ctx, "basics.channel")
	deliveryEnabled := b.Available["del_pmp_orders"] && m.enabled(ctx, "consign.pmpDelivery")
	ticketEnabled := b.Available["srv_tickets_400"] && m.enabled(ctx, "consign.ticket400")
	renewalEnabled := b.Available["op_renewal_projects"] && m.enabled(ctx, "operation.renewal")

	noticeDays := 30
	if renewalEnabled && b.Available["sys_configs"] {
		var cfg struct{ ConfigValue string }
		if err := db.Table("sys_configs").Select("config_value").Where("config_key=?", "operation.renewal.notice_days").Limit(1).Find(&cfg).Error; err == nil {
			if days, e := strconv.Atoi(strings.TrimSpace(cfg.ConfigValue)); e == nil && days >= 0 {
				noticeDays = days
			}
		}
	}
	cacheTag := fmt.Sprintf("screen2:%d:%t:%t:%t:%t:%t:%q", noticeDays, b.Projects, finance, channelEnabled, deliveryEnabled, ticketEnabled, activeRegion)
	key, hit := m.cached(c, b, cacheTag)
	if hit {
		return
	}

	// 读取季度权重用于月度目标基线分配
	qRatios := ratios{Year: b.Year, Q1: 20, Q2: 25, Q3: 25, Q4: 30}
	if b.Targets && b.Available["tgt_quarter_ratios"] {
		if r, err := getRatios(db, b.Year); err == nil && r.valid() {
			qRatios = r
		}
	}

	// 1. 客户基础映射（用于大区归属、KA 铁三角与行业）
	type custRow struct {
		ID             string
		Name           string
		Industry       string
		Tier           string
		OwnerID        string
		OwnerName      string
		DeptName       string
		PreSalesID     string
		DeliveryID     string
		IsIronTriangle bool
		AnnualTarget   float64
		OutputY1       float64
	}
	custByID := map[string]custRow{}
	if b.Available["crm_customers"] {
		var rows []custRow
		if err := db.Raw(`SELECT c.id,c.name,coalesce(c.industry,'') industry,coalesce(c.tier,'常规客户') tier,
  c.owner_id,coalesce(nullif(c.owner_name,''),u.name) owner_name,coalesce(nullif(c.dept_name,''),u.dept_name) dept_name,
  coalesce(c.pre_sales_owner_id,'') pre_sales_id,coalesce(c.delivery_owner_id,'') delivery_id,
  coalesce(c.is_iron_triangle,false) is_iron_triangle,coalesce(c.annual_target,0) annual_target,coalesce(c.output_y1,0) output_y1
  FROM crm_customers c JOIN (?) u ON u.id=c.owner_id`, b.People).Scan(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		for _, r := range rows {
			custByID[r.ID] = r
		}
	}

	// 2. 销售合同（含同比上期、大区、月度/季度、新购/续费、回款、逾期）
	type contractRow struct {
		ID             string
		ContractNo     string
		Title          string
		CustomerID     string
		CustomerName   string
		OwnerID        string
		OwnerName      string
		DeptName       string
		Brand          string
		TotalAmount    float64
		ReceivedAmount float64
		DueDate        *time.Time
		Status         string
		EffectiveAt    time.Time
		IsRenewal      bool
	}
	var periodContracts []contractRow
	var prevPeriodDirectWan float64
	if b.Contracts {
		q := `SELECT c.id,c.contract_no,c.title,c.customer_id,c.customer_name,c.owner_id,
  coalesce(nullif(c.owner_name,''),u.name) owner_name,u.dept_name,coalesce(nullif(c.brand,''),'未分配') brand,
  c.total_amount,c.received_amount,c.due_date,c.status,coalesce(c.sealed_at,c.created_at) effective_at,
  (c.contract_no LIKE 'XSHT-XF-%' OR c.title LIKE '%续费%' OR c.title LIKE '%续约%') is_renewal
  FROM com_sales_contracts c JOIN (?) u ON u.id=c.owner_id
  WHERE ` + signed + ` AND coalesce(c.sealed_at,c.created_at)>=? AND coalesce(c.sealed_at,c.created_at)<?
  ORDER BY coalesce(c.sealed_at,c.created_at) DESC`
		if err := db.Raw(q, b.People, b.Start, b.End).Scan(&periodContracts).Error; err != nil {
			fail(c, err)
			return
		}
		prevStart := b.Start.AddDate(-1, 0, 0)
		prevEnd := b.End.AddDate(-1, 0, 0)
		var prevRows []struct {
			CustomerID   string
			CustomerName string
			DeptName     string
			TotalAmount  float64
		}
		pq := `SELECT c.customer_id,c.customer_name,u.dept_name,c.total_amount
  FROM com_sales_contracts c JOIN (?) u ON u.id=c.owner_id
  WHERE ` + signed + ` AND coalesce(c.sealed_at,c.created_at)>=? AND coalesce(c.sealed_at,c.created_at)<?`
		if err := db.Raw(pq, b.People, prevStart, prevEnd).Scan(&prevRows).Error; err != nil {
			fail(c, err)
			return
		}
		for _, pr := range prevRows {
			cust := custByID[pr.CustomerID]
			rgn := inferRegion(pr.CustomerName, cust.Name, pr.DeptName)
			if region == "" || rgn == region {
				prevPeriodDirectWan += pr.TotalAmount / 10000
			}
		}
	}

	// 3. 渠道伙伴（真实大区、产值、超期未回访风险）
	type partnerRow struct {
		ID           string
		Code         string
		Name         string
		Level        string
		Region       string
		OwnerID      string
		OwnerName    string
		AnnualOutput float64
		Status       string
		LastVisitAt  *time.Time
		CreatedAt    time.Time
	}
	var allPartners []partnerRow
	if channelEnabled {
		pq := `SELECT x.id,x.code,x.name,x.level,x.region,x.owner_id,u.name owner_name,
  coalesce(x.annual_output,0) annual_output,x.status,x.last_visit_at,x.created_at
  FROM chn_partners x JOIN (?) u ON u.id=x.owner_id`
		if err := db.Raw(pq, b.People).Scan(&allPartners).Error; err != nil {
			fail(c, err)
			return
		}
	}

	// 4. 销售目标与品牌产品线目标
	type targetRow struct {
		ID                 string
		OwnerID            string
		Owner              string
		Dept               string
		ProductTargetWan   float64
		RenewTargetWan     float64
		StrategicTargetWan float64
		Lines              string
	}
	var allTargets []targetRow
	if b.Targets {
		tq := `SELECT t.id,t.owner_id,u.name owner,u.dept_name dept,
  t.product_target_wan,t.renew_target_wan,t.strategic_target_wan,
  coalesce(json_agg(json_build_object('brand',l.brand,'targetWan',l.target_wan,'isStrategic',l.is_strategic) ORDER BY l.brand) FILTER (WHERE l.brand IS NOT NULL),'[]')::text lines
  FROM tgt_sales_targets t JOIN (?) u ON u.id=t.owner_id
  LEFT JOIN tgt_sales_product_lines l ON l.target_id=t.id
  WHERE t.year=? GROUP BY t.id,u.name,u.dept_name`
		if err := db.Raw(tq, b.People, b.Year).Scan(&allTargets).Error; err != nil {
			fail(c, err)
			return
		}
	}

	// 5. 销售商机（漏斗、必签覆盖、品牌在途管道）
	type projectRow struct {
		ID               string
		ProjectNo        string
		Name             string
		CustomerID       string
		CustomerName     string
		OwnerID          string
		OwnerName        string
		DeptName         string
		WinStatus        string
		Stage            string
		WinRate          int
		ExpectedAmount   float64
		ExpectedSignDate *time.Time
		RiskType         string
		StageActive      bool
		VendorBrandsJSON string
		UpdatedAt        time.Time
	}
	var allProjects []projectRow
	if b.Projects {
		prq := `SELECT p.id,p.project_no,p.name,p.customer_id,p.customer_name,p.owner_id,
  coalesce(nullif(p.owner_name,''),u.name) owner_name,coalesce(nullif(p.dept_name,''),u.dept_name) dept_name,
  p.win_status,p.stage,p.win_rate,p.expected_amount,p.expected_sign_date,p.risk_type,p.stage_active,
  coalesce(p.vendor_brands_json::text,'[]') vendor_brands_json,p.updated_at
  FROM sal_projects p JOIN (?) u ON u.id=p.owner_id WHERE p.stage<>'lost'`
		if err := db.Raw(prq, b.People).Scan(&allProjects).Error; err != nil {
			fail(c, err)
			return
		}
	}

	// 6. 待办审批数
	todoCount := 0
	if b.Available["wf_tasks"] {
		u := shared.CurrentUser(c)
		var cnt int64
		if err := db.Raw(`SELECT count(*) FROM wf_tasks WHERE assignee_id=? AND state='PENDING' AND task_type='APPROVE'`, u.ID).Scan(&cnt).Error; err == nil {
			todoCount = int(cnt)
		}
	}

	// ==================== 汇总与真实大区聚合 ====================
	regionMap := map[string]*screenRegionStat{}
	for _, rName := range canonicalRegions {
		regionMap[rName] = &screenRegionStat{Region: rName}
	}
	ensureRegion := func(rName string) *screenRegionStat {
		if regionMap[rName] == nil {
			regionMap[rName] = &screenRegionStat{Region: rName}
		}
		return regionMap[rName]
	}

	var (
		monthlySigned    [12]float64
		monthlyCollected [12]float64
		quarterDirect    [4]float64
		quarterChannel   [4]float64
		quarterNew       [4]float64
		quarterRenew     [4]float64
		directTotalWan   float64
		receivedTotalWan float64
		newTotalWan      float64
		renewTotalWan    float64
		overdueWan       float64
		overdueCount     int
	)

	ownerSignedMap := map[string]float64{}
	custSignedMap := map[string]float64{}
	type brandAgg struct {
		targetWan   float64
		signedWan   float64
		newWan      float64
		renewWan    float64
		pipelineWan float64
		isStrategic bool
		clients     map[string]bool
	}
	brandMap := map[string]*brandAgg{}
	getBrand := func(name string) *brandAgg {
		k := strings.TrimSpace(name)
		if k == "" {
			k = "未分配"
		}
		if brandMap[k] == nil {
			brandMap[k] = &brandAgg{clients: map[string]bool{}}
		}
		return brandMap[k]
	}

	recentContracts := []screenContractBrief{}
	riskAlerts := []screenRiskAlert{}
	liveEvents := []screenLiveEvent{}

	for _, ct := range periodContracts {
		cust := custByID[ct.CustomerID]
		rgn := inferRegion(ct.CustomerName, cust.Name, ct.DeptName)
		amtWan := ct.TotalAmount / 10000
		recWan := 0.0
		if finance {
			recWan = ct.ReceivedAmount / 10000
		}

		rs := ensureRegion(rgn)
		rs.DirectWan += amtWan
		rs.AmountWan += amtWan

		if region != "" && rgn != region {
			continue
		}

		eff := ct.EffectiveAt.In(shanghai)
		monIdx := int(eff.Month()) - 1
		if monIdx < 0 || monIdx > 11 {
			monIdx = 0
		}
		qIdx := monIdx / 3

		monthlySigned[monIdx] += amtWan
		monthlyCollected[monIdx] += recWan
		quarterDirect[qIdx] += amtWan
		if ct.IsRenewal {
			quarterRenew[qIdx] += amtWan
			renewTotalWan += amtWan
		} else {
			quarterNew[qIdx] += amtWan
			newTotalWan += amtWan
		}
		directTotalWan += amtWan
		receivedTotalWan += recWan
		ownerSignedMap[ct.OwnerID] += amtWan
		if ct.CustomerID != "" {
			custSignedMap[ct.CustomerID] += amtWan
		}

		ba := getBrand(ct.Brand)
		ba.signedWan += amtWan
		if ct.IsRenewal {
			ba.renewWan += amtWan
		} else {
			ba.newWan += amtWan
		}
		if ct.CustomerID != "" {
			ba.clients[ct.CustomerID] = true
		}

		remWan := math.Max(0, amtWan-recWan)
		isOverdue := finance && remWan > 0.01 && ct.DueDate != nil && ct.DueDate.In(shanghai).Before(today)
		if isOverdue {
			overdueWan += remWan
			overdueCount++
			dueStr := ct.DueDate.In(shanghai).Format(time.DateOnly)
			riskAlerts = append(riskAlerts, screenRiskAlert{
				ID:         "risk-sc-" + ct.ID,
				Module:     "contract",
				Severity:   "high",
				Tone:       "rose",
				Name:       fmt.Sprintf("%s · 回款逾期", shortCompanyTitle(ct.CustomerName)),
				Status:     fmt.Sprintf("逾期 ¥%.1f万", remWan),
				Owner:      ct.OwnerName,
				Region:     rgn,
				Detail:     fmt.Sprintf("合同 %s（%s），应回日期 %s，已回 %.0f%%", ct.ContractNo, ct.Brand, dueStr, 100*divide(recWan, amtWan)),
				TargetPath: "/application/commerce/salesContract",
				sortRank:   1,
				sortValue:  remWan,
			})
		}

		dueStr := ""
		if ct.DueDate != nil {
			dueStr = ct.DueDate.In(shanghai).Format(time.DateOnly)
		}
		recentContracts = append(recentContracts, screenContractBrief{
			ID:           ct.ID,
			ContractNo:   ct.ContractNo,
			Title:        ct.Title,
			CustomerName: ct.CustomerName,
			Brand:        ct.Brand,
			Owner:        ct.OwnerName,
			Region:       rgn,
			Month:        monIdx + 1,
			AmountWan:    roundOneDecimal(amtWan),
			ReceivedWan:  roundOneDecimal(recWan),
			IsRenewal:    ct.IsRenewal,
			IsOverdue:    isOverdue,
			DueDate:      dueStr,
			Status:       ct.Status,
		})

		tag := "签约"
		tone := "sky"
		verb := "完成合同签约"
		if ct.IsRenewal {
			tag = "续费"
			tone = "emerald"
			verb = "完成续费签约"
		}
		liveEvents = append(liveEvents, screenLiveEvent{
			ID:         "ev-sc-" + ct.ID,
			Time:       eff.Format("01-02 15:04"),
			Tag:        tag,
			Region:     rgn,
			Tone:       tone,
			Owner:      ct.OwnerName,
			Text:       fmt.Sprintf("%s与%s%s ¥%.1f万（%s）", ct.OwnerName, shortCompanyTitle(ct.CustomerName), verb, amtWan, ct.Brand),
			TargetPath: "/application/commerce/salesContract",
			ts:         eff,
		})
	}

	// 渠道聚合（仅合作中或有效产出计入，按周期系数折算年度产出以避免年度/季度口径冲突）
	var channelTotalWan float64
	activeChannelCount := 0
	qWeights := [4]float64{float64(qRatios.Q1) / 100, float64(qRatios.Q2) / 100, float64(qRatios.Q3) / 100, float64(qRatios.Q4) / 100}
	for _, ch := range allPartners {
		rgn := inferRegion(ch.Region, ch.Name)
		outWan := (ch.AnnualOutput / 10000) * b.Factor
		rs := ensureRegion(rgn)
		if ch.Status == "合作中" || ch.Status == "预警跟进" {
			rs.ChannelCount++
		}
		if ch.Status == "合作中" {
			rs.ChannelWan += outWan
			rs.AmountWan += outWan
		}
		if region != "" && rgn != region {
			continue
		}
		if ch.Status == "合作中" || ch.Status == "预警跟进" {
			activeChannelCount++
		}
		if ch.Status == "合作中" {
			channelTotalWan += outWan
			if b.Period == "YEAR" {
				for qi := 0; qi < 4; qi++ {
					quarterChannel[qi] += (ch.AnnualOutput / 10000) * qWeights[qi]
				}
			} else if strings.HasPrefix(b.Period, "Q") && len(b.Period) == 2 {
				qi := int(b.Period[1] - '1')
				if qi >= 0 && qi < 4 {
					quarterChannel[qi] += outWan
				}
			} else {
				qi := (int(b.Start.Month()) - 1) / 3
				if qi >= 0 && qi < 4 {
					quarterChannel[qi] += outWan
				}
			}
		}
		if ch.LastVisitAt != nil {
			days := int(now.Sub(ch.LastVisitAt.In(shanghai)).Hours() / 24)
			if days > 14 {
				sev, tone, rank := "medium", "amber", 3
				if days > 30 {
					sev, tone, rank = "high", "rose", 2
				}
				riskAlerts = append(riskAlerts, screenRiskAlert{
					ID:         "risk-ch-" + ch.ID,
					Module:     "channel",
					Severity:   sev,
					Tone:       tone,
					Name:       fmt.Sprintf("%s · 渠道回访", shortCompanyTitle(ch.Name)),
					Status:     fmt.Sprintf("超 %d 天未访", days),
					Owner:      ch.OwnerName,
					Region:     rgn,
					Detail:     fmt.Sprintf("%s（%s），当前年度产出 ¥%.1f万", ch.Level, rgn, ch.AnnualOutput/10000),
					TargetPath: "/application/channel/manage",
					sortRank:   rank,
					sortValue:  float64(days),
				})
			}
		}
		evTs := ch.CreatedAt.In(shanghai)
		if ch.LastVisitAt != nil && ch.LastVisitAt.After(ch.CreatedAt) {
			evTs = ch.LastVisitAt.In(shanghai)
		}
		if ch.AnnualOutput > 0 {
			liveEvents = append(liveEvents, screenLiveEvent{
				ID:         "ev-ch-" + ch.ID,
				Time:       evTs.Format("01-02 15:04"),
				Tag:        "渠道",
				Region:     rgn,
				Tone:       "indigo",
				Owner:      ch.OwnerName,
				Text:       fmt.Sprintf("%s（%s）累计渠道产出 ¥%.1f万", shortCompanyTitle(ch.Name), ch.Level, ch.AnnualOutput/10000),
				TargetPath: "/application/channel/manage",
				ts:         evTs,
			})
		}
	}

	// 目标聚合与个人销售排行
	var targetTotalWan float64
	ownerTargetMap := map[string]targetRow{}
	for _, tg := range allTargets {
		ownerTargetMap[tg.OwnerID] = tg
		ownerTotal := (tg.ProductTargetWan + tg.RenewTargetWan + tg.StrategicTargetWan) * b.Factor
		rgn := inferRegion(tg.Dept)
		ensureRegion(rgn).TargetWan += ownerTotal
		if region != "" && rgn != region {
			continue
		}
		targetTotalWan += ownerTotal
		var lines []productLine
		if err := json.Unmarshal([]byte(tg.Lines), &lines); err == nil {
			for _, ln := range lines {
				ba := getBrand(ln.Brand)
				ba.targetWan += ln.TargetWan * b.Factor
				if ln.IsStrategic {
					ba.isStrategic = true
				}
			}
		}
	}

	// 商机聚合（漏斗、必签、个人管道、KA 管道）
	funnelCount := map[string]int{}
	funnelAmt := map[string]float64{}
	funnelMust := map[string]float64{}
	ownerMustWin := map[string]float64{}
	custPipeline := map[string]float64{}
	var mustWinWan, pipelineWan float64
	activeProjectCount := 0

	for _, pr := range allProjects {
		cust := custByID[pr.CustomerID]
		rgn := inferRegion(pr.CustomerName, cust.Name, pr.DeptName)
		amtWan := pr.ExpectedAmount / 10000
		if pr.StageActive && pr.Stage != "4-1" {
			ensureRegion(rgn).ProjectCount++
		}
		if region != "" && rgn != region {
			continue
		}
		funnelCount[pr.Stage]++
		funnelAmt[pr.Stage] += amtWan
		if pr.WinStatus == "必签" {
			funnelMust[pr.Stage] += amtWan
		}
		if pr.StageActive && pr.Stage != "4-1" {
			activeProjectCount++
			pipelineWan += amtWan
			if pr.CustomerID != "" {
				custPipeline[pr.CustomerID] += amtWan
			}
			if pr.WinStatus == "必签" {
				mustWinWan += amtWan
				ownerMustWin[pr.OwnerID] += amtWan
			}
			var vBrands []string
			if err := json.Unmarshal([]byte(pr.VendorBrandsJSON), &vBrands); err == nil && len(vBrands) > 0 {
				perBrand := amtWan / float64(len(vBrands))
				for _, vb := range vBrands {
					ba := getBrand(vb)
					ba.pipelineWan += perBrand
					if pr.CustomerID != "" {
						ba.clients[pr.CustomerID] = true
					}
				}
			}
			if pr.RiskType != "" && pr.RiskType != "正常" && pr.RiskType != "无风险" {
				riskAlerts = append(riskAlerts, screenRiskAlert{
					ID:         "risk-prj-" + pr.ID,
					Module:     "sales",
					Severity:   "medium",
					Tone:       "amber",
					Name:       fmt.Sprintf("%s · %s", shortCompanyTitle(pr.CustomerName), pr.RiskType),
					Status:     fmt.Sprintf("%s ¥%.1f万", pr.WinStatus, amtWan),
					Owner:      pr.OwnerName,
					Region:     rgn,
					Detail:     fmt.Sprintf("项目 %s（阶段 %s，赢率 %d%%）", pr.Name, pr.Stage, pr.WinRate),
					TargetPath: "/application/crm/salesProjectBoard",
					sortRank:   3,
					sortValue:  amtWan,
				})
			}
		}
		if pr.WinStatus == "必签" && pr.StageActive && pr.Stage != "4-1" {
			liveEvents = append(liveEvents, screenLiveEvent{
				ID:         "ev-prj-" + pr.ID,
				Time:       pr.UpdatedAt.In(shanghai).Format("01-02 15:04"),
				Tag:        "商机",
				Region:     rgn,
				Tone:       "amber",
				Owner:      pr.OwnerName,
				Text:       fmt.Sprintf("%s推进必签商机「%s」预计 ¥%.1f万", pr.OwnerName, shortCompanyTitle(pr.CustomerName), amtWan),
				TargetPath: "/application/crm/salesProjectBoard",
				ts:         pr.UpdatedAt.In(shanghai),
			})
		}
	}

	// 构建销售排行并识别必签覆盖不足 <1.5x 的责任人风险
	ownerIDs := map[string]bool{}
	for id := range ownerTargetMap {
		ownerIDs[id] = true
	}
	for id := range ownerSignedMap {
		ownerIDs[id] = true
	}
	ownerRanking := []screenOwnerRank{}
	for oid := range ownerIDs {
		tg := ownerTargetMap[oid]
		tWan := (tg.ProductTargetWan + tg.RenewTargetWan + tg.StrategicTargetWan) * b.Factor
		sWan := ownerSignedMap[oid]
		mWan := ownerMustWin[oid]
		gap := math.Max(0, tWan-sWan)
		cov := divide(mWan, gap)
		alert := gap > 0 && cov < 1.5
		name := tg.Owner
		if name == "" {
			name = oid
		}
		dept := normalizeRealtimeDept(tg.Dept)
		if tWan == 0 && sWan == 0 {
			continue
		}
		ownerRanking = append(ownerRanking, screenOwnerRank{
			OwnerID:         oid,
			Owner:           name,
			Dept:            dept,
			TargetWan:       roundOneDecimal(tWan),
			SignedWan:       roundOneDecimal(sWan),
			AchieveRate:     roundOneDecimal(100 * divide(sWan, tWan)),
			MustWinWan:      roundOneDecimal(mWan),
			GapWan:          roundOneDecimal(gap),
			MustWinCoverage: math.Round(cov*100) / 100,
			IsCoverageAlert: alert,
		})
		if alert && tWan > 0 {
			riskAlerts = append(riskAlerts, screenRiskAlert{
				ID:         "risk-cov-" + oid,
				Module:     "sales",
				Severity:   "high",
				Tone:       "rose",
				Name:       fmt.Sprintf("%s · 必签覆盖不足", name),
				Status:     fmt.Sprintf("覆盖 %.2fx", cov),
				Owner:      name,
				Region:     inferRegion(tg.Dept),
				Detail:     fmt.Sprintf("目标缺口 ¥%.1f万，当前必签管道仅 ¥%.1f万（警戒线 1.50x）", gap, mWan),
				TargetPath: "/application/analysis/salesTargetBoard",
				sortRank:   2,
				sortValue:  gap,
			})
		}
	}
	sort.Slice(ownerRanking, func(i, j int) bool {
		if ownerRanking[i].AchieveRate != ownerRanking[j].AchieveRate {
			return ownerRanking[i].AchieveRate > ownerRanking[j].AchieveRate
		}
		return ownerRanking[i].SignedWan > ownerRanking[j].SignedWan
	})

	// KA 大客户与铁三角列表
	kaList := []screenKaClient{}
	kaTargets := map[string]float64{}
	if b.Available["tgt_ka_client_targets"] {
		var rows []struct {
			CustomerID   string
			AnnualTarget float64
		}
		if err := db.Raw(`SELECT customer_id,annual_target FROM tgt_ka_client_targets WHERE year=?`, b.Year).Scan(&rows).Error; err == nil {
			for _, r := range rows {
				kaTargets[r.CustomerID] = r.AnnualTarget
			}
		}
	}
	for _, cu := range custByID {
		rgn := inferRegion(cu.Name, cu.DeptName)
		if region != "" && rgn != region {
			continue
		}
		targetYuan := cu.AnnualTarget
		if kt, ok := kaTargets[cu.ID]; ok && kt > 0 {
			targetYuan = kt
		}
		if !cu.IsIronTriangle && cu.Tier != "明星客户" && cu.Tier != "金牛客户" && targetYuan <= 0 {
			continue
		}
		targetWan := (targetYuan / 10000) * b.Factor
		signedWan := custSignedMap[cu.ID]
		if signedWan == 0 && b.Period == "YEAR" && cu.OutputY1 > 0 && !b.Contracts {
			signedWan = cu.OutputY1 / 10000
		}
		kaList = append(kaList, screenKaClient{
			CustomerID:      cu.ID,
			CustomerName:    cu.Name,
			Tier:            cu.Tier,
			Industry:        cu.Industry,
			Owner:           cu.OwnerName,
			IsIronTriangle:  cu.IsIronTriangle,
			HasPreSales:     strings.TrimSpace(cu.PreSalesID) != "",
			HasDelivery:     strings.TrimSpace(cu.DeliveryID) != "",
			AnnualTargetWan: roundOneDecimal(targetWan),
			SignedWan:       roundOneDecimal(signedWan),
			AchieveRate:     roundOneDecimal(100 * divide(signedWan, targetWan)),
			PipelineWan:     roundOneDecimal(custPipeline[cu.ID]),
		})
	}
	sort.Slice(kaList, func(i, j int) bool {
		if kaList[i].IsIronTriangle != kaList[j].IsIronTriangle {
			return kaList[i].IsIronTriangle
		}
		if kaList[i].AnnualTargetWan != kaList[j].AnnualTargetWan {
			return kaList[i].AnnualTargetWan > kaList[j].AnnualTargetWan
		}
		return kaList[i].SignedWan > kaList[j].SignedWan
	})
	if len(kaList) > 10 {
		kaList = kaList[:10]
	}

	// 7. 交付 PMP 七步与验收四件套
	deliverySummary := screenDeliverySummary{
		Stages: make([]screenDeliveryStage, 0, len(pmpStageOrder)),
		Items:  []screenDeliveryItem{},
	}
	stageCnt := map[string]int{}
	stageAmt := map[string]float64{}
	if deliveryEnabled {
		type delRow struct {
			ID             string
			OrderNo        string
			CustomerName   string
			ContractAmount float64
			IsIronTriangle bool
			GradeLevel     string
			PmpStage       string
			TechLeadName   string
			OwnerName      string
			ChecklistJSON  string
			UpdatedAt      time.Time
		}
		var dRows []delRow
		dq := `SELECT d.id,d.order_no,d.customer_name,d.contract_amount,d.is_iron_triangle,d.grade_level,d.pmp_stage,
  coalesce(d.tech_lead_name,'') tech_lead_name,u.name owner_name,coalesce(d.checklist_json::text,'{}') checklist_json,d.updated_at
  FROM del_pmp_orders d JOIN (?) u ON u.id=d.owner_id WHERE d.order_type='DELIVERY' ORDER BY d.updated_at DESC`
		if err := db.Raw(dq, b.People).Scan(&dRows).Error; err != nil {
			fail(c, err)
			return
		}
		riskOrderSet := map[string]bool{}
		if b.Available["del_pmp_risk_logs"] {
			var riskIDs []string
			if err := db.Raw(`SELECT DISTINCT order_id FROM del_pmp_risk_logs WHERE NOT resolved`).Scan(&riskIDs).Error; err == nil {
				for _, oid := range riskIDs {
					riskOrderSet[oid] = true
				}
			}
		}
		readyDone, readyTotal := 0, 0
		for _, dr := range dRows {
			rgn := inferRegion(dr.CustomerName)
			if region != "" && rgn != region {
				continue
			}
			amtWan := dr.ContractAmount / 10000
			deliverySummary.TotalCount++
			if dr.PmpStage == "完成" {
				deliverySummary.CompletedCount++
			} else {
				deliverySummary.ActiveCount++
			}
			if dr.IsIronTriangle {
				deliverySummary.IronTriangleCount++
			}
			stageCnt[dr.PmpStage]++
			stageAmt[dr.PmpStage] += amtWan
			doneDocs, totalDocs := countChecklistDone(dr.ChecklistJSON)
			readyDone += doneDocs
			readyTotal += totalDocs
			hasRisk := riskOrderSet[dr.ID] || (dr.PmpStage != "完成" && doneDocs < totalDocs)
			deliverySummary.Items = append(deliverySummary.Items, screenDeliveryItem{
				ID:             dr.ID,
				OrderNo:        dr.OrderNo,
				CustomerName:   dr.CustomerName,
				Stage:          dr.PmpStage,
				GradeLevel:     dr.GradeLevel,
				AmountWan:      roundOneDecimal(amtWan),
				ChecklistDone:  doneDocs,
				ChecklistTotal: totalDocs,
				TechLead:       dr.TechLeadName,
				Owner:          dr.OwnerName,
				IsIronTriangle: dr.IsIronTriangle,
				HasRisk:        hasRisk,
			})
			if dr.PmpStage != "完成" && doneDocs < totalDocs {
				riskAlerts = append(riskAlerts, screenRiskAlert{
					ID:         "risk-del-" + dr.ID,
					Module:     "delivery",
					Severity:   "medium",
					Tone:       "sky",
					Name:       fmt.Sprintf("%s · 交付验收", shortCompanyTitle(dr.CustomerName)),
					Status:     fmt.Sprintf("验收件 %d/%d", doneDocs, totalDocs),
					Owner:      dr.TechLeadName,
					Region:     rgn,
					Detail:     fmt.Sprintf("交付单 %s（%s级 · 当前阶段：%s）", dr.OrderNo, dr.GradeLevel, dr.PmpStage),
					TargetPath: "/application/consign/pmpDeliveryBoard",
					sortRank:   4,
					sortValue:  float64(totalDocs - doneDocs),
				})
			}
			liveEvents = append(liveEvents, screenLiveEvent{
				ID:         "ev-del-" + dr.ID,
				Time:       dr.UpdatedAt.In(shanghai).Format("01-02 15:04"),
				Tag:        "交付",
				Region:     rgn,
				Tone:       "emerald",
				Owner:      dr.TechLeadName,
				Text:       fmt.Sprintf("%s交付项目进入「%s」阶段（验收齐套 %d/%d）", shortCompanyTitle(dr.CustomerName), dr.PmpStage, doneDocs, totalDocs),
				TargetPath: "/application/consign/pmpDeliveryBoard",
				ts:         dr.UpdatedAt.In(shanghai),
			})
		}
		if readyTotal > 0 {
			deliverySummary.ChecklistReadyRate = roundOneDecimal(100 * float64(readyDone) / float64(readyTotal))
		}
		if b.Available["del_customer_reviews"] {
			var rev struct {
				Cnt        int
				AvgScore   float64
				Promoters  int
				Detractors int
			}
			rq := `SELECT count(*)::int cnt,coalesce(avg(r.avg_score),0) avg_score,
  count(*) FILTER (WHERE r.recommendation>=5)::int promoters,
  count(*) FILTER (WHERE r.recommendation<=2)::int detractors
  FROM del_customer_reviews r JOIN del_pmp_orders d ON d.id=r.order_id JOIN (?) u ON u.id=d.owner_id`
			if err := db.Raw(rq, b.People).Scan(&rev).Error; err == nil && rev.Cnt > 0 {
				deliverySummary.ReviewCount = rev.Cnt
				deliverySummary.AvgReviewScore = roundOneDecimal(rev.AvgScore)
				deliverySummary.NpsScore = int(math.Round(100 * float64(rev.Promoters-rev.Detractors) / float64(rev.Cnt)))
			}
		}
	}
	for _, st := range pmpStageOrder {
		deliverySummary.Stages = append(deliverySummary.Stages, screenDeliveryStage{
			Stage:     st,
			Count:     stageCnt[st],
			AmountWan: roundOneDecimal(stageAmt[st]),
		})
	}

	// 8. 续费项目统计
	var renewalSummary screenRenewalSummary
	if renewalEnabled {
		var rRows []struct {
			CustomerName    string
			Stage           string
			EstimatedAmount float64
			ServiceEnd      time.Time
		}
		rq := `SELECT r.customer_name,r.stage,r.estimated_amount,r.service_end
  FROM op_renewal_projects r JOIN (?) u ON u.id=r.owner_id WHERE r.target_year=?`
		if err := db.Raw(rq, b.People, b.Year).Scan(&rRows).Error; err == nil {
			soon := today.AddDate(0, 0, noticeDays)
			for _, rr := range rRows {
				rgn := inferRegion(rr.CustomerName)
				if region != "" && rgn != region {
					continue
				}
				amtWan := rr.EstimatedAmount / 10000
				renewalSummary.TotalCount++
				renewalSummary.EstimatedWan += amtWan
				isWon := strings.Contains(rr.Stage, "签约") || strings.Contains(rr.Stage, "赢单") || strings.Contains(rr.Stage, "完成")
				if isWon {
					renewalSummary.WonCount++
					renewalSummary.WonWan += amtWan
				} else if !rr.ServiceEnd.In(shanghai).After(soon) {
					renewalSummary.DueSoonCount++
				}
			}
			renewalSummary.EstimatedWan = roundOneDecimal(renewalSummary.EstimatedWan)
			renewalSummary.WonWan = roundOneDecimal(renewalSummary.WonWan)
			renewalSummary.RenewalRate = roundOneDecimal(100 * divide(float64(renewalSummary.WonCount), float64(renewalSummary.TotalCount)))
		}
	}

	// 9. 400 / 企微工单服务态势
	serviceSummary := screenServiceSummary{Items: []screenTicketItem{}}
	if ticketEnabled {
		var tRows []struct {
			ID           string
			TicketNo     string
			CustomerName string
			Title        string
			VendorBrand  string
			Severity     string
			Status       string
			AssigneeName string
			Source       string
			CreatedAt    time.Time
			ClosedAt     *time.Time
		}
		tq := `SELECT t.id,t.ticket_no,t.customer_name,t.title,t.vendor_brand,t.severity,t.status,
  coalesce(t.assignee_name,'') assignee_name,t.source,t.created_at,t.closed_at
  FROM srv_tickets_400 t LEFT JOIN (?) u ON u.id=t.assignee_id
  WHERE (t.assignee_id='' OR u.id IS NOT NULL) ORDER BY t.created_at DESC LIMIT 60`
		if err := db.Raw(tq, b.People).Scan(&tRows).Error; err == nil {
			onTime := 0
			for _, tr := range tRows {
				rgn := inferRegion(tr.CustomerName)
				if region != "" && rgn != region {
					continue
				}
				serviceSummary.TotalCount++
				endTs := now
				if tr.ClosedAt != nil {
					endTs = tr.ClosedAt.In(shanghai)
				}
				ageHours := roundOneDecimal(math.Max(0, endTs.Sub(tr.CreatedAt.In(shanghai)).Hours()))
				slaLimit := 24.0
				if strings.Contains(tr.Severity, "紧急") || strings.Contains(tr.Severity, "高") {
					slaLimit = 8.0
				}
				isOverdue := tr.Status != "已关闭" && ageHours > slaLimit
				if tr.Status == "已关闭" {
					serviceSummary.ClosedCount++
					if ageHours <= slaLimit*2 {
						onTime++
					}
				} else {
					serviceSummary.OpenCount++
					if isOverdue {
						serviceSummary.OverdueCount++
						riskAlerts = append(riskAlerts, screenRiskAlert{
							ID:         "risk-tk-" + tr.ID,
							Module:     "ticket",
							Severity:   "high",
							Tone:       "amber",
							Name:       fmt.Sprintf("%s · 400工单超时", shortCompanyTitle(tr.CustomerName)),
							Status:     fmt.Sprintf("已耗时 %.0fh", ageHours),
							Owner:      tr.AssigneeName,
							Region:     rgn,
							Detail:     fmt.Sprintf("工单 %s：%s（%s）", tr.TicketNo, tr.Title, tr.Status),
							TargetPath: "/application/consign/serviceTicketHub",
							sortRank:   2,
							sortValue:  ageHours,
						})
					} else {
						onTime++
					}
				}
				if len(serviceSummary.Items) < 12 {
					serviceSummary.Items = append(serviceSummary.Items, screenTicketItem{
						ID:           tr.ID,
						TicketNo:     tr.TicketNo,
						CustomerName: tr.CustomerName,
						Title:        tr.Title,
						VendorBrand:  tr.VendorBrand,
						Severity:     tr.Severity,
						Status:       tr.Status,
						Assignee:     tr.AssigneeName,
						Source:       tr.Source,
						AgeHours:     ageHours,
						IsOverdue:    isOverdue,
					})
				}
			}
			serviceSummary.SlaRate = roundOneDecimal(100 * divide(float64(onTime), float64(serviceSummary.TotalCount)))
		}
	}

	// ==================== 整理输出结构体与排序 ====================
	grandTotalWan := roundWan(directTotalWan + channelTotalWan)
	achieveRate := roundOneDecimal(100 * divide(grandTotalWan, targetTotalWan))
	gapWan := roundOneDecimal(math.Max(0, targetTotalWan-grandTotalWan))
	mustWinCoverage := math.Round(divide(mustWinWan, gapWan)*100) / 100
	isCoverageAlert := gapWan > 0 && mustWinCoverage < 1.5

	var yoyPct *float64
	if prevPeriodDirectWan > 0 {
		v := roundOneDecimal(100 * (directTotalWan - prevPeriodDirectWan) / prevPeriodDirectWan)
		yoyPct = &v
	}

	// 月度目标序时数组（按季度权重平摊至每月）
	var monthlyTarget [12]float64
	if targetTotalWan > 0 {
		if b.Period == "YEAR" {
			qArr := [4]int{qRatios.Q1, qRatios.Q2, qRatios.Q3, qRatios.Q4}
			for mIdx := 0; mIdx < 12; mIdx++ {
				monthlyTarget[mIdx] = roundOneDecimal(targetTotalWan * (float64(qArr[mIdx/3]) / 100.0) / 3.0)
			}
		} else {
			startMon := int(b.Start.Month()) - 1
			span := int(math.Round(b.End.Sub(b.Start).Hours() / (24 * 30)))
			if span < 1 {
				span = 1
			}
			for i := 0; i < span && startMon+i < 12; i++ {
				monthlyTarget[startMon+i] = roundOneDecimal(targetTotalWan / float64(span))
			}
		}
	}
	for i := 0; i < 12; i++ {
		monthlySigned[i] = roundOneDecimal(monthlySigned[i])
		monthlyCollected[i] = roundOneDecimal(monthlyCollected[i])
	}
	for i := 0; i < 4; i++ {
		quarterDirect[i] = roundOneDecimal(quarterDirect[i])
		quarterChannel[i] = roundOneDecimal(quarterChannel[i])
		quarterNew[i] = roundOneDecimal(quarterNew[i])
		quarterRenew[i] = roundOneDecimal(quarterRenew[i])
	}

	regionRanking := make([]screenRegionStat, 0, len(regionMap))
	for _, rs := range regionMap {
		rs.DirectWan = roundOneDecimal(rs.DirectWan)
		rs.ChannelWan = roundOneDecimal(rs.ChannelWan)
		rs.AmountWan = roundOneDecimal(rs.DirectWan + rs.ChannelWan)
		rs.TargetWan = roundOneDecimal(rs.TargetWan)
		rs.AchieveRate = roundOneDecimal(100 * divide(rs.AmountWan, rs.TargetWan))
		regionRanking = append(regionRanking, *rs)
	}
	sort.Slice(regionRanking, func(i, j int) bool {
		if regionRanking[i].AmountWan != regionRanking[j].AmountWan {
			return regionRanking[i].AmountWan > regionRanking[j].AmountWan
		}
		return regionRanking[i].Region < regionRanking[j].Region
	})

	brandStats := make([]screenBrandStat, 0, len(brandMap))
	for name, ba := range brandMap {
		if ba.signedWan == 0 && ba.targetWan == 0 && ba.pipelineWan == 0 {
			continue
		}
		brandStats = append(brandStats, screenBrandStat{
			Brand:       name,
			TargetWan:   roundOneDecimal(ba.targetWan),
			SignedWan:   roundOneDecimal(ba.signedWan),
			NewWan:      roundOneDecimal(ba.newWan),
			RenewWan:    roundOneDecimal(ba.renewWan),
			PipelineWan: roundOneDecimal(ba.pipelineWan),
			ClientCount: len(ba.clients),
			AchieveRate: roundOneDecimal(100 * divide(ba.signedWan, ba.targetWan)),
			IsStrategic: ba.isStrategic,
		})
	}
	sort.Slice(brandStats, func(i, j int) bool {
		if brandStats[i].SignedWan != brandStats[j].SignedWan {
			return brandStats[i].SignedWan > brandStats[j].SignedWan
		}
		if brandStats[i].PipelineWan != brandStats[j].PipelineWan {
			return brandStats[i].PipelineWan > brandStats[j].PipelineWan
		}
		return brandStats[i].Brand < brandStats[j].Brand
	})
	if len(brandStats) > 10 {
		brandStats = brandStats[:10]
	}

	funnelStages := make([]screenFunnelStage, 0, len(funnelStageOrder))
	for _, fs := range funnelStageOrder {
		funnelStages = append(funnelStages, screenFunnelStage{
			Stage:      fs.Stage,
			Label:      fs.Label,
			Count:      funnelCount[fs.Stage],
			AmountWan:  roundOneDecimal(funnelAmt[fs.Stage]),
			MustWinWan: roundOneDecimal(funnelMust[fs.Stage]),
		})
	}

	sort.Slice(riskAlerts, func(i, j int) bool {
		if riskAlerts[i].sortRank != riskAlerts[j].sortRank {
			return riskAlerts[i].sortRank < riskAlerts[j].sortRank
		}
		return riskAlerts[i].sortValue > riskAlerts[j].sortValue
	})
	if len(riskAlerts) > 10 {
		riskAlerts = riskAlerts[:10]
	}

	sort.Slice(liveEvents, func(i, j int) bool {
		return liveEvents[i].ts.After(liveEvents[j].ts)
	})
	if len(liveEvents) > 15 {
		liveEvents = liveEvents[:15]
	}
	if len(recentContracts) > 30 {
		recentContracts = recentContracts[:30]
	}

	isEmptyData := grandTotalWan == 0 && activeProjectCount == 0 && targetTotalWan == 0 && deliverySummary.TotalCount == 0 && serviceSummary.TotalCount == 0

	result := gin.H{
		"asOf":               now,
		"year":               b.Year,
		"period":             b.Period,
		"activeRegion":       activeRegion,
		"isEmptyData":        isEmptyData,
		"contractEnabled":    b.Contracts,
		"channelEnabled":     channelEnabled,
		"deliveryEnabled":    deliveryEnabled,
		"ticketEnabled":      ticketEnabled,
		"renewalEnabled":     renewalEnabled,
		"grandTotalWan":      roundOneDecimal(grandTotalWan),
		"targetTotalWan":     roundOneDecimal(targetTotalWan),
		"directTotalWan":     roundOneDecimal(directTotalWan),
		"channelTotalWan":    roundOneDecimal(channelTotalWan),
		"newTotalWan":        roundOneDecimal(newTotalWan),
		"renewTotalWan":      roundOneDecimal(renewTotalWan),
		"achieveRate":        achieveRate,
		"timePacingPct":      computeTimePacingPct(b.Start, b.End, now),
		"yoyPct":             yoyPct,
		"prevPeriodWan":      roundOneDecimal(prevPeriodDirectWan),
		"directRatio":        roundOneDecimal(100 * divide(directTotalWan, grandTotalWan)),
		"channelRatio":       roundOneDecimal(100 * divide(channelTotalWan, grandTotalWan)),
		"activeChannelCount": activeChannelCount,
		"projectCount":       activeProjectCount,
		"todoCount":          todoCount,
		"mustWinWan":         roundOneDecimal(mustWinWan),
		"pipelineWan":        roundOneDecimal(pipelineWan),
		"gapWan":             gapWan,
		"mustWinCoverage":    mustWinCoverage,
		"isCoverageAlert":    isCoverageAlert,
		"monthlySigned":      monthlySigned,
		"monthlyCollected":   monthlyCollected,
		"monthlyTarget":      monthlyTarget,
		"quarterDirect":      quarterDirect,
		"quarterChannel":     quarterChannel,
		"quarterNew":         quarterNew,
		"quarterRenew":       quarterRenew,
		"regionRanking":      regionRanking,
		"brandStats":         brandStats,
		"funnelStages":       funnelStages,
		"ownerRanking":       ownerRanking,
		"kaClients":          kaList,
		"delivery":           deliverySummary,
		"renewal":            renewalSummary,
		"service":            serviceSummary,
		"riskAlerts":         riskAlerts,
		"visibleEvents":      liveEvents,
		"recentContracts":    recentContracts,
	}
	if finance {
		result["collectRate"] = roundOneDecimal(100 * divide(receivedTotalWan, directTotalWan))
		result["receivedTotalWan"] = roundOneDecimal(receivedTotalWan)
		result["uncollectedWan"] = roundOneDecimal(math.Max(0, directTotalWan-receivedTotalWan))
		result["overdueWan"] = roundOneDecimal(overdueWan)
		result["overdueCount"] = overdueCount
	}
	m.respond(c, key, result)
}
