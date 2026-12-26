package methodology

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/synergy"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var denied = errors.New("无权操作")

func reply(c *gin.Context, data any, err error) {
	var bad invalid
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.As(err, &bad):
		response.BadRequest(c, bad.Error())
	case errors.Is(err, denied):
		response.Forbidden(c, "无权操作")
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "未找到可访问的记录")
	default:
		_ = c.Error(err)
		response.ServerError(c, "操作失败，请稍后重试")
	}
}

func (s service) getConfig(c *gin.Context) {
	raw, err := readConfig(s.deps.DB.WithContext(c.Request.Context()))
	reply(c, raw, err)
}

func (s service) putConfig(c *gin.Context) {
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	if !s.deps.Perm.HasAction(ctx, u, "admin", "access") {
		reply(c, nil, denied)
		return
	}
	if s.deps.Audit == nil {
		response.ServerError(c, "审计服务不可用")
		return
	}
	var raw json.RawMessage
	var cfg Config
	if c.ShouldBindJSON(&raw) != nil || json.Unmarshal(raw, &cfg) != nil {
		response.BadRequest(c, "请检查方法论配置")
		return
	}
	if err := validateConfig(cfg); err != nil {
		reply(c, nil, err)
		return
	}
	var saved []byte
	var version int64
	err := s.deps.DB.WithContext(ctx).Raw(`UPDATE sys_sales_methodology_configs
 SET preset_key=?, config_json=?::jsonb-'version'-'updatedAt',version=version+1,updated_by=?,updated_at=clock_timestamp()
 WHERE id=1 RETURNING version,`+configView, presets[cfg.PresetID], string(raw), u.ID).Row().Scan(&version, &saved)
	if err == nil {
		s.deps.Audit.Record(ctx, u, "sales", "methodology.update", "1", map[string]any{"version": version, "preset": cfg.PresetID}, c.ClientIP())
	}
	reply(c, json.RawMessage(saved), err)
}

type projectAction func(*gin.Context, *gorm.DB, *shared.AuthUser, project) (any, error)

func (s service) withProject(fn projectAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		var out any
		u := shared.CurrentUser(c)
		err := s.deps.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
			p, err := s.lockProject(tx, u, c.Param("id"))
			if err != nil {
				return err
			}
			out, err = fn(c, tx, u, p)
			return err
		})
		reply(c, out, err)
	}
}

func (s service) checkpoint(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var in struct {
		StageCode, CheckpointKey, CheckpointID, Note string
		Checked, Passed                              *bool
		SelectedTags                                 []string
	}
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查勾选内容")
	}
	if in.CheckpointKey == "" {
		in.CheckpointKey = in.CheckpointID
	}
	if in.Checked == nil {
		in.Checked = in.Passed
	}
	if in.Checked == nil || in.CheckpointKey == "" {
		return nil, invalid("请选择检查点和勾选状态")
	}
	idx, err := activeIndex(p)
	if err != nil {
		return nil, err
	}
	cfg, err := currentConfig(tx)
	if err != nil {
		return nil, err
	}
	stage := cfg.Stages[idx]
	if in.StageCode != "" && in.StageCode != stage.Code && in.StageCode != p.Stage {
		return nil, invalid("请刷新当前阶段")
	}
	valid := false
	for _, cp := range stage.Checkpoints {
		if cp.ID == in.CheckpointKey {
			valid = true
			break
		}
	}
	if in.CheckpointKey == reviewKey(idx) && p.IsIronTriangle && s.deps.Features.IsEnabled(c.Request.Context(), "sales.ironTriangle") {
		if !u.IsAdmin && !s.deps.Perm.HasAction(c.Request.Context(), u, "sales", "reviewIronTriangle") {
			return nil, denied
		}
		valid = true
	}
	if !valid {
		return nil, invalid("请选择当前阶段的检查点")
	}
	if in.SelectedTags == nil {
		in.SelectedTags = []string{}
	}
	tags, err := json.Marshal(in.SelectedTags)
	if err != nil {
		return nil, err
	}
	var at time.Time
	err = tx.Raw(`INSERT INTO sal_project_checkpoints(project_id,stage_code,checkpoint_key,checked,checked_by,note,selected_tags)
 VALUES(?,?,?,?,?,?,?::jsonb) ON CONFLICT(project_id,stage_code,checkpoint_key) DO UPDATE SET
 checked=excluded.checked,checked_by=excluded.checked_by,checked_at=clock_timestamp(),note=excluded.note,selected_tags=excluded.selected_tags
 RETURNING checked_at`, p.ID, stage.Code, in.CheckpointKey, *in.Checked, u.ID, in.Note, string(tags)).Row().Scan(&at)
	return gin.H{"projectId": p.ID, "stageCode": stage.Code, "checkpointId": in.CheckpointKey, "checked": *in.Checked, "passed": *in.Checked, "note": in.Note, "selectedTags": in.SelectedTags, "updatedAt": at}, err
}

func (s service) advanceStage(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var in struct{ CurrentStage, TargetStage string }
	if c.Request.ContentLength != 0 && c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查目标阶段")
	}
	next, err := s.advance(c.Request.Context(), tx, u, p, in.CurrentStage, in.TargetStage)
	return gin.H{"ok": true, "projectId": p.ID, "stage": next, "updatedAt": time.Now()}, err
}

func (s service) analysis(c *gin.Context, tx *gorm.DB, _ *shared.AuthUser, p project) (any, error) {
	var a Analysis
	if c.Request.Method == http.MethodPut {
		if c.ShouldBindJSON(&a) != nil || a.Entries == nil && a.Elements == nil && a.Trend == nil && a.Strategy == nil {
			return nil, invalid("请填写项目分析")
		}

	} else {
		if err := tx.Table("sal_project_analyses").Where("project_id=?", p.ID).Limit(1).Find(&a).Error; err != nil {
			return nil, err
		}
	}
	a.ProjectID = p.ID
	cfg, err := currentConfig(tx)
	if err != nil {
		return nil, err
	}
	if err = scoreAnalysis(cfg, &a); err != nil {
		return nil, err
	}
	if c.Request.Method == http.MethodPut {
		// 更换预设后旧分析仍可查看，保存时只接受当前配置中的维度。
		if len(a.Entries) != len(a.Elements)+len(a.Trend)+len(a.Strategy) {
			return nil, invalid("分析项已变化，请刷新后再试")
		}
		a.UpdatedAt = time.Now()
		err = tx.Table("sal_project_analyses").Clauses(clause.OnConflict{UpdateAll: true}).Create(&a).Error
	}
	return a, err
}

func (s service) stageSwitch(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var in struct {
		Active, StageActive *bool
		Remark              string
	}
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查阶段开关")
	}
	if in.Active == nil {
		in.Active = in.StageActive
	}
	if in.Active == nil || p.Stage == "4-1" || p.Stage == "lost" {
		return nil, invalid("当前项目不能切换状态")
	}
	if err := tx.Table("sal_projects").Where("id=?", p.ID).Updates(map[string]any{"stage_active": *in.Active, "updated_at": time.Now()}).Error; err != nil {
		return nil, err
	}
	action := "pause"
	if *in.Active {
		action = "resume"
	}
	return gin.H{"projectId": p.ID, "active": *in.Active, "stageSwitchOpen": *in.Active, "updatedAt": time.Now()}, logChange(tx, p.ID, u.ID, action, in.Remark)
}

func (s service) syncReport(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var in struct{ Date, PlanText, Plan string }
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请填写下一步计划")
	}
	if in.PlanText == "" {
		in.PlanText = in.Plan
		if in.PlanText == "" {
			in.PlanText = p.NextPlan
		}
	}
	if in.Date == "" {
		in.Date = time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)
	}
	if _, err := time.Parse(time.DateOnly, in.Date); err != nil || strings.TrimSpace(in.PlanText) == "" {
		return nil, invalid("请检查日期和下一步计划")
	}
	deps := *s.deps
	deps.DB = tx
	id, err := synergy.NewModule(&deps).UpsertFromProjectPlan(c.Request.Context(), u, p.ID, synergy.ReportInput{Date: in.Date, Plan: in.PlanText, CustomerShort: p.CustomerName})
	if err != nil {
		return nil, err
	}
	return gin.H{"projectId": p.ID, "reportCode": id, "date": in.Date, "planText": in.PlanText, "syncedAt": time.Now()}, nil
}

func (s service) closeProject(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var in struct{ ResultType, ReasonCode, SummaryText, Result, LossReason, Remark string }
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查复盘内容")
	}
	if in.ResultType == "" {
		in.ResultType = map[string]string{"win": "won", "loss": "lost"}[in.Result]
	}
	if in.SummaryText == "" {
		in.SummaryText = in.Remark
	}
	if in.ReasonCode == "" {
		in.ReasonCode = in.LossReason
	}
	if utf8.RuneCountInString(in.SummaryText) > 1000 {
		return nil, invalid("复盘总结不能超过 1000 字")
	}
	switch in.ResultType {
	case "won":
		if p.Stage != "4-1" {
			return nil, invalid("请先完成合同签约")
		}
	case "lost", "cancelled":
		if p.Stage == "4-1" {
			return nil, invalid("已签约项目不能转为丢单或取消")
		}
		if err := tx.Table("sal_projects").Where("id=?", p.ID).Updates(map[string]any{"stage": "lost", "win_rate": 0, "stage_active": false, "stage_entered_at": time.Now(), "updated_at": time.Now()}).Error; err != nil {
			return nil, err
		}
	default:
		return nil, invalid("请选择结项结果")
	}
	res := tx.Exec(`INSERT INTO sal_project_closing_summaries(project_id,result_type,reason_code,summary_text,created_by)
 VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING`, p.ID, in.ResultType, in.ReasonCode, in.SummaryText, u.ID)
	if res.Error != nil {
		return nil, res.Error
	}
	if res.RowsAffected == 0 {
		return nil, invalid("项目已提交复盘")
	}
	return gin.H{"ok": true, "projectId": p.ID, "resultType": in.ResultType}, nil
}

func (s service) postApproval(c *gin.Context) {
	var in struct {
		ProjectID, LinkedProjectID              string
		ExpenseEstimate, EstimatedExpenseAmount json.Number
		Items                                   []struct {
			PriceItem
			Brand, Model         string
			Qty                  int
			UnitPrice, CostPrice json.Number
		}
		Payments, PurchaseLines []Payment
	}
	if c.ShouldBindJSON(&in) != nil || len(in.Items) == 0 {
		response.BadRequest(c, "请检查报价明细")
		return
	}
	if in.ProjectID == "" {
		in.ProjectID = in.LinkedProjectID
	}
	if in.ExpenseEstimate == "" {
		in.ExpenseEstimate = in.EstimatedExpenseAmount
	}
	if in.Payments == nil {
		in.Payments = in.PurchaseLines
		for i := range in.Payments {
			in.Payments[i].PurchaseDiscountRate = percentToRate(in.Payments[i].PurchaseDiscountRate)
		}
	}
	items := make([]PriceItem, len(in.Items))
	for i, row := range in.Items {
		item := row.PriceItem
		if row.Qty != 0 && item.Quantity == 0 {
			item.Quantity, item.VendorBrand, item.ProductModel = row.Qty, row.Brand, row.Model
			item.SalesUnitPrice, item.PurchaseUnitPrice = row.UnitPrice, row.CostPrice
			item.TaxRate = percentToRate(item.TaxRate)
		}
		items[i] = item
	}
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	var a *Approval
	err := s.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, err := s.lockProject(tx, u, in.ProjectID)
		if err != nil {
			return err
		}
		a, err = createApproval(tx, u, p, items, in.Payments, in.ExpenseEstimate)
		return err
	})
	if err == nil && !s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount") {
		a.mask()
	}
	reply(c, a, err)
}

func (s service) listApprovals(c *gin.Context) {
	page, _ := strconv.Atoi(c.Query("page"))
	size, _ := strconv.Atoi(c.Query("pageSize"))
	if page < 1 {
		page = 1
	}
	if size < 1 || size > 100 {
		size = 20
	}
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	q := s.visibleApprovals(s.deps.DB.WithContext(ctx), u)
	if id := c.DefaultQuery("projectId", c.Query("linkedProjectId")); id != "" {
		q = q.Where("a.project_id=?", id)
	}
	var total int64
	if err := q.Session(&gorm.Session{}).Select("a.id").Count(&total).Error; err != nil {
		reply(c, nil, err)
		return
	}
	var rows []Approval
	if err := q.Limit(size).Offset((page - 1) * size).Find(&rows).Error; err != nil {
		reply(c, nil, err)
		return
	}
	if !s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount") {
		for i := range rows {
			rows[i].mask()
		}
	}
	response.OKPage(c, rows, page, size, total)
}

func (s service) latestApproval(c *gin.Context) {
	a, err := s.latest(s.deps.DB.WithContext(c.Request.Context()), shared.CurrentUser(c), c.Param("projectId"))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.OK(c, nil)
		return
	}
	reply(c, a, err)
}
