package analytics

import (
	"encoding/json"
	"errors"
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
	if c.ShouldBindJSON(&t) != nil || t.OwnerID == "" || t.ProductTargetWan < 0 || t.RenewTargetWan < 0 || t.StrategicTargetWan < 0 {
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
		var owner struct{ Name, DeptName string }
		if err := m.people(tx, shared.CurrentUser(c)).Where("u.id=?", t.OwnerID).Take(&owner).Error; err != nil {
			return err
		}
		t.Owner, t.Dept = owner.Name, owner.DeptName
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
 clients AS (SELECT c.id customer_id,c.name customer_name,c.owner_id,yr AS year,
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
		CustomerID   string   `json:"customerId"`
		Year         int      `json:"year"`
		AnnualTarget *float64 `json:"annualTarget"`
	}
	if c.ShouldBindJSON(&in) != nil || in.CustomerID == "" || in.AnnualTarget == nil || *in.AnnualTarget < 0 {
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
	if c.ShouldBindJSON(&t) != nil || strings.TrimSpace(t.Name) == "" || !validItems(t.Items) {
		response.BadRequest(c, "请检查模板名称、目标值和指标，权重合计须为 100%")
		return
	}
	t.ID, t.CreatedBy = uuid.NewString(), shared.CurrentUser(c).ID
	for i := range t.Items {
		t.Items[i].TemplateID = t.ID
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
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
	drill := c.Param("id") != ""
	fields := `kpi_evaluations.id,user_id,kpi_evaluations.template_id,kpi_evaluations.metric_code,
 period_start::text period_start,period_end::text period_end,system_actual_value,
 calibrated_score,calibration_reason,i.target,i.weight,i.capped`
	q := m.scopedEvaluations(c).Joins("JOIN kpi_template_items i USING(template_id,metric_code)")
	if drill {
		q = q.Where("kpi_evaluations.id=?", c.Param("id"))
		fields += ",evidence_records::text evidence_records"
	}
	if id := c.Query("userId"); id != "" {
		q = q.Where("user_id=?", id)
	}
	if id := c.Query("templateId"); id != "" {
		q = q.Where("kpi_evaluations.template_id=?", id)
	}
	if start := c.Query("periodStart"); start != "" {
		q = q.Where("period_start::text=?", start)
	}
	if end := c.Query("periodEnd"); end != "" {
		q = q.Where("period_end::text=?", end)
	}
	rows := []evaluation{}
	if err := q.Select(fields).Order("period_start DESC,user_id,kpi_evaluations.metric_code").Scan(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	if drill && len(rows) == 0 {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	if err := m.collect(m.db(c), rows, drill); err != nil {
		fail(c, err)
		return
	}
	if drill {
		e := rows[0]
		response.OK(c, gin.H{"id": e.ID, "metricCode": e.MetricCode, "actualValue": e.ActualValue, "score": e.Score,
			"evidenceRecords": e.EvidenceRecords, "systemActualValue": e.SystemActualValue, "systemEvidenceRecords": json.RawMessage(e.Snapshot)})
		return
	}
	response.OK(c, rows)
}

type calibration struct {
	Score  *float64 `json:"calibrated_score"`
	Reason string   `json:"calibration_reason"`
}

func (m module) calibrate(c *gin.Context) {
	var in calibration
	if c.ShouldBindJSON(&in) != nil || in.Score == nil || *in.Score < 0 || *in.Score > 150 || strings.TrimSpace(in.Reason) == "" {
		response.BadRequest(c, "请填写校准说明和 0 至 150 分的校准分")
		return
	}
	id := c.Param("id")
	u := shared.CurrentUser(c)
	changes := map[string]any{"calibrated_score": *in.Score, "calibration_reason": strings.TrimSpace(in.Reason)}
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
