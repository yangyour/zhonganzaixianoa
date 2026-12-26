package analytics

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var metricCodeAliases = map[string]string{
	"KPI_SALES_SIGN":       "KPI_CONTRACT_SIGNED",
	"KPI_STRATEGIC_SIGN":   "KPI_STRATEGIC_SIGNED",
	"KPI_CASH_COLLECT":     "KPI_RECEIPT_VERIFIED",
	"KPI_GROSS_PROFIT":     "KPI_NET_MARGIN",
	"KPI_VISIT_ONSITE":     "KPI_ONSITE_VISITS",
	"KPI_EFFECTIVE_FOLLOW": "KPI_PROJECT_FOLLOWS",
	"KPI_PRESALES_TECH_OK": "KPI_PRESALES_WIN",
	"KPI_PRESALES_DOC":     "KPI_PROPOSAL_ARCHIVED",
	"KPI_PRESALES_TRAIN":   "KPI_TRAINING_SESSIONS",
	"KPI_DELIVERY_ONTIME":  "KPI_PMP_ONTIME",
	"KPI_KA_OUTPUT":        "KPI_KA_ATTAINMENT",
}

func canonicalMetricCode(code string) string {
	trimmed := strings.TrimSpace(code)
	if mapped, ok := metricCodeAliases[trimmed]; ok {
		return mapped
	}
	return trimmed
}

func resolveEvidencePeriod(start, end, periodLabel string) (string, string) {
	if start != "" && end != "" {
		if s, e1 := time.Parse(time.DateOnly, start); e1 == nil {
			if e, e2 := time.Parse(time.DateOnly, end); e2 == nil && !e.Before(s) {
				return start, end
			}
		}
	}
	yr := defaultYear(0)
	fields := strings.Fields(strings.ToUpper(strings.TrimSpace(periodLabel)))
	quarter := ""
	for _, f := range fields {
		if len(f) == 4 {
			if parsed, err := strconv.Atoi(f); err == nil && parsed >= 1900 && parsed <= 9999 {
				yr = parsed
			}
		}
		if f == "Q1" || f == "Q2" || f == "Q3" || f == "Q4" {
			quarter = f
		}
	}
	switch quarter {
	case "Q1":
		return fmt.Sprintf("%d-01-01", yr), fmt.Sprintf("%d-03-31", yr)
	case "Q2":
		return fmt.Sprintf("%d-04-01", yr), fmt.Sprintf("%d-06-30", yr)
	case "Q3":
		return fmt.Sprintf("%d-07-01", yr), fmt.Sprintf("%d-09-30", yr)
	case "Q4":
		return fmt.Sprintf("%d-10-01", yr), fmt.Sprintf("%d-12-31", yr)
	default:
		return fmt.Sprintf("%d-01-01", yr), fmt.Sprintf("%d-12-31", yr)
	}
}

func defaultYear(year int) int {
	if year == 0 {
		return time.Now().In(shanghai).Year()
	}
	return year
}

func fail(c *gin.Context, err error) {
	var pg *pgconn.PgError
	switch {
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在或无权访问")
	case errors.Is(err, errMarginDenied):
		response.Forbidden(c, "无权查看毛利明细")
	case errors.Is(err, errInvalid):
		response.BadRequest(c, "请检查指标、权重和考核人员")
	case errors.As(err, &pg) && pg.Code == "23505":
		response.BadRequest(c, "记录已存在")
	case errors.As(err, &pg) && pg.Code == "23503" && (c.Request.Method == "DELETE" || pg.TableName == "kpi_evaluations"):
		response.Fail(c, 409, 40901, "已被使用，无法删除或替换")
	case errors.As(err, &pg) && (pg.Code == "23503" || pg.Code == "23514" || pg.Code == "22003"):
		response.BadRequest(c, "请检查关联记录和数值范围")
	default:
		_ = c.Error(err)
		response.ServerError(c, "读取或保存数据失败")
	}
}

func (m module) quarters(c *gin.Context) {
	var r ratios
	if c.Request.Method == "GET" {
		var p period
		if c.ShouldBindQuery(&p) != nil {
			response.BadRequest(c, "年份无效")
			return
		}
		result, err := getRatios(m.db(c), defaultYear(p.Year))
		if err != nil {
			fail(c, err)
			return
		}
		response.OK(c, result)
		return
	}
	if c.ShouldBindJSON(&r) != nil || !r.valid() {
		response.BadRequest(c, "四个季度权重合计须为 100%")
		return
	}
	r.Year = defaultYear(r.Year)
	err := m.db(c).Table("tgt_quarter_ratios").Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "year"}}, DoUpdates: clause.AssignmentColumns([]string{"q1", "q2", "q3", "q4"})}).Create(&r).Error
	if err != nil {
		fail(c, err)
		return
	}
	m.invalidateReports(c)
	response.OK(c, r)
}

func (m module) invalidateReports(c *gin.Context) {
	if m.deps.Redis != nil && m.deps.Cfg != nil {
		m.deps.Redis.Incr(c.Request.Context(), m.deps.RedisKey("bi_cache:revision"))
	}
}

func (m module) deleteSales(c *gin.Context) {
	db := m.db(c)
	// Product allocations are owned by this annual target (ON DELETE CASCADE).
	res := db.Exec("DELETE FROM tgt_sales_targets WHERE id=? AND owner_id IN (?)", c.Param("id"), m.people(db, shared.CurrentUser(c)).Select("u.id"))
	if res.Error != nil {
		fail(c, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	m.invalidateReports(c)
	response.OK(c, gin.H{"id": c.Param("id")})
}

func (m module) deleteKA(c *gin.Context) {
	id := c.Param("id")
	var p period
	if c.ShouldBindQuery(&p) != nil || p.Year == 0 {
		response.BadRequest(c, "请指定要删除的目标年度")
		return
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var client struct {
			ID           string
			AnnualTarget float64
		}
		if err := tx.Table("crm_customers").Clauses(clause.Locking{Strength: "UPDATE"}).
			Select("id,annual_target").Where("id=? AND owner_id IN (?)", id, m.people(tx, shared.CurrentUser(c)).Select("u.id")).Take(&client).Error; err != nil {
			return err
		}
		res := tx.Exec("DELETE FROM tgt_ka_client_targets WHERE year=? AND customer_id=?", p.Year, id)
		if res.Error != nil {
			return res.Error
		}
		if p.Year == defaultYear(0) && client.AnnualTarget != 0 {
			return tx.Table("crm_customers").Where("id=?", id).Update("annual_target", 0).Error
		}
		if res.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	m.invalidateReports(c)
	response.OK(c, gin.H{"customerId": id, "year": p.Year})
}

func (m module) putSales(c *gin.Context) {
	var t salesTarget
	if c.ShouldBindJSON(&t) != nil || (t.OwnerID == "" && strings.TrimSpace(t.Owner) == "") || t.ProductTargetWan < 0 || t.RenewTargetWan < 0 || t.StrategicTargetWan < 0 {
		response.BadRequest(c, "请填写负责人和有效目标")
		return
	}
	t.Year = defaultYear(t.Year)
	seen := map[string]bool{}
	var sum float64
	for i := range t.BrandTargets {
		l := &t.BrandTargets[i]
		l.Brand = strings.TrimSpace(l.Brand)
		if l.Brand == "" || seen[l.Brand] || l.TargetWan < 0 {
			response.BadRequest(c, "品牌重复或目标无效")
			return
		}
		seen[l.Brand] = true
		sum += roundWan(l.TargetWan)
	}
	if roundWan(sum) > roundWan(t.ProductTargetWan+t.RenewTargetWan+t.StrategicTargetWan) {
		response.BadRequest(c, "产品线目标超过总目标")
		return
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		q := m.people(tx, shared.CurrentUser(c))
		if t.OwnerID != "" {
			q = q.Where("u.id=?", t.OwnerID)
		} else {
			q = q.Where("u.name=?", strings.TrimSpace(t.Owner))
		}
		var owners []struct{ ID, Name, DeptName string }
		if err := q.Limit(2).Find(&owners).Error; err != nil {
			return err
		}
		if len(owners) != 1 {
			return gorm.ErrRecordNotFound
		}
		owner := owners[0]
		t.OwnerID, t.Owner, t.Dept = owner.ID, owner.Name, owner.DeptName
		sql := `INSERT INTO tgt_sales_targets(id,year,owner_id,product_target_wan,renew_target_wan,strategic_target_wan)
   VALUES(?,?,?,?,?,?)`
		if c.Request.Method == "PUT" {
			sql += ` ON CONFLICT(year,owner_id) DO UPDATE SET product_target_wan=excluded.product_target_wan,
   renew_target_wan=excluded.renew_target_wan,strategic_target_wan=excluded.strategic_target_wan`
		}
		if err := tx.Raw(sql+" RETURNING id",
			uuid.NewString(), t.Year, t.OwnerID, t.ProductTargetWan, t.RenewTargetWan, t.StrategicTargetWan).Row().Scan(&t.ID); err != nil {
			return err
		}
		if err := tx.Exec("DELETE FROM tgt_sales_product_lines WHERE target_id=?", t.ID).Error; err != nil {
			return err
		}
		if len(t.BrandTargets) == 0 {
			return nil
		}
		for i := range t.BrandTargets {
			t.BrandTargets[i].TargetID = t.ID
		}
		return tx.Table("tgt_sales_product_lines").Create(&t.BrandTargets).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	m.invalidateReports(c)
	response.OK(c, t)
}

func (m module) kaClients(c *gin.Context) {
	var p period
	if c.ShouldBindQuery(&p) != nil {
		response.BadRequest(c, "年份无效")
		return
	}
	p.Year = defaultYear(p.Year)
	db := m.db(c)
	// 本年目标以 360° 客户档案为准，往年取年度快照。合同已汇总到客户粒度。
	output := `SELECT ''::text customer_id,0 output_amount WHERE false`
	if m.enabled(c.Request.Context(), "commerce.salesContract") {
		output = `SELECT customer_id,output_amount FROM v_ka_customer_annual_output WHERE year=(SELECT yr FROM cfg)`
	}
	if !shared.CurrentUser(c).IsAdmin && m.enabled(c.Request.Context(), "commerce.salesContract") {
		output = `SELECT customer_id,sum(total_amount) output_amount FROM com_sales_contracts,cfg
 WHERE owner_id IN (SELECT id FROM people) AND ` + signed + ` AND extract(year FROM coalesce(sealed_at,created_at) AT TIME ZONE 'Asia/Shanghai')=yr GROUP BY customer_id`
	}
	projects := `SELECT ''::text customer_id,0 pipeline_yuan,0 must_win_yuan,0 iron_count WHERE false`
	deliveries := `SELECT ''::text customer_id,0 delivery_count WHERE false`
	if m.enabled(c.Request.Context(), "sales.projects") {
		projects = `SELECT customer_id,expected_amount pipeline_yuan,
            CASE WHEN win_status='必签' THEN expected_amount ELSE 0 END must_win_yuan,
            is_iron_triangle::int iron_count FROM sal_projects
            WHERE owner_id IN (SELECT id FROM people) AND stage_active AND stage NOT IN ('4-1','lost')
            AND expected_sign_date>=make_date((SELECT yr FROM cfg),1,1)
            AND expected_sign_date<make_date((SELECT yr FROM cfg)+1,1,1)`
	}
	if m.enabled(c.Request.Context(), "consign.pmpDelivery") {
		deliveries = `SELECT customer_id,1 AS delivery_count FROM del_pmp_orders
            WHERE owner_id IN (SELECT id FROM people) AND order_type='DELIVERY' AND pmp_stage<>'完成'`
	}
	sql := `WITH people AS (?),cfg AS (SELECT ?::int yr,?::int current_year),o AS (` + output + `),
    projects AS (` + projects + `), deliveries AS (` + deliveries + `),
 facts AS (
    SELECT customer_id COLLATE "C" customer_id,sum(output_amount) output_amount,sum(pipeline_yuan)/10000 pipeline_wan,
      sum(must_win_yuan)/10000 must_win_wan,sum(iron_count) iron_count,sum(delivery_count) delivery_count
    FROM (
        SELECT customer_id, output_amount,0 AS pipeline_yuan,0 AS must_win_yuan,0 AS iron_count,0 AS delivery_count FROM o
        UNION ALL SELECT customer_id,0,pipeline_yuan,must_win_yuan,iron_count,0 FROM projects
        UNION ALL SELECT customer_id,0,0,0,0,delivery_count FROM deliveries
    ) facts_by_source GROUP BY 1
 ),
 clients AS (SELECT c.id customer_id,c.name customer_name,c.owner_id,
 coalesce(nullif(c.owner_name,''),u.name) owner_name,coalesce(c.industry,'') industry,
 coalesce(c.tier,'') tier,coalesce(c.is_iron_triangle,false) is_iron_triangle,yr AS year,
 CASE WHEN yr=current_year THEN c.annual_target ELSE t.annual_target END annual_target,
 t.quarter_target_wan,coalesce(o.output_amount,0) output_amount,
 coalesce(o.pipeline_wan,0) AS pipeline_wan,coalesce(o.must_win_wan,0) AS must_win_wan,
 coalesce(o.iron_count,0) AS iron_project_count,coalesce(o.delivery_count,0) AS active_delivery_count,
 coalesce(ps.name,'') AS pre_sales_owner,coalesce(ds.name,'') AS after_sales_owner
 FROM cfg CROSS JOIN crm_customers c JOIN people u ON u.id=c.owner_id
 LEFT JOIN sys_users ps ON ps.id=c.pre_sales_owner_id LEFT JOIN sys_users ds ON ds.id=c.delivery_owner_id
 LEFT JOIN tgt_ka_client_targets t ON t.customer_id=c.id AND t.year=yr
 LEFT JOIN facts o ON o.customer_id=c.id WHERE t.customer_id IS NOT NULL OR (yr=current_year AND c.annual_target>0))
 SELECT customer_id,customer_name,owner_id,owner_name,industry,tier,is_iron_triangle,year,
 annual_target::float8,quarter_target_wan::float8,output_amount::float8,pipeline_wan::float8,must_win_wan::float8,
 iron_project_count,active_delivery_count,pre_sales_owner,after_sales_owner,
 coalesce(round(100*output_amount/nullif(annual_target,0),2),0)::float8 FROM clients
 WHERE (?='' OR tier=?) AND (NOT ? OR is_iron_triangle)
 AND (?='%%' OR concat_ws(' ',customer_name,industry,owner_name) ILIKE ?) ORDER BY customer_id COLLATE "C"`
	tier := strings.TrimSpace(c.Query("tier"))
	if tier == "全部" {
		tier = ""
	}
	kw := "%" + strings.TrimSpace(c.Query("keyword")) + "%"
	// 大客户列表一次返回全量，直接扫描固定列，避免逐行反射映射。
	result, err := db.Raw(sql, m.people(db, shared.CurrentUser(c)), p.Year, defaultYear(0), tier, tier, c.Query("onlyIron") == "true", kw, kw).Rows()
	if err != nil {
		fail(c, err)
		return
	}
	defer result.Close()
	rows := []kaClient{}
	for result.Next() {
		var row kaClient
		if err := result.Scan(&row.CustomerID, &row.CustomerName, &row.OwnerID, &row.OwnerName, &row.Industry, &row.Tier, &row.IsIronTriangle, &row.Year,
			&row.AnnualTarget, &row.QuarterTargetWan, &row.OutputAmount, &row.PipelineWan, &row.MustWinWan,
			&row.IronProjectCount, &row.ActiveDeliveryCount, &row.PreSalesOwner, &row.AfterSalesOwner, &row.AchievePct); err != nil {
			fail(c, err)
			return
		}
		rows = append(rows, row)
	}
	if err := result.Err(); err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

func (m module) putKA(c *gin.Context) {
	var in struct {
		CustomerID       string   `json:"customerId"`
		Year             int      `json:"year"`
		AnnualTarget     *float64 `json:"annualTarget"`
		AnnualTargetWan  *float64 `json:"annualTargetWan"`
		QuarterTargetWan *float64 `json:"quarterTargetWan"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写客户和年度目标")
		return
	}
	if id := c.Param("id"); id != "" && in.CustomerID != "" && id != in.CustomerID {
		response.BadRequest(c, "客户编号不一致")
		return
	}
	if strings.TrimSpace(in.CustomerID) == "" {
		in.CustomerID = strings.TrimSpace(c.Param("id"))
	}
	if in.AnnualTarget == nil && in.AnnualTargetWan != nil {
		v := roundWan(*in.AnnualTargetWan * 10000)
		in.AnnualTarget = &v
	}
	if in.CustomerID == "" || in.AnnualTarget == nil || *in.AnnualTarget < 0 || (in.QuarterTargetWan != nil && *in.QuarterTargetWan < 0) {
		response.BadRequest(c, "请填写客户和年度目标")
		return
	}
	in.Year = defaultYear(in.Year)
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var id string
		if err := tx.Table("crm_customers").Select("id").Where("id=? AND owner_id IN (?)", in.CustomerID, m.people(tx, shared.CurrentUser(c)).Select("u.id")).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&id).Error; err != nil {
			return err
		}
		sql := "INSERT INTO tgt_ka_client_targets(year,customer_id,annual_target,quarter_target_wan) VALUES(?,?,?,?)"
		if c.Request.Method == "PUT" {
			sql += " ON CONFLICT(year,customer_id) DO UPDATE SET annual_target=excluded.annual_target, quarter_target_wan=coalesce(excluded.quarter_target_wan,tgt_ka_client_targets.quarter_target_wan)"
		}
		if err := tx.Exec(sql, in.Year, id, *in.AnnualTarget, in.QuarterTargetWan).Error; err != nil {
			return err
		}
		if in.Year == defaultYear(0) {
			return tx.Table("crm_customers").Where("id=?", id).Update("annual_target", *in.AnnualTarget).Error
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	m.invalidateReports(c)
	response.OK(c, in)
}

// 返回与远端采集器一致的口径，避免客户端沿用演示指标的单位和计算规则。
func describeMetric(def *metric) {
	if !def.Builtin {
		return
	}
	switch def.Code {
	case "KPI_STRATEGIC_SIGNED":
		def.Description = "按负责人当年标记的战略品牌汇总已签约合同金额"
	case "KPI_RECEIPT_VERIFIED":
		def.BehaviorSourceLabel = "收款核销"
		def.Description = "本人负责合同在考核期内的核销金额"
	case "KPI_NET_MARGIN":
		def.BehaviorSourceLabel = "签约项目与价格审批"
		def.Description = "按首次签约前最近一次获批的项目毛利计入，低于基线不得分"
	case "KPI_ONSITE_VISITS":
		def.Description = "按已闭环的现场上门日报统计，同日计一次"
	case "KPI_REPORT_ONTIME":
		def.Description = "截至今日按时提交日报的天数占应填工作日的比例，按周一至周五计算"
	case "KPI_NEW_PROJECTS":
		def.Description = "本期新建且已进入方案评估或后续阶段的项目数"
	case "KPI_PROPOSAL_ARCHIVED":
		def.Description = "本人归档方案或配置清单的项目数，每个项目计一次"
		def.Unit = "个"
	case "KPI_PRESALES_WIN_AMT":
		def.BehaviorSourceLabel = "售前项目签约合同"
		def.Description = "本人担任售前的项目在考核期内的签约金额"
	case "KPI_PMP_ONTIME":
		def.Description = "本期计划交付中按期完成的比例，含逾期未完成项目"
	case "KPI_RENEWAL_RATE":
		def.Description = "本期到期维保中已续签金额占应续金额的比例"
	case "KPI_KA_ATTAINMENT":
		def.Description = "本人负责的铁三角客户本期签约金额占年度目标的比例"
	}
}

func (m module) metrics(c *gin.Context) {
	q := m.db(c).Table("kpi_metric_definitions")
	code := strings.TrimSpace(c.Param("code"))
	if code != "" {
		q = q.Where("code=?", canonicalMetricCode(code))
		if c.Request.Method == http.MethodGet {
			var def metric
			if err := q.Take(&def).Error; err != nil {
				fail(c, err)
				return
			}
			describeMetric(&def)
			response.OK(c, def)
			return
		}
		q = q.Where("NOT builtin")
		if c.Request.Method == http.MethodDelete {
			res := q.Delete(&metric{})
			if res.Error != nil {
				fail(c, res.Error)
				return
			}
			if res.RowsAffected == 0 {
				response.NotFound(c, "未找到可删除的自定义指标")
				return
			}
			response.OK(c, gin.H{"code": code})
			return
		}
	}
	if c.Request.Method == "GET" {
		if cat := strings.TrimSpace(c.Query("category")); cat != "" && cat != "全部" {
			q = q.Where("category=?", cat)
		}
		list := []metric{}
		if err := q.Order("code").Find(&list).Error; err != nil {
			fail(c, err)
			return
		}
		for i := range list {
			describeMetric(&list[i])
		}
		response.OK(c, list)
		return
	}
	var def metric
	if c.ShouldBindJSON(&def) != nil {
		response.BadRequest(c, "请检查指标信息")
		return
	}
	def.Code, def.Name, def.Unit = strings.TrimSpace(def.Code), strings.TrimSpace(def.Name), strings.TrimSpace(def.Unit)
	if code != "" && def.Code == "" {
		def.Code = code
	}
	if def.Name == "" || def.Code == "" || (code != "" && code != def.Code) || canonicalMetricCode(def.Code) != def.Code {
		response.BadRequest(c, "请填写指标编码和名称")
		return
	}
	def.Builtin = false
	if def.Unit == "" {
		def.Unit = "次"
	}
	if def.BehaviorSourceTable == "" {
		def.BehaviorSourceTable = "dailyReports"
	}
	if _, ok := customSources[def.BehaviorSourceTable]; !ok {
		response.BadRequest(c, "不支持该取数来源")
		return
	}
	if def.Category == "" {
		def.Category = "过程行为类"
	}
	var res *gorm.DB
	if code == "" {
		res = q.Create(&def)
	} else {
		res = q.Select("*").Omit("code", "builtin").Updates(&def)
	}
	if res.Error != nil {
		fail(c, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		response.NotFound(c, "未找到可编辑的自定义指标")
		return
	}
	response.OK(c, def)
}

func (m module) deleteTemplate(c *gin.Context) {
	id := c.Param("id")
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("DELETE FROM kpi_template_items WHERE template_id=?", id).Error; err != nil {
			return err
		}
		res := tx.Exec("DELETE FROM kpi_templates WHERE id=?", id)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{"id": id})
}

func (m module) templates(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if c.Request.Method == "GET" {
		list := []template{}
		var items []item
		templates := m.db(c).Table("kpi_templates")
		details := m.db(c).Table("kpi_template_items")
		if id != "" {
			templates = templates.Where("id=?", id)
			details = details.Where("template_id=?", id)
		}
		if err := templates.Order("created_at,id").Find(&list).Error; err != nil {
			fail(c, err)
			return
		}
		if err := details.Order("metric_code").Find(&items).Error; err != nil {
			fail(c, err)
			return
		}
		byTemplate := map[string][]item{}
		for _, it := range items {
			byTemplate[it.TemplateID] = append(byTemplate[it.TemplateID], it)
		}
		for i := range list {
			list[i].Items = byTemplate[list[i].ID]
		}
		if id != "" {
			if len(list) == 0 {
				fail(c, gorm.ErrRecordNotFound)
				return
			}
			response.OK(c, list[0])
			return
		}
		response.OK(c, list)
		return
	}
	var t template
	if c.ShouldBindJSON(&t) != nil || strings.TrimSpace(t.Name) == "" {
		response.BadRequest(c, "请检查模板名称、目标值和指标，权重合计须为 100%")
		return
	}
	for i := range t.Items {
		t.Items[i].MetricCode = canonicalMetricCode(t.Items[i].MetricCode)
	}
	if !validItems(t.Items) {
		response.BadRequest(c, "请检查模板名称、目标值和指标，权重合计须为 100%")
		return
	}
	if id != "" {
		if t.ID != "" && t.ID != id {
			response.BadRequest(c, "模板编号不一致")
			return
		}
		t.ID = id
	}
	t.UpdatedAt = time.Now()
	isUpdate := c.Request.Method == "PUT" && strings.TrimSpace(t.ID) != ""
	if !isUpdate {
		t.ID = uuid.NewString()
	}
	t.CreatedBy = shared.CurrentUser(c).ID
	for i := range t.Items {
		t.Items[i].TemplateID = t.ID
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if isUpdate {
			var existing template
			res := tx.Table("kpi_templates").Where("id=?", t.ID).Clauses(clause.Locking{Strength: "UPDATE"}).Limit(1).Find(&existing)
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected == 0 && id != "" {
				return gorm.ErrRecordNotFound
			}
			if res.RowsAffected > 0 {
				t.CreatedBy = existing.CreatedBy
				if err := tx.Table("kpi_templates").Where("id=?", t.ID).Updates(map[string]any{
					"name":        t.Name,
					"target_role": t.TargetRole,
					"cycle":       t.Cycle,
					"updated_at":  t.UpdatedAt,
				}).Error; err != nil {
					return err
				}
				if err := tx.Exec("DELETE FROM kpi_template_items WHERE template_id=?", t.ID).Error; err != nil {
					return err
				}
				return tx.Table("kpi_template_items").Create(&t.Items).Error
			}
		}
		if err := tx.Table("kpi_templates").Create(&t).Error; err != nil {
			return err
		}
		return tx.Table("kpi_template_items").Create(&t.Items).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, t)
}

var errMarginDenied = errors.New("margin access denied")

var errInvalid = errors.New("invalid assignment")

// 只接受有明确年份的派发周期，避免无效标签落入当年全年。
func labeledPeriod(label string) (string, string, error) {
	fields := strings.Fields(strings.ToUpper(label))
	if len(fields) < 1 || len(fields) > 2 {
		return "", "", errInvalid
	}
	if d, err := time.Parse("2006-01", fields[0]); err == nil && len(fields) == 1 && d.Year() >= 1900 {
		return d.Format(time.DateOnly), d.AddDate(0, 1, -1).Format(time.DateOnly), nil
	}
	year, err := strconv.Atoi(fields[0])
	if err != nil || year < 1900 || year > 9999 || len(fields[0]) != 4 {
		return "", "", errInvalid
	}
	if len(fields) == 2 && fields[1] != "全年" && fields[1] != "Q1" && fields[1] != "Q2" && fields[1] != "Q3" && fields[1] != "Q4" {
		return "", "", errInvalid
	}
	start, end := resolveEvidencePeriod("", "", label)
	return start, end, nil
}

// 姓名须在操作者可见范围内唯一匹配。拒绝整批中缺失、重复或同名的人员。
func (m module) namedUsers(tx *gorm.DB, u *shared.AuthUser, names []string) (map[string]string, error) {
	var users []struct{ ID, Name string }
	if err := m.people(tx, u).Where("u.name IN ?", names).Find(&users).Error; err != nil {
		return nil, err
	}
	byName := map[string]string{}
	for _, user := range users {
		if byName[user.Name] != "" {
			return nil, errInvalid
		}
		byName[user.Name] = user.ID
	}
	if len(byName) != len(names) {
		return nil, errInvalid
	}
	for _, name := range names {
		if byName[name] == "" {
			return nil, errInvalid
		}
	}
	return byName, nil
}

// 首次派发也要能选择尚无考核记录的下属，仅返回当前组织范围内的在职人员。
func (m module) assignees(c *gin.Context) {
	type assignee struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		Role string `json:"role"`
	}
	rows := []assignee{}
	err := m.people(m.db(c), shared.CurrentUser(c)).Where("u.status='active'").
		Select("u.id,u.name,coalesce(nullif(u.role_name,''),u.dept_name) role").Order("u.name,u.id").Scan(&rows).Error
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

func (m module) canViewMargin(c *gin.Context) bool {
	u := shared.CurrentUser(c)
	return u.IsAdmin || (m.deps.Perm != nil && m.deps.Perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount"))
}

func (m module) dispatch(c *gin.Context) {
	var in struct {
		EmpNames []string `json:"empNames"`
		Period   string   `json:"period"`
		UserIDs  []string `json:"userIds"`
		Start    string   `json:"periodStart"`
		End      string   `json:"periodEnd"`
	}
	if c.ShouldBindJSON(&in) != nil || len(in.UserIDs)+len(in.EmpNames) == 0 || (len(in.UserIDs) > 0 && len(in.EmpNames) > 0) {
		response.BadRequest(c, "请选择考核人员")
		return
	}
	if in.Start == "" && in.End == "" {
		var err error
		in.Start, in.End, err = labeledPeriod(in.Period)
		if err != nil {
			response.BadRequest(c, "考核周期无效")
			return
		}
	}
	start, e1 := time.Parse(time.DateOnly, in.Start)
	end, e2 := time.Parse(time.DateOnly, in.End)
	if e1 != nil || e2 != nil || end.Before(start) {
		response.BadRequest(c, "考核周期无效")
		return
	}
	var rows []evaluation
	var tpl template
	names := map[string]string{}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if err := tx.Table("kpi_templates").Where("id=?", c.Param("id")).Clauses(clause.Locking{Strength: "SHARE"}).Take(&tpl).Error; err != nil {
			return err
		}
		if len(in.EmpNames) > 0 {
			ids, err := m.namedUsers(tx, shared.CurrentUser(c), in.EmpNames)
			if err != nil {
				return err
			}
			for _, name := range in.EmpNames {
				uid := ids[name]
				in.UserIDs = append(in.UserIDs, uid)
				names[uid] = name
			}
		}
		var items []item
		if err := tx.Table("kpi_template_items").Where("template_id=?", c.Param("id")).Find(&items).Error; err != nil {
			return err
		}
		if !validItems(items) {
			return errInvalid
		}
		// 派发响应含实绩和得分，管理权限不能替代毛利查看权限。
		for _, it := range items {
			if it.MetricCode == "KPI_NET_MARGIN" && !m.canViewMargin(c) {
				return errMarginDenied
			}
		}
		var users []string
		if err := m.people(tx, shared.CurrentUser(c)).Where("u.status='active' AND u.id IN ?", in.UserIDs).Select("u.id").Pluck("u.id", &users).Error; err != nil {
			return err
		}
		if len(users) != len(in.UserIDs) {
			return errInvalid
		}
		for _, user := range users {
			for _, it := range items {
				rows = append(rows, evaluation{ID: uuid.NewString(), UserID: user, TemplateID: it.TemplateID, MetricCode: it.MetricCode,
					PeriodStart: in.Start, PeriodEnd: in.End, Weight: it.Weight, Target: it.Target, Baseline: it.Baseline, Capped: it.Capped})
			}
		}
		if err := m.collect(tx, rows, true); err != nil {
			return err
		}
		for i := range rows {
			row := &rows[i]
			row.SystemActualValue = row.ActualValue
			raw, err := json.Marshal(row.EvidenceRecords)
			if err != nil {
				return err
			}
			row.Snapshot = string(raw)
			row.EvidenceRecords = nil
		}
		return tx.Table("kpi_evaluations").CreateInBatches(&rows, 300).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	if len(in.EmpNames) > 0 {
		records := []gin.H{}
		for _, id := range in.UserIDs {
			var score float64
			var evalID string
			for _, row := range rows {
				if row.UserID == id {
					score += row.Score
					evalID = row.ID
				}
			}
			records = append(records, gin.H{"id": evalID, "empName": names[id], "templateId": tpl.ID, "templateName": tpl.Name, "cycle": tpl.Cycle, "period": in.Period, "status": "考核中", "autoScore": roundOneDecimal(score), "dispatchedAt": time.Now()})
		}
		response.OK(c, records)
		return
	}
	response.OK(c, rows)
}

func (m module) scopedEvaluations(c *gin.Context) *gorm.DB {
	db := m.db(c)
	return db.Table("kpi_evaluations").Where("user_id IN (?)", m.people(db, shared.CurrentUser(c)).Select("u.id"))
}

func (m module) evaluations(c *gin.Context) {
	idParam := strings.TrimSpace(c.Param("id"))
	isEvidenceRoute := idParam != "" || strings.HasSuffix(c.FullPath(), "/evaluations/evidence")
	snapshotValue := "system_actual_value"
	// 400 与 MSP 共用一项指标，停用其中之一时，派发快照也只能统计仍可见的原单。
	ticket400 := m.enabled(c.Request.Context(), "consign.ticket400")
	msp := m.enabled(c.Request.Context(), "integration.msp")
	if ticket400 != msp {
		visible := "srv_tickets_400"
		if msp {
			visible = "srv_msp_synced_tickets"
		}
		snapshotValue = `CASE WHEN kpi_evaluations.metric_code IN (SELECT code FROM kpi_metric_definitions
 WHERE code='KPI_TICKET_CLOSED' OR behavior_source_table='serviceManage')
 THEN (SELECT count(*) FROM jsonb_array_elements(evidence_records) doc WHERE doc->>'source'='` + visible + `')
 ELSE system_actual_value END AS system_actual_value`
	}
	fields := `kpi_evaluations.id,user_id,u.name user_name,kpi_evaluations.template_id,kpi_evaluations.metric_code,
 period_start::text period_start,period_end::text period_end,` + snapshotValue + `,
 calibrated_score,calibration_reason,i.target,i.baseline,i.weight,i.capped`
	q := m.scopedEvaluations(c).
		Joins("JOIN sys_users u ON u.id=kpi_evaluations.user_id").
		Joins("JOIN kpi_template_items i USING(template_id,metric_code)")
	if !m.canViewMargin(c) {
		if canonicalMetricCode(c.Query("metricCode")) == "KPI_NET_MARGIN" {
			response.Forbidden(c, "无权查看毛利明细")
			return
		}
		q = q.Where("kpi_evaluations.metric_code<>?", "KPI_NET_MARGIN")
	}
	if idParam != "" {
		q = q.Where("kpi_evaluations.id=?", idParam)
		fields += ",evidence_records::text evidence_records"
	} else if isEvidenceRoute {
		fields += ",evidence_records::text evidence_records"
	}
	if id := c.Query("userId"); id != "" {
		q = q.Where("user_id=?", id)
	}
	if empName := strings.TrimSpace(c.Query("empName")); empName != "" {
		q = q.Where("u.name=?", empName)
	}
	if id := c.Query("templateId"); id != "" {
		q = q.Where("kpi_evaluations.template_id=?", id)
	}
	if code := strings.TrimSpace(c.Query("metricCode")); code != "" {
		q = q.Where("kpi_evaluations.metric_code IN ?", []string{code, canonicalMetricCode(code)})
	}
	if period := strings.TrimSpace(c.Query("period")); period != "" {
		start, end, err := labeledPeriod(period)
		if err != nil {
			response.BadRequest(c, "考核周期无效")
			return
		}
		q = q.Where("period_start=? AND period_end=?", start, end)
	}
	if start := c.Query("periodStart"); start != "" {
		q = q.Where("period_start::text=?", start)
	}
	if end := c.Query("periodEnd"); end != "" {
		q = q.Where("period_end::text=?", end)
	}
	rows := []evaluation{}
	if !isEvidenceRoute || idParam != "" {
		if err := q.Select(fields).Order("period_start DESC,user_id,kpi_evaluations.metric_code").Scan(&rows).Error; err != nil {
			fail(c, err)
			return
		}
	}
	if isEvidenceRoute && len(rows) == 0 {
		rawCode := strings.TrimSpace(c.Query("metricCode"))
		if rawCode == "" {
			fail(c, gorm.ErrRecordNotFound)
			return
		}
		db := m.db(c)
		// 严禁借用查询参数绕过已存在评估记录的组织权限隔离。
		if idParam != "" && idParam != "live" {
			fail(c, gorm.ErrRecordNotFound)
			return
		}
		if idParam == "live" {
			var exists int64
			if err := db.Table("kpi_evaluations").Where("id=?", idParam).Count(&exists).Error; err != nil {
				fail(c, err)
				return
			}
			if exists > 0 {
				fail(c, gorm.ErrRecordNotFound)
				return
			}
		}
		uq := m.people(db, shared.CurrentUser(c))
		if uid := strings.TrimSpace(c.Query("userId")); uid != "" {
			uq = uq.Where("u.id=?", uid)
		} else if empName := strings.TrimSpace(c.Query("empName")); empName != "" {
			uq = uq.Where("u.name=?", empName)
		} else {
			uq = uq.Where("u.id=?", shared.CurrentUser(c).ID)
		}
		var matches []struct{ ID, Name string }
		if err := uq.Limit(2).Find(&matches).Error; err != nil {
			fail(c, err)
			return
		}
		if len(matches) != 1 {
			fail(c, gorm.ErrRecordNotFound)
			return
		}
		targetUser := matches[0]
		var definition metric
		if err := db.Table("kpi_metric_definitions").Where("code=?", canonicalMetricCode(rawCode)).Take(&definition).Error; err != nil {
			fail(c, err)
			return
		}
		if c.Query("periodStart") != "" || c.Query("periodEnd") != "" {
			start, err1 := time.Parse(time.DateOnly, c.Query("periodStart"))
			end, err2 := time.Parse(time.DateOnly, c.Query("periodEnd"))
			if err1 != nil || err2 != nil || start.After(end) {
				response.BadRequest(c, "考核周期无效")
				return
			}
		}
		start, end := resolveEvidencePeriod(c.Query("periodStart"), c.Query("periodEnd"), c.Query("period"))
		if c.Query("period") != "" && c.Query("periodStart") == "" && c.Query("periodEnd") == "" {
			start, end, _ = labeledPeriod(c.Query("period"))
		}
		evalID := idParam
		if evalID == "" {
			evalID = "live"
		}
		liveRow := evaluation{
			ID:          evalID,
			UserID:      targetUser.ID,
			UserName:    targetUser.Name,
			MetricCode:  canonicalMetricCode(rawCode),
			PeriodStart: start,
			PeriodEnd:   end,
			Weight:      100,
			Target:      100,
			Capped:      false,
		}
		if definition.DefaultTarget != nil {
			liveRow.Target = *definition.DefaultTarget
		}
		liveRow.Baseline = definition.DefaultBaseline
		liveRows := []evaluation{liveRow}
		if err := m.collect(db, liveRows, true); err != nil {
			fail(c, err)
			return
		}
		e := liveRows[0]
		response.OK(c, gin.H{
			"id":                    e.ID,
			"metricCode":            rawCode,
			"actualValue":           e.ActualValue,
			"score":                 e.Score,
			"evidenceRecords":       e.EvidenceRecords,
			"systemActualValue":     e.ActualValue,
			"systemEvidenceRecords": json.RawMessage("[]"),
		})
		return
	}
	if err := m.collect(m.db(c), rows, isEvidenceRoute); err != nil {
		fail(c, err)
		return
	}
	if isEvidenceRoute {
		e := rows[0]
		snap := e.Snapshot
		if snap == "" {
			snap = "[]"
		}
		response.OK(c, gin.H{"id": e.ID, "metricCode": e.MetricCode, "actualValue": e.ActualValue, "score": e.Score,
			"evidenceRecords": e.EvidenceRecords, "systemActualValue": e.SystemActualValue, "systemEvidenceRecords": json.RawMessage(snap)})
		return
	}
	response.OK(c, rows)
}

type calibration struct {
	EmpName     string   `json:"empName"`
	TemplateID  string   `json:"templateId"`
	Period      string   `json:"period"`
	AutoScore   float64  `json:"autoScore"`
	Score       *float64 `json:"calibrated_score"`
	ScoreCamel  *float64 `json:"calibratedScore"`
	Reason      string   `json:"calibration_reason"`
	ReasonCamel string   `json:"note"`
}

func (m module) calibrate(c *gin.Context) {
	var in calibration
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写校准说明和 0 至 150 分的校准分")
		return
	}
	score := in.Score
	if score == nil {
		score = in.ScoreCamel
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = strings.TrimSpace(in.ReasonCamel)
	}
	if score == nil || *score < 0 || *score > 150 || reason == "" {
		response.BadRequest(c, "请填写校准说明和 0 至 150 分的校准分")
		return
	}
	id := c.Param("id")
	u := shared.CurrentUser(c)
	changes := map[string]any{"calibrated_score": *score, "calibration_reason": reason}
	q := m.scopedEvaluations(c).Where("user_id<>?", u.ID)
	if !m.canViewMargin(c) {
		q = q.Where("metric_code<>?", "KPI_NET_MARGIN")
	}
	auditTarget := id
	// 前端历史派发记录使用本地 kd-/eval- 编号。仅用已校验的员工、模板、周期精确定位。
	if strings.HasPrefix(id, "kd-") || strings.HasPrefix(id, "eval-") {
		start, end, err := labeledPeriod(in.Period)
		if err != nil || in.EmpName == "" || in.TemplateID == "" {
			fail(c, errInvalid)
			return
		}
		ids, err := m.namedUsers(m.db(c), u, []string{in.EmpName})
		if err != nil {
			fail(c, err)
			return
		}
		q = q.Where("user_id=? AND template_id=? AND period_start=? AND period_end=?", ids[in.EmpName], in.TemplateID, start, end)
		auditTarget = strings.Join([]string{ids[in.EmpName], in.TemplateID, start, end}, "/")
	} else {
		q = q.Where("id=?", id)
	}
	res := q.Updates(changes)
	if res.Error != nil {
		fail(c, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	if m.deps.Audit != nil {
		m.deps.Audit.Record(c.Request.Context(), u, "kpi", "calibrate", auditTarget, changes, c.ClientIP())
	}
	response.OK(c, gin.H{"id": uuid.NewString(), "evaluationId": id, "empName": in.EmpName, "templateId": in.TemplateID, "period": in.Period, "autoScore": in.AutoScore, "calibratedScore": *score, "delta": roundOneDecimal(*score - in.AutoScore), "note": reason, "calibratorName": u.Name, "calibratedAt": time.Now(), "calibrated_score": *score, "calibration_reason": reason})
}
