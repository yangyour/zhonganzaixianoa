package analytics

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m module) db(c *gin.Context) *gorm.DB { return m.deps.DB.WithContext(c.Request.Context()) }
func (m module) enabled(ctx context.Context, key string) bool {
	return m.deps.Features == nil || m.deps.Features.IsEnabled(ctx, key)
}

// 同一负责人范围用于聚合、目标写入、派发和校准，避免从汇总行绕过组织权限。
func (m module) people(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Table("sys_users AS u").Select("u.id,u.name,u.dept_id,u.dept_name,u.manager_id")
	if m.deps.Perm == nil {
		if !u.IsAdmin {
			q = q.Where("u.id=?", u.ID)
		}
		return q
	}
	return m.deps.Perm.ApplyDataScope(q, u, shared.ScopeColumns{OwnerCol: "u.id", DeptCol: "u.dept_id", SalesCol: "u.id", PreSalesCol: "u.id", AfterSalesCol: "u.id", CollabArrayCol: "u.id"})
}

func getRatios(db *gorm.DB, year int) (ratios, error) {
	r := ratios{year, 20, 25, 25, 30}
	err := db.Table("tgt_quarter_ratios").Where("year=?", year).Find(&r).Error
	return r, err
}

type period struct {
	Year       int       `form:"year" binding:"omitempty,min=1900,max=9999"`
	Period     string    `form:"period" binding:"omitempty,oneof=YEAR Q1 Q2 Q3 Q4 MONTH"`
	Quarter    string    `form:"quarter" binding:"omitempty,oneof=ALL YEAR Q1 Q2 Q3 Q4"`
	Month      int       `form:"month" binding:"omitempty,min=1,max=12"`
	Brand      string    `form:"brand"`
	Dept       string    `form:"dept"`
	Factor     float64   `form:"-"`
	Start, End time.Time `form:"-"`
}

func (p *period) resolve(r ratios) {
	month, months := 1, 12
	p.Factor = 1
	if p.Period == "" {
		p.Period = "YEAR"
	}
	if p.Period != "YEAR" {
		if p.Period == "MONTH" {
			month, months = p.Month, 1
			if month == 0 {
				month = int(time.Now().In(shanghai).Month())
			}
		} else {
			month, months = 1+3*int(p.Period[1]-'1'), 3
		}
		p.Factor = float64([]int{r.Q1, r.Q2, r.Q3, r.Q4}[(month-1)/3]) * float64(months) / 300
	}
	p.Start = time.Date(p.Year, time.Month(month), 1, 0, 0, 0, 0, shanghai)
	p.End = p.Start.AddDate(0, months, 0)
}

// 可选依赖一次探测。只跳过缺表或关闭的业务，不吞掉真实的查询错误。
func tables(db *gorm.DB) (map[string]bool, error) {
	var names []string
	err := db.Raw(`SELECT relname FROM pg_class WHERE relkind IN ('r','v','p','m') AND pg_table_is_visible(oid)
 AND relname ~ '^(com_|fin_|chn_|crm_|sal_|syn_|del_|srv_|op_|tgt_|v_ka_)'`).Scan(&names).Error
	result := map[string]bool{}
	for _, name := range names {
		result[name] = true
	}
	return result, err
}

type report struct {
	period
	People                       *gorm.DB
	Contracts, Projects, Targets bool
	Available                    map[string]bool
}

func (m module) prepare(c *gin.Context) (report, bool) {
	var b report
	if c.ShouldBindQuery(&b.period) != nil {
		response.BadRequest(c, "统计周期无效")
		return b, false
	}
	if b.Period == "" && b.Quarter != "" {
		if b.Quarter == "ALL" {
			b.Period = "YEAR"
		} else {
			b.Period = b.Quarter
		}
	}
	b.Year = defaultYear(b.Year)
	db := m.db(c)
	ctx := c.Request.Context()
	available, err := tables(db)
	if err != nil {
		fail(c, err)
		return b, false
	}
	r := ratios{b.Year, 20, 25, 25, 30}
	b.Targets = available["tgt_sales_targets"] && available["tgt_sales_product_lines"] && m.enabled(ctx, "target.management")
	if b.Targets && available["tgt_quarter_ratios"] {
		r, err = getRatios(db, b.Year)
		if err != nil {
			fail(c, err)
			return b, false
		}
	}
	b.Available = available
	b.resolve(r)
	b.Contracts = available["com_sales_contracts"] && m.enabled(ctx, "commerce.salesContract")
	b.Projects = available["sal_projects"] && m.enabled(ctx, "sales.projects")
	u := shared.CurrentUser(c)
	b.People = m.people(db, u)
	if b.Dept != "" {
		b.People = b.People.Where("(u.dept_id=? OR u.dept_name=?)", b.Dept, b.Dept)
	}
	return b, true
}

const signed = `(sealed OR status IN ('已签约','已生效','履约中','已完成'))`

type sandboxRow struct {
	Record   salesTarget `json:"record" gorm:"embedded"`
	Progress progress    `json:"progress" gorm:"embedded"`
	Lines    string      `json:"-"`
}

func (m module) sandbox(c *gin.Context) {
	b, ok := m.prepare(c)
	if !ok {
		return
	}
	target := `SELECT ''::text id,''::text owner_id,0 product_target_wan,0 renew_target_wan,0 strategic_target_wan,'[]'::json lines WHERE false`
	if b.Targets {
		target = `SELECT t.*,coalesce(json_agg(json_build_object('brand',l.brand,'targetWan',l.target_wan,'isStrategic',l.is_strategic) ORDER BY l.brand) FILTER (WHERE l.brand IS NOT NULL),'[]') lines
  FROM tgt_sales_targets t LEFT JOIN tgt_sales_product_lines l ON t.id=l.target_id WHERE t.year=(SELECT yr FROM cfg) GROUP BY t.id`
	}
	contracts := `SELECT ''::text owner_id,0 signed_wan WHERE false`
	if b.Contracts {
		contracts = `SELECT owner_id,sum(total_amount)/10000 signed_wan FROM com_sales_contracts,cfg
   WHERE ` + signed + ` AND coalesce(sealed_at,created_at)>=lo AND coalesce(sealed_at,created_at)<hi GROUP BY owner_id`
	}
	projects := `SELECT ''::text owner_id,0 must_win_wan,0 pipeline_wan WHERE false`
	if b.Projects {
		projects = `SELECT owner_id,sum(expected_amount) FILTER (WHERE win_status='必签')/10000 must_win_wan,
   sum(expected_amount)/10000 pipeline_wan FROM sal_projects,cfg
   WHERE stage_active AND stage NOT IN ('4-1','lost') AND expected_sign_date>=first_day AND expected_sign_date<after_last GROUP BY owner_id`
	}
	rows := []sandboxRow{}
	sql := `WITH cfg AS (SELECT ?::int yr,?::timestamptz lo,?::timestamptz hi,?::date first_day,?::date after_last),
 t AS (` + target + `),s AS (` + contracts + `),p AS (` + projects + `)
 SELECT u.id owner_id,u.name owner,u.dept_name dept,t.id,t.product_target_wan,t.renew_target_wan,t.strategic_target_wan,
 coalesce(t.lines,'[]')::text lines,s.signed_wan,p.must_win_wan,p.pipeline_wan
 FROM (?) u LEFT JOIN t ON t.owner_id=u.id LEFT JOIN s ON s.owner_id=u.id LEFT JOIN p ON p.owner_id=u.id
 WHERE t.id IS NOT NULL OR s.owner_id IS NOT NULL OR p.owner_id IS NOT NULL ORDER BY u.id`
	err := m.db(c).Raw(sql, b.Year, b.Start, b.End, b.Start.Format(time.DateOnly), b.End.Format(time.DateOnly), b.People).Scan(&rows).Error
	if err != nil {
		fail(c, err)
		return
	}
	var total progress
	for i := range rows {
		t, p := &rows[i].Record, &rows[i].Progress
		t.Year = b.Year
		if err = json.Unmarshal([]byte(rows[i].Lines), &t.BrandTargets); err != nil {
			fail(c, err)
			return
		}
		p.TotalTargetWan = (t.ProductTargetWan + t.RenewTargetWan + t.StrategicTargetWan) * b.Factor
		p.calculate()
		total.TotalTargetWan += p.TotalTargetWan
		total.SignedWan += p.SignedWan
		total.MustWinWan += p.MustWinWan
		total.PipelineWan += p.PipelineWan
	}
	total.calculate()
	response.OK(c, gin.H{"period": b.Period, "year": b.Year, "periodFactor": b.Factor, "summary": total, "rows": rows, "asOf": time.Now()})
}

type cell struct {
	TargetWan  float64 `json:"targetWan"`
	SignedWan  float64 `json:"signedWan"`
	AchievePct float64 `json:"achievePct"`
}

func (v *cell) add(target, actual float64) {
	v.TargetWan = roundWan(v.TargetWan + target)
	v.SignedWan = roundWan(v.SignedWan + actual)
	v.AchievePct = 100 * divide(v.SignedWan, v.TargetWan)
}

type node struct {
	ID       string           `json:"id"`
	Name     string           `json:"name"`
	Level    string           `json:"level"`
	Total    cell             `json:"total"`
	Brands   map[string]*cell `json:"brands"`
	Children []*node          `json:"children,omitempty"`
}

type fact struct {
	DeptID, Dept, TeamID, Team, OwnerID, Owner, Brand string
	TargetWan, SignedWan                              float64
}

func grid(facts []fact) gin.H {
	total := &node{ID: "all", Name: "全司合计", Level: "company", Brands: map[string]*cell{}}
	type key struct {
		parent *node
		id     string
	}
	index := map[key]*node{}
	child := func(parent *node, level, id, name string) *node {
		k := key{parent, id}
		if index[k] == nil {
			n := &node{ID: id, Name: name, Level: level, Brands: map[string]*cell{}}
			index[k] = n
			parent.Children = append(parent.Children, n)
		}
		return index[k]
	}
	brands := []string{}
	for _, f := range facts {
		d := child(total, "department", f.DeptID, f.Dept)
		g := child(d, "team", f.TeamID, f.Team)
		u := child(g, "person", f.OwnerID, f.Owner)
		if total.Brands[f.Brand] == nil {
			brands = append(brands, f.Brand)
		}
		for _, n := range []*node{total, d, g, u} {
			if n.Brands[f.Brand] == nil {
				n.Brands[f.Brand] = &cell{}
			}
			n.Brands[f.Brand].add(f.TargetWan, f.SignedWan)
			n.Total.add(f.TargetWan, f.SignedWan)
		}
	}
	sort.Strings(brands)
	rows := total.Children
	if rows == nil {
		rows = []*node{}
	}
	total.Children = nil
	return gin.H{"brands": brands, "rows": rows, "total": total}
}

func roundOneDecimal(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return math.Round(v*10) / 10
}

type customerOpRawRow struct {
	ID              string
	Name            string
	Industry        string
	Tier            string
	OwnerName       string
	FollowStatus    string
	AnnualTargetWan float64
	ContractWan     float64
	RenewWan        float64
	OutputY1Wan     float64
	IsRepeat        bool
	ProjectCount    int
}

type customerOpTopItem struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Industry  string  `json:"industry"`
	Tier      string  `json:"tier"`
	Owner     string  `json:"owner"`
	TargetWan float64 `json:"targetWan"`
	SignedWan float64 `json:"signedWan"`
	SharePct  float64 `json:"sharePct"`
}

type customerOpTierStat struct {
	Tier     string  `json:"tier"`
	Count    int     `json:"count"`
	SharePct float64 `json:"sharePct"`
	SumWan   float64 `json:"sumWan"`
	AvgWan   float64 `json:"avgWan"`
}

type customerOpIndustryStat struct {
	Name  string  `json:"name"`
	Wan   float64 `json:"wan"`
	Count int     `json:"count"`
}

type customerOpSummary struct {
	TotalCustomers  int                      `json:"totalCustomers"`
	ActiveCustomers int                      `json:"activeCustomers"`
	RepeatCustomers int                      `json:"repeatCustomers"`
	SignedCustomers int                      `json:"signedCustomers"`
	TotalOutputWan  float64                  `json:"totalOutputWan"`
	RepeatAmtWan    float64                  `json:"repeatAmtWan"`
	NewAmtWan       float64                  `json:"newAmtWan"`
	RenewAmtWan     float64                  `json:"renewAmtWan"`
	Top8            []customerOpTopItem      `json:"top8"`
	TierStats       []customerOpTierStat     `json:"tierStats"`
	TopIndustries   []customerOpIndustryStat `json:"topIndustries"`
}

func normalizeCustomerTier(tier string) string {
	switch strings.TrimSpace(tier) {
	case "明星客户", "金牛客户", "潜力客户", "常规客户":
		return strings.TrimSpace(tier)
	default:
		return "常规客户"
	}
}

func summarizeCustomerOp(rows []customerOpRawRow) customerOpSummary {
	type ranked struct {
		raw       customerOpRawRow
		tier      string
		industry  string
		signedWan float64
		renewWan  float64
		targetWan float64
	}
	list := make([]ranked, 0, len(rows))
	activeCustomers, repeatCustomers, signedCustomers := 0, 0, 0
	var totalOutputWan, renewAmtWan, repeatAmtWan float64

	for _, r := range rows {
		signedWan := roundWan(r.OutputY1Wan)
		if r.ContractWan > 0 {
			signedWan = roundWan(r.ContractWan)
		}
		if signedWan < 0 {
			signedWan = 0
		}
		renewWan := roundWan(r.RenewWan)
		if renewWan < 0 {
			renewWan = 0
		}
		if renewWan > signedWan {
			renewWan = signedWan
		}
		nonRenewWan := roundWan(signedWan - renewWan)
		tier := normalizeCustomerTier(r.Tier)
		ind := strings.TrimSpace(r.Industry)
		if ind == "" {
			ind = "其他行业"
		}
		if r.ProjectCount > 0 || r.FollowStatus == "高活跃" || r.FollowStatus == "正常" || r.FollowStatus == "经营中" {
			activeCustomers++
		}
		if r.IsRepeat {
			repeatCustomers++
			repeatAmtWan = roundWan(repeatAmtWan + nonRenewWan)
		}
		if signedWan > 0 {
			signedCustomers++
		}
		renewAmtWan = roundWan(renewAmtWan + renewWan)
		totalOutputWan = roundWan(totalOutputWan + signedWan)
		list = append(list, ranked{
			raw:       r,
			tier:      tier,
			industry:  ind,
			signedWan: signedWan,
			renewWan:  renewWan,
			targetWan: roundWan(r.AnnualTargetWan),
		})
	}
	newAmtWan := roundWan(totalOutputWan - repeatAmtWan - renewAmtWan)
	if newAmtWan < 0 {
		newAmtWan = 0
	}

	sort.Slice(list, func(i, j int) bool {
		if list[i].signedWan != list[j].signedWan {
			return list[i].signedWan > list[j].signedWan
		}
		return list[i].raw.ID < list[j].raw.ID
	})

	topN := len(list)
	if topN > 8 {
		topN = 8
	}
	top8 := make([]customerOpTopItem, 0, topN)
	for _, it := range list[:topN] {
		share := 0.0
		if totalOutputWan > 0 {
			share = roundOneDecimal(100 * it.signedWan / totalOutputWan)
		}
		top8 = append(top8, customerOpTopItem{
			ID:        it.raw.ID,
			Name:      it.raw.Name,
			Industry:  it.industry,
			Tier:      it.tier,
			Owner:     it.raw.OwnerName,
			TargetWan: it.targetWan,
			SignedWan: it.signedWan,
			SharePct:  share,
		})
	}

	tierOrder := []string{"明星客户", "金牛客户", "潜力客户", "常规客户"}
	tierCount := map[string]int{}
	tierSum := map[string]float64{}
	indMap := map[string]*customerOpIndustryStat{}
	for _, it := range list {
		tierCount[it.tier]++
		tierSum[it.tier] = roundWan(tierSum[it.tier] + it.signedWan)
		st := indMap[it.industry]
		if st == nil {
			st = &customerOpIndustryStat{Name: it.industry}
			indMap[it.industry] = st
		}
		st.Wan = roundWan(st.Wan + it.signedWan)
		st.Count++
	}

	tierStats := make([]customerOpTierStat, 0, len(tierOrder))
	totalCustomers := len(list)
	for _, tier := range tierOrder {
		cnt := tierCount[tier]
		sumWan := roundWan(tierSum[tier])
		avgWan := 0.0
		if cnt > 0 {
			avgWan = roundWan(sumWan / float64(cnt))
		}
		sharePct := 0.0
		if totalCustomers > 0 {
			sharePct = roundOneDecimal(100 * float64(cnt) / float64(totalCustomers))
		}
		tierStats = append(tierStats, customerOpTierStat{
			Tier:     tier,
			Count:    cnt,
			SharePct: sharePct,
			SumWan:   sumWan,
			AvgWan:   avgWan,
		})
	}

	industries := make([]customerOpIndustryStat, 0, len(indMap))
	for _, st := range indMap {
		industries = append(industries, *st)
	}
	sort.Slice(industries, func(i, j int) bool {
		if industries[i].Wan != industries[j].Wan {
			return industries[i].Wan > industries[j].Wan
		}
		return industries[i].Name < industries[j].Name
	})
	if len(industries) > 6 {
		industries = industries[:6]
	}

	return customerOpSummary{
		TotalCustomers:  totalCustomers,
		ActiveCustomers: activeCustomers,
		RepeatCustomers: repeatCustomers,
		SignedCustomers: signedCustomers,
		TotalOutputWan:  totalOutputWan,
		RepeatAmtWan:    repeatAmtWan,
		NewAmtWan:       newAmtWan,
		RenewAmtWan:     renewAmtWan,
		Top8:            top8,
		TierStats:       tierStats,
		TopIndustries:   industries,
	}
}

// 续费确认创建的合同使用 XSHT-XF 前缀。存量单据沿用续费、续约标题。
func contractFilter(kind string) string {
	const renewal = `(contract_no LIKE 'XSHT-XF-%' OR title LIKE '%续费%' OR title LIKE '%续约%')`
	switch kind {
	case "续费":
		return " AND " + renewal
	case "新购":
		return " AND NOT " + renewal
	}
	return ""
}

// 按产品行归属在途金额，没有产品行时只计一次项目预计额。
func pipelineDetails(b report) string {
	brand, amount, join := `nullif(p.vendor_brands_json->>0,'')`, "p.expected_amount", ""
	if b.Available["sal_project_products"] {
		brand = `nullif(i.vendor_brand,''),` + brand
		amount = "coalesce(i.subtotal,p.expected_amount)"
		join = " LEFT JOIN sal_project_products i ON i.project_id=p.id"
	}
	return `SELECT p.id,p.owner_id,p.customer_id,coalesce(` + brand + `,'未分配') brand,` + amount + ` amount
 FROM sal_projects p` + join + ` CROSS JOIN cfg
 WHERE p.stage_active AND p.stage NOT IN ('4-1','lost') AND p.owner_id IN (SELECT id FROM people)
 AND p.expected_sign_date>=first_day AND p.expected_sign_date<last_day`
}

func (m module) queryCustomerOp(c *gin.Context, b report) (*customerOpSummary, error) {
	if !b.Available["crm_customers"] {
		return nil, nil
	}
	contracts := `SELECT ''::text customer_id,0::numeric contract_wan,0::numeric renew_wan WHERE false`
	if b.Contracts {
		contracts = `SELECT customer_id,
   sum(total_amount)/10000 contract_wan,
   coalesce(sum(total_amount) FILTER (WHERE true` + contractFilter("续费") + `),0)/10000 renew_wan
   FROM com_sales_contracts,cfg
   WHERE ` + signed + contractFilter(c.Query("contractType")) + ` AND owner_id IN (SELECT id FROM people) AND (filter_brand='' OR coalesce(nullif(brand,''),'未分配')=ANY(string_to_array(filter_brand,','))) AND coalesce(sealed_at,created_at)>=lo AND coalesce(sealed_at,created_at)<hi
   GROUP BY customer_id`
	}
	projects := `SELECT ''::text customer_id,0::int project_count WHERE false`
	if b.Projects {
		projects = `SELECT customer_id,count(DISTINCT id)::int project_count FROM (` + pipelineDetails(b) + `) p,cfg
   WHERE filter_brand='' OR brand=ANY(string_to_array(filter_brand,',')) GROUP BY customer_id`
	}
	sql := `WITH people AS (?),cfg AS (SELECT ?::timestamptz lo,?::timestamptz hi,?::text filter_brand,?::date first_day,?::date last_day),
 s AS (` + contracts + `), p AS (` + projects + `)
 SELECT c.id,c.name,coalesce(c.industry,'') industry,coalesce(c.tier,'常规客户') tier,
 coalesce(nullif(c.owner_name,''),u.name) owner_name,coalesce(c.follow_status,'') follow_status,
 coalesce(c.annual_target,0)/10000 annual_target_wan,
 coalesce(s.contract_wan,0) contract_wan,coalesce(s.renew_wan,0) renew_wan,
 (coalesce(c.output_y2,0)>0 OR coalesce(c.output_y3,0)>0) is_repeat,
 coalesce(p.project_count,0) project_count
 FROM crm_customers c JOIN people u ON u.id=c.owner_id
 LEFT JOIN s ON s.customer_id=c.id LEFT JOIN p ON p.customer_id=c.id
 WHERE (SELECT filter_brand FROM cfg)='' OR s.customer_id IS NOT NULL OR p.customer_id IS NOT NULL
 ORDER BY c.id`
	var rows []customerOpRawRow
	if err := m.db(c).Raw(sql, b.People, b.Start, b.End, b.Brand, b.Start.Format(time.DateOnly), b.End.Format(time.DateOnly)).Scan(&rows).Error; err != nil {
		return nil, err
	}
	summary := summarizeCustomerOp(rows)
	return &summary, nil
}

func (m module) matrix(c *gin.Context) {
	b, ok := m.prepare(c)
	if !ok {
		return
	}
	mode := strings.TrimSpace(c.Query("mode"))
	switch mode {
	case "", "salesTarget", "originalTarget", "strategicTarget", "customerOp", "productOp":
	default:
		response.BadRequest(c, "报表类型无效")
		return
	}
	contractType := c.Query("contractType")
	if contractType != "" && contractType != "全部" && contractType != "新购" && contractType != "续费" {
		response.BadRequest(c, "合同类型无效")
		return
	}
	// Accept repeated query parameters and comma-separated filters with a single cache identity.
	names := map[string]bool{}
	for _, raw := range append(c.QueryArray("brand"), c.QueryArray("brands")...) {
		for _, v := range strings.Split(raw, ",") {
			v = strings.TrimSpace(v)
			if v != "" && v != "全部品牌" {
				names[v] = true
			}
		}
	}
	brands := make([]string, 0, len(names))
	for v := range names {
		brands = append(brands, v)
	}
	sort.Strings(brands)
	b.Brand = strings.Join(brands, ",")
	cacheName := fmt.Sprintf("matrix:%s:%s:%t", mode, contractType, b.Projects)
	key, hit := m.cached(c, b, cacheName)
	if hit {
		return
	}
	targets := `SELECT ''::text owner_id,''::text brand,0 target WHERE false`
	if b.Targets {
		targets = `SELECT owner_id,brand,target_wan target FROM tgt_sales_targets t JOIN tgt_sales_product_lines l ON l.target_id=t.id,cfg WHERE t.year=yr
  UNION ALL
  SELECT owner_id,'未分配',product_target_wan+renew_target_wan+strategic_target_wan-coalesce(sum(target_wan),0)
  FROM tgt_sales_targets t LEFT JOIN tgt_sales_product_lines l ON l.target_id=t.id,cfg WHERE t.year=yr
  GROUP BY t.id HAVING product_target_wan+renew_target_wan+strategic_target_wan>coalesce(sum(target_wan),0)`
	}
	contracts := `SELECT ''::text owner_id,''::text brand,0 amount WHERE false`
	if b.Contracts {
		contracts = `SELECT owner_id,coalesce(nullif(brand,''),'未分配') brand,sum(total_amount)/10000 amount
   FROM com_sales_contracts,cfg WHERE ` + signed + ` AND coalesce(sealed_at,created_at)>=lo AND coalesce(sealed_at,created_at)<hi`
	}
	if mode == "strategicTarget" && b.Targets {
		targets = `SELECT t.owner_id,l.brand,l.target_wan target FROM tgt_sales_targets t JOIN tgt_sales_product_lines l ON l.target_id=t.id,cfg WHERE t.year=yr AND l.is_strategic`
	}
	if b.Contracts {
		filter := contractFilter(contractType)
		if mode == "strategicTarget" {
			if b.Targets {
				filter += ` AND EXISTS(SELECT 1 FROM tgt_sales_targets st JOIN tgt_sales_product_lines sl ON sl.target_id=st.id WHERE st.year=yr AND st.owner_id=com_sales_contracts.owner_id AND sl.brand=com_sales_contracts.brand AND sl.is_strategic)`
			} else {
				filter += " AND false"
			}
		}
		contracts += filter + " GROUP BY owner_id,2"
	}
	sql := `WITH cfg AS (SELECT ?::int yr,?::timestamptz lo,?::timestamptz hi),
 t AS (` + targets + `),s AS (` + contracts + `),
 f AS (SELECT owner_id,brand,sum(target) target,sum(amount) amount FROM (
 SELECT owner_id,brand,target,0 amount FROM t UNION ALL SELECT owner_id,brand,0,amount FROM s
 ) x WHERE (?='' OR brand=ANY(string_to_array(?,','))) GROUP BY owner_id,brand)
 SELECT coalesce(parent.id,u.dept_id) dept_id,coalesce(parent.name,nullif(u.dept_name,''),'未分部门') dept,
 CASE WHEN parent.id IS NULL THEN u.manager_id ELSE d.id END team_id,
 CASE WHEN parent.id IS NULL THEN coalesce(leader.name||'组','未分组') ELSE d.name END team,
 u.id owner_id,u.name owner,f.brand,round(f.target*?::numeric,6) target_wan,f.amount signed_wan
 FROM f JOIN (?) u ON u.id=f.owner_id LEFT JOIN sys_depts d ON d.id=u.dept_id
 LEFT JOIN sys_depts parent ON parent.id=d.parent_id LEFT JOIN sys_users leader ON leader.id=u.manager_id
 ORDER BY 1,3,5,7`
	var facts []fact
	if err := m.db(c).Raw(sql, b.Year, b.Start, b.End, b.Brand, b.Brand, b.Factor, b.People).Scan(&facts).Error; err != nil {
		fail(c, err)
		return
	}
	out := grid(facts)
	if mode == "productOp" || mode == "strategicTarget" || mode == "originalTarget" {
		if err := m.brandDetails(c, b, contractType, out); err != nil {
			fail(c, err)
			return
		}
	}
	if mode == "customerOp" {
		custOp, err := m.queryCustomerOp(c, b)
		if err != nil {
			fail(c, err)
			return
		}
		if custOp != nil {
			out["customerOp"] = custOp
		}
	}
	m.respond(c, key, out)
}

func (m module) cached(c *gin.Context, b report, name string) (string, bool) {
	ctx := c.Request.Context()
	cache := m.deps.Redis
	var key string
	// 组织权限可随时变化，仅共享管理员全量视图，受限视图始终实时裁剪。
	if cache != nil && m.deps.Cfg != nil && shared.CurrentUser(c).IsAdmin {
		version, err := cache.Get(ctx, m.deps.RedisKey("bi_cache:revision")).Result()
		if err == nil || err == redis.Nil {
			key = m.deps.RedisKey(fmt.Sprintf("bi_cache:%s:%s:%s:%s:%g:%t:%t:%q:%q", name, version, b.Start.Format(time.DateOnly), b.Period, b.Factor, b.Contracts, b.Targets, b.Brand, b.Dept))
			if raw, err := cache.Get(ctx, key).Bytes(); err == nil && json.Valid(raw) {
				c.Data(http.StatusOK, "application/json; charset=utf-8", raw)
				return key, true
			}
		}
	}

	return key, false
}

func (m module) respond(c *gin.Context, key string, data any) {
	if key != "" {
		if raw, err := json.Marshal(response.Envelope{Message: "ok", Data: data}); err == nil {
			m.deps.Redis.Set(c.Request.Context(), key, raw, 3*time.Second)
			c.Data(http.StatusOK, "application/json; charset=utf-8", raw)
			return
		}
	}
	response.OK(c, data)
}

func (m module) command(c *gin.Context) {
	b, ok := m.prepare(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	finance := b.Contracts && m.enabled(ctx, "commerce.finance")
	region := strings.TrimSpace(c.Query("region"))
	if region == "全部大区" {
		region = ""
	}
	channel := b.Period == "YEAR" && b.Year == defaultYear(0) && b.Available["chn_partners"] && m.enabled(ctx, "basics.channel")
	key, hit := m.cached(c, b, fmt.Sprintf("screen:%t:%t:%t:%q", b.Projects, finance, channel, region))
	if hit {
		return
	}
	target, projects, partners := "0", "0", "0"
	if b.Targets {
		target = `(SELECT sum(product_target_wan+renew_target_wan+strategic_target_wan)*factor FROM tgt_sales_targets t JOIN people p ON t.owner_id=p.id WHERE t.year=yr)`
	}
	if b.Projects {
		projects = `(SELECT count(*) FROM sal_projects x JOIN people p ON p.id=x.owner_id WHERE x.stage_active AND x.stage NOT IN ('4-1','lost'))`
	}
	if channel {
		partners = `(SELECT sum(annual_output)/10000 FROM chn_partners x JOIN people p ON p.id=x.owner_id WHERE x.status='合作中' AND (region_filter='' OR x.region=region_filter))`
	}
	contracts := `SELECT 0 mon,0 amount,0 paid WHERE false`
	if b.Contracts {
		paid := "0"
		if finance {
			paid = "sum(received_amount)/10000"
		}
		contracts = `SELECT extract(month FROM coalesce(sealed_at,c.created_at) AT TIME ZONE 'Asia/Shanghai')::int mon,
  sum(total_amount)/10000 amount,` + paid + ` paid FROM com_sales_contracts c JOIN people p ON p.id=c.owner_id,cfg
  WHERE ` + signed + ` AND coalesce(sealed_at,c.created_at)>=lo AND coalesce(sealed_at,c.created_at)<hi GROUP BY 1`
	}
	sql := `WITH people AS (?),cfg AS (SELECT ?::int yr,?::numeric factor,?::timestamptz lo,?::timestamptz hi,?::text region_filter),
 sales AS (` + contracts + `), overview AS (SELECT ` + target + ` target,` + projects + ` projects,` + partners + ` channel FROM cfg)
 SELECT * FROM overview LEFT JOIN sales ON true`
	var rows []struct {
		Target, Channel, Amount, Paid float64
		Projects, Mon                 int
	}
	if err := m.db(c).Raw(sql, b.People, b.Year, b.Factor, b.Start, b.End, region).Scan(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	var monthly, received [12]float64
	var direct, paid float64
	for _, r := range rows {
		if r.Mon > 0 {
			monthly[r.Mon-1], received[r.Mon-1] = r.Amount, r.Paid
			direct += r.Amount
			paid += r.Paid
		}
	}
	r := rows[0]
	grand := roundWan(direct + r.Channel)
	result := gin.H{"asOf": time.Now(), "contractEnabled": b.Contracts, "channelEnabled": channel,
		"isEmptyData": grand == 0 && r.Projects == 0 && r.Target == 0, "grandTotalWan": grand, "targetTotalWan": roundWan(r.Target),
		"directTotalWan": roundWan(direct), "channelTotalWan": r.Channel, "achieveRate": 100 * divide(grand, r.Target),
		"directRatio": 100 * divide(direct, grand), "channelRatio": 100 * divide(r.Channel, grand),
		"projectCount": r.Projects, "monthlySigned": monthly, "monthlyCollected": received}
	if finance {
		result["collectRate"] = 100 * divide(paid, direct)
		result["uncollectedWan"] = roundWan(direct - paid)
	}
	m.respond(c, key, result)
}

type progressRecord struct {
	ID         string    `json:"id"`
	SourceType string    `json:"sourceType"`
	SourceID   string    `json:"sourceId"`
	Code       string    `json:"code"`
	Title      string    `json:"title"`
	Category   string    `json:"category"`
	Department string    `json:"department"`
	Owner      string    `json:"owner"`
	Stage      string    `json:"stage"`
	Progress   int       `json:"progress"`
	Amount     float64   `json:"amount"`
	Health     string    `json:"health"`
	DueDate    string    `json:"dueDate"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

type realtimeDeptStat struct {
	Department  string `json:"department"`
	AvgProgress int    `json:"avgProgress"`
	Count       int    `json:"count"`
}

var coreRealtimeDepts = []string{"销售一部", "销售二部", "售前方案部", "商务中心", "交付工程部", "售后服务中心"}

func normalizeRealtimeDept(raw string) string {
	d := strings.TrimSpace(raw)
	if idx := strings.Index(d, "（"); idx > 0 {
		d = strings.TrimSpace(d[:idx])
	}
	if idx := strings.Index(d, "("); idx > 0 {
		d = strings.TrimSpace(d[:idx])
	}
	switch {
	case d == "":
		return "未分部门"
	case strings.Contains(d, "销售一部"):
		return "销售一部"
	case strings.Contains(d, "销售二部"):
		return "销售二部"
	case strings.Contains(d, "售前"):
		return "售前方案部"
	case strings.Contains(d, "商务") || strings.Contains(d, "财务"):
		return "商务中心"
	case strings.Contains(d, "交付") || strings.Contains(d, "工程"):
		return "交付工程部"
	case strings.Contains(d, "售后") || strings.Contains(d, "技服"):
		return "售后服务中心"
	default:
		return d
	}
}

func resolveProgressRowDept(row progressRecord) string {
	switch row.SourceType {
	case "delivery":
		return "交付工程部"
	case "contract":
		return "商务中心"
	case "project":
		if row.Stage == "2-1" || strings.Contains(row.Stage, "方案") {
			return "售前方案部"
		}
		return normalizeRealtimeDept(row.Department)
	default:
		return normalizeRealtimeDept(row.Department)
	}
}

func buildRealtimeDeptStats(rows []progressRecord, extraDeptAvg map[string]int) []realtimeDeptStat {
	deptSum := map[string]int{}
	deptCount := map[string]int{}
	extraOrder := []string{}
	coreSet := make(map[string]bool, len(coreRealtimeDepts))
	for _, cd := range coreRealtimeDepts {
		coreSet[cd] = true
	}

	for _, row := range rows {
		dept := normalizeRealtimeDept(row.Department)
		if !coreSet[dept] && deptCount[dept] == 0 {
			extraOrder = append(extraOrder, dept)
		}
		deptSum[dept] += row.Progress
		deptCount[dept]++
	}

	stats := make([]realtimeDeptStat, 0, len(coreRealtimeDepts)+len(extraOrder))
	for _, cd := range coreRealtimeDepts {
		cnt := deptCount[cd]
		avg := 0
		switch {
		case cnt > 0:
			avg = (deptSum[cd] + cnt/2) / cnt
		case extraDeptAvg != nil && extraDeptAvg[cd] > 0:
			avg = extraDeptAvg[cd]

		}
		stats = append(stats, realtimeDeptStat{
			Department:  cd,
			AvgProgress: avg,
			Count:       cnt,
		})
	}
	for _, d := range extraOrder {
		cnt := deptCount[d]
		avg := 0
		if cnt > 0 {
			avg = (deptSum[d] + cnt/2) / cnt
		}
		stats = append(stats, realtimeDeptStat{
			Department:  d,
			AvgProgress: avg,
			Count:       cnt,
		})
	}
	return stats
}

func (m module) realtime(c *gin.Context) {
	b, ok := m.prepare(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	var parts []string
	if b.Projects {
		parts = append(parts, `SELECT 'project',id,project_no,name,'销售商机',owner_id,stage,win_rate,expected_amount,expected_sign_date,updated_at FROM sal_projects WHERE stage<>'lost'`)
	}
	if b.Contracts {
		parts = append(parts, `SELECT 'contract',id,contract_no,title,'合同回款',owner_id,fulfillment_node,progress_pct,total_amount,due_date,
  greatest(created_at,delivered_at,sealed_at) FROM com_sales_contracts`)
	}
	if b.Available["del_pmp_orders"] && m.enabled(ctx, "consign.pmpDelivery") {
		parts = append(parts, `SELECT 'delivery',id,order_no,customer_name,'项目交付',owner_id,pmp_stage,
   (array_position(ARRAY['启动','执行','收尾','复核','推送','评价','完成'],pmp_stage)-1)*100/6,
   contract_amount,NULL::date,updated_at FROM del_pmp_orders WHERE order_type='DELIVERY'`)
	}
	if b.Available["chn_partners"] && m.enabled(ctx, "basics.channel") {
		parts = append(parts, `SELECT 'channel',id,code,name,'渠道合作',owner_id,status,0,annual_output,NULL::date,coalesce(last_visit_at,created_at) FROM chn_partners`)
	}
	rows := []progressRecord{}
	if len(parts) > 0 {
		sql := `WITH x(source_type,source_id,code,title,category,owner_id,stage,progress,amount,due,updated_at) AS (` + strings.Join(parts, " UNION ALL ") + `)
  SELECT x.*,u.dept_name department,u.name owner,coalesce(due::text,'') due_date,
  CASE WHEN progress>=100 THEN '已完成' WHEN due<current_date THEN '风险预警' WHEN due<=current_date+7 THEN '临期关注' ELSE '正常推进' END health
  FROM x JOIN (?) u ON u.id=x.owner_id ORDER BY updated_at DESC,source_type,source_id`
		if err := m.db(c).Raw(sql, b.People).Scan(&rows).Error; err != nil {
			fail(c, err)
			return
		}
	}

	count := map[string]int{}
	total := 0
	category, health, department := c.Query("category"), c.Query("health"), c.Query("department")
	kw := strings.ToLower(strings.TrimSpace(c.Query("keyword")))
	filtered := rows[:0]
	for _, row := range rows {
		row.Department = resolveProgressRowDept(row)
		if category != "" && category != "全部" && row.Category != category {
			continue
		}
		if health != "" && health != "全部" && row.Health != health {
			continue
		}
		if department != "" && department != "全部部门" && row.Department != normalizeRealtimeDept(department) {
			continue
		}
		if kw != "" && !strings.Contains(strings.ToLower(strings.Join([]string{row.Code, row.Title, row.Owner, row.Department, row.Stage}, " ")), kw) {
			continue
		}
		row.ID = row.SourceType + "-" + row.SourceID
		filtered = append(filtered, row)
		count[row.Health]++
		total += row.Progress
	}
	rows = filtered

	extraDeptAvg := map[string]int{}
	unfiltered := category == "" && health == "" && department == "" && kw == ""
	if unfiltered && b.Available["syn_work_plans"] && m.enabled(ctx, "synergy.portal") {
		var plans []struct {
			DeptName string
			AvgPct   int
		}
		if err := m.db(c).Raw(`SELECT wp.dept_name, round(avg(wp.progress))::int avg_pct
  FROM syn_work_plans wp JOIN (?) u ON u.id=wp.owner_id GROUP BY wp.dept_name`, b.People).Scan(&plans).Error; err == nil {
			for _, p := range plans {
				norm := normalizeRealtimeDept(p.DeptName)
				if p.AvgPct > 0 {
					extraDeptAvg[norm] = p.AvgPct
				}
			}
		}
	}
	if unfiltered && m.enabled(ctx, "consign.ticket400") && b.Available["srv_tickets_400"] && extraDeptAvg["售后服务中心"] == 0 {
		var svc struct{ AvgPct int }
		if err := m.db(c).Raw(`SELECT coalesce(round(avg(
  CASE status WHEN '已关闭' THEN 100 WHEN '待客户确认' THEN 90 WHEN '处理中' THEN 70 ELSE 45 END
  ))::int, 0) avg_pct FROM srv_tickets_400 t JOIN (?) staff ON staff.id=t.assignee_id`, b.People).Scan(&svc).Error; err == nil && svc.AvgPct > 0 {
			extraDeptAvg["售后服务中心"] = svc.AvgPct
		}
	}

	deptStats := buildRealtimeDeptStats(rows, extraDeptAvg)
	response.OK(c, gin.H{"rows": rows, "deptStats": deptStats, "syncedAt": time.Now(), "stats": gin.H{
		"avgProgress": divide(float64(total), float64(len(rows))), "doneCount": count["已完成"], "warnCount": count["临期关注"],
		"riskCount": count["风险预警"], "normalCount": count["正常推进"]}})
}

// Use the report's authorized owner set and time bounds for the split. One union
// keeps contract revenue independent of the number of projects for a customer.
func (m module) brandDetails(c *gin.Context, b report, kind string, out gin.H) error {
	contracts := `SELECT ''::text owner_id,''::text brand,''::text customer_id,0 fresh,0 renewal,0 pipeline WHERE false`
	if b.Contracts {
		contracts = `SELECT owner_id,coalesce(nullif(brand,''),'未分配'),customer_id,
          CASE WHEN true` + contractFilter("新购") + ` THEN total_amount ELSE 0 END,
          CASE WHEN true` + contractFilter("续费") + ` THEN total_amount ELSE 0 END,0
          FROM com_sales_contracts,cfg WHERE ` + signed + contractFilter(kind) + `
          AND owner_id IN (SELECT id FROM people) AND coalesce(sealed_at,created_at)>=lo AND coalesce(sealed_at,created_at)<hi`
	}
	projects := `SELECT ''::text owner_id,''::text brand,''::text customer_id,0 fresh,0 renewal,0 pipeline WHERE false`
	if b.Projects {
		projects = `SELECT owner_id,brand,customer_id,0,0,amount FROM (` + pipelineDetails(b) + `) p`
	}
	// 在去重和合计之前按品牌、负责人及年度战略标记裁剪，不能仅过滤返回的品牌列表。
	filter := ` WHERE (?='' OR d.brand=ANY(string_to_array(?,',')))`
	if c.Query("mode") == "strategicTarget" {
		if b.Targets {
			filter += ` AND EXISTS(SELECT 1 FROM tgt_sales_targets t JOIN tgt_sales_product_lines l ON l.target_id=t.id
			WHERE t.year=extract(year FROM (SELECT first_day FROM cfg)) AND t.owner_id=d.owner_id AND l.brand=d.brand AND l.is_strategic)`
		} else {
			filter += " AND false"
		}
	}
	customers := "0"
	if b.Available["crm_customers"] {
		customers = "(SELECT count(*) FROM crm_customers WHERE owner_id IN (SELECT id FROM people))"
	}
	q := `WITH people AS (?),cfg AS (SELECT ?::timestamptz lo,?::timestamptz hi,?::date first_day,?::date last_day),
      details(owner_id,brand,customer_id,fresh,renewal,pipeline) AS (` + contracts + " UNION ALL " + projects + `)
      SELECT brand,grouping(brand)=1 AS overall, count(distinct nullif(customer_id,'')) AS client_count,
        sum(fresh)/10000 AS new_wan,sum(renewal)/10000 AS renew_wan,sum(pipeline)/10000 AS pipeline_wan,
        ` + customers + ` AS customer_base FROM details d` + filter + ` GROUP BY GROUPING SETS ((brand),())`
	var rows []struct {
		Brand        string  `json:"-"`
		Overall      bool    `json:"-"`
		ClientCount  int     `json:"clientCount"`
		CustomerBase int     `json:"-"`
		NewWan       float64 `json:"newWan"`
		RenewWan     float64 `json:"renewWan"`
		PipelineWan  float64 `json:"pipelineWan"`
	}
	if err := m.db(c).Raw(q, b.People, b.Start, b.End, b.Start.Format(time.DateOnly), b.End.Format(time.DateOnly), b.Brand, b.Brand).Scan(&rows).Error; err != nil {
		return err
	}
	stats := gin.H{}
	for _, row := range rows {
		if row.Overall {
			out["customerBase"], out["coveredCustomers"] = row.CustomerBase, row.ClientCount
		} else {
			stats[row.Brand] = row
		}
	}
	// 仅有在途项目的品牌也应出现在经营明细中。
	brands := out["brands"].([]string)
	known := map[string]bool{}
	for _, brand := range brands {
		known[brand] = true
	}
	for brand := range stats {
		if !known[brand] {
			brands = append(brands, brand)
		}
	}
	sort.Strings(brands)
	out["brands"], out["brandStats"] = brands, stats
	return nil
}
