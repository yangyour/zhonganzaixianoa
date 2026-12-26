package analytics

import (
	"encoding/json"
	"errors"
	"fmt"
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
	case errors.Is(err, errInvalid):
		response.BadRequest(c, "请检查指标、权重和考核人员")
	case errors.As(err, &pg) && pg.Code == "23505":
		response.BadRequest(c, "记录已存在")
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
	response.OK(c, r)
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
		var owner struct{ ID, Name, DeptName string }
		q := m.people(tx, shared.CurrentUser(c))
		if t.OwnerID != "" {
			q = q.Where("u.id=?", t.OwnerID)
		} else {
			q = q.Where("u.name=?", strings.TrimSpace(t.Owner))
		}
		if err := q.Take(&owner).Error; err != nil {
			return err
		}
		t.OwnerID, t.Owner, t.Dept = owner.ID, owner.Name, owner.DeptName
		if err := tx.Raw(`INSERT INTO tgt_sales_targets(id,year,owner_id,product_target_wan,renew_target_wan,strategic_target_wan)
   VALUES(?,?,?,?,?,?) ON CONFLICT(year,owner_id) DO UPDATE SET product_target_wan=excluded.product_target_wan,
   renew_target_wan=excluded.renew_target_wan,strategic_target_wan=excluded.strategic_target_wan RETURNING id`,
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
	if m.deps.Redis != nil && m.deps.Cfg != nil {
		m.deps.Redis.Incr(c.Request.Context(), m.deps.RedisKey("bi_cache:revision"))
	}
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
	sql := `WITH cfg AS (SELECT ?::int yr,?::int current_year),o AS (` + output + `),
 clients AS (SELECT c.id customer_id,c.name customer_name,c.owner_id,
 coalesce(nullif(c.owner_name,''),u.name) owner_name,coalesce(c.industry,'') industry,
 coalesce(c.tier,'') tier,coalesce(c.is_iron_triangle,false) is_iron_triangle,yr AS year,
 CASE WHEN yr=current_year THEN c.annual_target ELSE t.annual_target END annual_target,
 coalesce(o.output_amount,0) output_amount
 FROM cfg CROSS JOIN crm_customers c JOIN (?) u ON u.id=c.owner_id
 LEFT JOIN tgt_ka_client_targets t ON t.customer_id=c.id AND t.year=yr
 LEFT JOIN o ON o.customer_id=c.id WHERE t.customer_id IS NOT NULL OR (yr=current_year AND c.annual_target>0))
 SELECT *,coalesce(round(100*output_amount/nullif(annual_target,0),2),0) achieve_pct FROM clients ORDER BY customer_id`
	rows := []kaClient{}
	if err := db.Raw(sql, p.Year, defaultYear(0), m.people(db, shared.CurrentUser(c))).Scan(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

func (m module) putKA(c *gin.Context) {
	var in struct {
		CustomerID      string   `json:"customerId"`
		Year            int      `json:"year"`
		AnnualTarget    *float64 `json:"annualTarget"`
		AnnualTargetWan *float64 `json:"annualTargetWan"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写客户和年度目标")
		return
	}
	if strings.TrimSpace(in.CustomerID) == "" {
		in.CustomerID = strings.TrimSpace(c.Param("id"))
	}
	if in.AnnualTarget == nil && in.AnnualTargetWan != nil {
		v := roundWan(*in.AnnualTargetWan * 10000)
		in.AnnualTarget = &v
	}
	if in.CustomerID == "" || in.AnnualTarget == nil || *in.AnnualTarget < 0 {
		response.BadRequest(c, "请填写客户和年度目标")
		return
	}
	in.Year = defaultYear(in.Year)
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var id string
		if err := tx.Table("crm_customers").Select("id").Where("id=? AND owner_id IN (?)", in.CustomerID, m.people(tx, shared.CurrentUser(c)).Select("u.id")).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&id).Error; err != nil {
			return err
		}
		sql := "INSERT INTO tgt_ka_client_targets(year,customer_id,annual_target) VALUES(?,?,?)"
		if c.Request.Method == "PUT" {
			sql += " ON CONFLICT(year,customer_id) DO UPDATE SET annual_target=excluded.annual_target"
		}
		if err := tx.Exec(sql, in.Year, id, *in.AnnualTarget).Error; err != nil {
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
	response.OK(c, in)
}

func (m module) metrics(c *gin.Context) {
	q := m.db(c).Table("kpi_metric_definitions")
	if c.Request.Method == "GET" {
		list := []metric{}
		if err := q.Order("code").Find(&list).Error; err != nil {
			fail(c, err)
			return
		}
		response.OK(c, list)
		return
	}
	var def metric
	if c.ShouldBindJSON(&def) != nil || strings.TrimSpace(def.Name) == "" || strings.TrimSpace(def.Code) == "" {
		response.BadRequest(c, "请填写指标编码和名称")
		return
	}
	def.Builtin = false
	if err := q.Create(&def).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, def)
}

func (m module) templates(c *gin.Context) {
	if c.Request.Method == "GET" {
		list := []template{}
		var items []item
		if err := m.db(c).Table("kpi_templates").Order("created_at,id").Find(&list).Error; err != nil {
			fail(c, err)
			return
		}
		if err := m.db(c).Table("kpi_template_items").Order("metric_code").Find(&items).Error; err != nil {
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
			var existing int64
			if err := tx.Table("kpi_templates").Where("id=?", t.ID).Count(&existing).Error; err != nil {
				return err
			}
			if existing > 0 {
				if err := tx.Table("kpi_templates").Where("id=?", t.ID).Updates(map[string]any{
					"name":        t.Name,
					"target_role": t.TargetRole,
					"cycle":       t.Cycle,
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

var errInvalid = errors.New("invalid assignment")

func (m module) dispatch(c *gin.Context) {
	var in struct {
		UserIDs []string `json:"userIds"`
		Start   string   `json:"periodStart"`
		End     string   `json:"periodEnd"`
	}
	if c.ShouldBindJSON(&in) != nil || len(in.UserIDs) == 0 {
		response.BadRequest(c, "请选择考核人员")
		return
	}
	start, e1 := time.Parse(time.DateOnly, in.Start)
	end, e2 := time.Parse(time.DateOnly, in.End)
	if e1 != nil || e2 != nil || end.Before(start) {
		response.BadRequest(c, "考核周期无效")
		return
	}
	var rows []evaluation
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var items []item
		if err := tx.Table("kpi_template_items").Where("template_id=?", c.Param("id")).Find(&items).Error; err != nil {
			return err
		}
		if !validItems(items) {
			return errInvalid
		}
		var users []string
		if err := m.people(tx, shared.CurrentUser(c)).Where("u.id IN ?", in.UserIDs).Select("u.id").Pluck("u.id", &users).Error; err != nil {
			return err
		}
		if len(users) != len(in.UserIDs) {
			return errInvalid
		}
		for _, user := range users {
			for _, it := range items {
				rows = append(rows, evaluation{ID: uuid.NewString(), UserID: user, TemplateID: it.TemplateID, MetricCode: it.MetricCode,
					PeriodStart: in.Start, PeriodEnd: in.End, Weight: it.Weight, Target: it.Target, Capped: it.Capped})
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
	response.OK(c, rows)
}

func (m module) scopedEvaluations(c *gin.Context) *gorm.DB {
	db := m.db(c)
	return db.Table("kpi_evaluations").Where("user_id IN (?)", m.people(db, shared.CurrentUser(c)).Select("u.id"))
}

func (m module) evaluations(c *gin.Context) {
	idParam := strings.TrimSpace(c.Param("id"))
	isEvidenceRoute := idParam != "" || strings.HasSuffix(c.FullPath(), "/evaluations/evidence")
	fields := `kpi_evaluations.id,user_id,u.name user_name,kpi_evaluations.template_id,kpi_evaluations.metric_code,
 period_start::text period_start,period_end::text period_end,system_actual_value,
 calibrated_score,calibration_reason,i.target,i.weight,i.capped`
	q := m.scopedEvaluations(c).
		Joins("JOIN sys_users u ON u.id=kpi_evaluations.user_id").
		Joins("JOIN kpi_template_items i USING(template_id,metric_code)")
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
	if code := strings.TrimSpace(c.Query("metricCode")); code != "" && !isEvidenceRoute {
		q = q.Where("kpi_evaluations.metric_code IN ?", []string{code, canonicalMetricCode(code)})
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
		if idParam != "" {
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
		var targetUser struct{ ID, Name string }
		uq := m.people(db, shared.CurrentUser(c))
		if uid := strings.TrimSpace(c.Query("userId")); uid != "" {
			uq = uq.Where("u.id=?", uid)
		} else if empName := strings.TrimSpace(c.Query("empName")); empName != "" {
			uq = uq.Where("u.name=?", empName)
		} else {
			uq = uq.Where("u.id=?", shared.CurrentUser(c).ID)
		}
		if err := uq.Take(&targetUser).Error; err != nil {
			fail(c, err)
			return
		}
		start, end := resolveEvidencePeriod(c.Query("periodStart"), c.Query("periodEnd"), c.Query("period"))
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
	res := m.scopedEvaluations(c).Where("id=? AND user_id<>?", id, u.ID).Updates(changes)
	if res.Error != nil {
		fail(c, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	if m.deps.Audit != nil {
		m.deps.Audit.Record(c.Request.Context(), u, "kpi", "calibrate", id, changes, c.ClientIP())
	}
	response.OK(c, changes)
}
