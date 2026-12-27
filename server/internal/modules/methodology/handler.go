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
	case errors.Is(err, errVoucherStorage):
		response.ServerError(c, errVoucherStorage.Error())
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
	var in struct{ CurrentStage, TargetStage, ContractID string }
	if c.Request.ContentLength != 0 && c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查目标阶段")
	}
	next, err := s.advance(c.Request.Context(), tx, u, &p, in.CurrentStage, in.TargetStage, strings.TrimSpace(in.ContractID))
	out := gin.H{"ok": true, "projectId": p.ID, "stage": next, "updatedAt": time.Now()}
	if p.ContractID != "" {
		out["contractId"] = p.ContractID
	}
	return out, err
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
		// 仅更新这次修改的分析内容，避免其他行的勾选覆盖从看板单独修改的策略。
		var prior Analysis
		if err := tx.Table("sal_project_analyses").Where("project_id=?", p.ID).Limit(1).Find(&prior).Error; err != nil {
			return nil, err
		}
		changes := map[string]any{}
		for id, column := range map[string]string{"an-s-risk": "risk_detail", "an-s-strategy": "strategy_plan", "an-s-plan": "next_plan"} {
			if entry, ok := a.Strategy[id]; ok && entry.Content != prior.Strategy[id].Content {
				changes[column] = entry.Content
			}
		}
		if len(changes) > 0 {
			changes["updated_at"] = time.Now()
			if err := tx.Table("sal_projects").Where("id=?", p.ID).Updates(changes).Error; err != nil {
				return nil, err
			}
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
	var in struct {
		ResultType, ReasonCode, SummaryText, Result, LossReason, Remark, StatusDesc string
		ActualSignAmountWan                                                         json.Number
		ActualSignDate                                                              string
	}
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查复盘内容")
	}
	if in.Result != "" && in.ResultType != "" {
		return nil, invalid("请只提交一种结项结果")
	}
	if in.ResultType == "" {
		in.ResultType = map[string]string{"win": "won", "loss": "lost"}[in.Result]
	}
	if in.ResultType == "won" {
		if _, err := time.Parse(time.DateOnly, in.ActualSignDate); err != nil || !amountPattern.MatchString(in.ActualSignAmountWan.String()) || decimal(in.ActualSignAmountWan).Sign() <= 0 {
			return nil, invalid("请填写实际签约金额和日期")
		}
		in.ReasonCode, in.LossReason = "", ""
	} else {
		in.ActualSignAmountWan, in.ActualSignDate = "", ""
		if strings.TrimSpace(in.ReasonCode) == "" && strings.TrimSpace(in.LossReason) == "" {
			return nil, invalid("请选择丢单原因")
		}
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
	default:
		return nil, invalid("请选择结项结果")
	}
	res := tx.Exec(`INSERT INTO sal_project_closing_summaries(project_id,result_type,reason_code,summary_text,created_by,status_desc,actual_sign_amount_wan,actual_sign_date)
 VALUES(?,?,?,?,?,?,NULLIF(?,'')::numeric,NULLIF(?,'')::date) ON CONFLICT DO NOTHING`, p.ID, in.ResultType, in.ReasonCode, in.SummaryText, u.ID, in.StatusDesc, in.ActualSignAmountWan.String(), in.ActualSignDate)
	if res.Error != nil {
		return nil, res.Error
	}
	if res.RowsAffected == 0 {
		// 响应丢失后允许同一提交人重试相同内容，不改变最初结项日期。
		var count int64
		err := tx.Table("sal_project_closing_summaries").Where(`project_id=? AND result_type=? AND created_by=? AND reason_code=? AND summary_text=? AND status_desc=?
   AND actual_sign_amount_wan IS NOT DISTINCT FROM NULLIF(?,'')::numeric AND actual_sign_date IS NOT DISTINCT FROM NULLIF(?,'')::date`,
			p.ID, in.ResultType, u.ID, in.ReasonCode, in.SummaryText, in.StatusDesc, in.ActualSignAmountWan.String(), in.ActualSignDate).Count(&count).Error
		if err != nil {
			return nil, err
		}
		if count != 1 {
			return nil, invalid("项目已提交复盘")
		}
	} else if in.ResultType != "won" {
		if err := tx.Table("sal_projects").Where("id=?", p.ID).Updates(map[string]any{"stage": "lost", "win_rate": 0, "stage_active": false, "stage_entered_at": time.Now(), "updated_at": time.Now()}).Error; err != nil {
			return nil, err
		}

	}
	return gin.H{"ok": true, "projectId": p.ID, "resultType": in.ResultType}, nil
}

func (s service) postApproval(c *gin.Context) {
	var in struct {
		QuoteFields
		ProjectID, LinkedProjectID              string
		ExpenseEstimate, EstimatedExpenseAmount json.Number
		Items                                   []struct {
			PriceItem
			Brand, Model, ProductName string
			Qty                       int
			UnitPrice, CostPrice      json.Number
		}
		Payments, PurchaseLines []Payment
	}
	files, bindErr := bindPriceQuote(c, &in)
	if bindErr != nil || len(in.Items) == 0 {
		response.BadRequest(c, "请检查报价明细")
		return
	}
	if in.ProjectID != "" && in.LinkedProjectID != "" && in.ProjectID != in.LinkedProjectID {
		response.BadRequest(c, "关联项目不一致")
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
		if item.ProductLine == "" {
			item.ProductLine = row.ProductName
		}
		if item.VendorBrand == "" {
			item.VendorBrand = row.Brand
		}
		if item.ProductModel == "" {
			item.ProductModel = row.Model
		}
		if item.SalesUnitPrice == "" {
			item.SalesUnitPrice = row.UnitPrice
		}
		if item.PurchaseUnitPrice == "" {
			item.PurchaseUnitPrice = row.CostPrice
		}
		if row.Qty != 0 && item.Quantity == 0 {
			item.Quantity = row.Qty
			item.TaxRate = percentToRate(item.TaxRate)

		}
		items[i] = item
	}
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	var a *Approval
	db := s.deps.DB.WithContext(ctx)
	// 付款行编号、存储路径和附件信息只能由服务端生成。
	for i := range in.Payments {
		in.Payments[i].ID = 0
		in.Payments[i].Voucher = nil
		in.Payments[i].CanUploadVoucher = false
	}
	if len(files) > 0 {
		if err := s.uploadQuoteFiles(c, db, u, in.ProjectID, in.Payments, files); err != nil {
			s.removePriceUploads(c, in.Payments)
			reply(c, nil, err)
			return
		}
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		p, err := s.lockProject(tx, u, in.ProjectID)
		if err != nil {
			return err
		}
		if len(files) > 0 && !s.mayAttach(tx, u, p.OwnerID) {
			return denied
		}
		a, err = createApproval(tx, u, p, in.QuoteFields, items, in.Payments, in.ExpenseEstimate)
		return err
	})
	if err != nil {
		s.removePriceUploads(c, in.Payments)
		reply(c, nil, err)
		return
	}
	if !s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount") || (!u.IsAdmin && !sameUserAlias(u, a.OwnerID)) {
		a.mask()
	} else {
		s.showVouchers(db, u, a, a.OwnerID)
	}
	row := gin.H{"id": a.ID, "code": a.ApprovalNo, "title": a.Title, "customer": a.CustomerName, "owner": u.Name,
		"status": "审批中", "date": a.CreatedAt.Format(time.DateOnly), "linkedProjectId": a.ProjectID, "brand": a.Items[0].VendorBrand,
		"amount": a.SalesTotal, "businessType": a.BusinessType, "serviceType": a.ServiceType}
	if a.PurchaseCost != "" {
		row["purchaseAmount"] = a.PurchaseCost
	}
	response.OK(c, struct {
		*Approval
		Row gin.H `json:"row"`
	}{a, row})
}

func mapPriceStatusFilter(raw string) string {
	switch strings.TrimSpace(raw) {
	case "", "全部", "all":
		return ""
	case "draft", "审批草稿":
		return "draft"
	case "pending", "审批中":
		return "pending"
	case "approved", "审批完成", "已通过":
		return "approved"
	case "rejected", "已驳回":
		return "rejected"
	case "cancelled", "已作废":
		return "cancelled"
	default:
		return strings.TrimSpace(raw)
	}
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
	db := s.deps.DB.WithContext(ctx)
	q := s.visibleApprovals(db, u)
	if id := c.DefaultQuery("projectId", c.Query("linkedProjectId")); id != "" {
		q = q.Where("a.project_id=?", id)
	}
	if status := mapPriceStatusFilter(c.Query("status")); status != "" {
		q = q.Where("("+effectiveStatus+")=?", status)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("(a.title ILIKE ? OR a.approval_no ILIKE ? OR a.project_name ILIKE ? OR a.customer_name ILIKE ? OR COALESCE(sp.owner_name, a.owner_id) ILIKE ?)", like, like, like, like, like)
	}
	for key, col := range map[string]string{"businessType": "a.business_type", "serviceType": "a.service_type", "customer": "a.customer_name"} {
		if v := strings.TrimSpace(c.Query(key)); v != "" && v != "全部" {
			q = q.Where(col+"=?", v)
		}
	}
	if brand := strings.TrimSpace(c.Query("brand")); brand != "" && brand != "全部" {
		q = q.Where("EXISTS (SELECT 1 FROM sal_price_approval_items i WHERE i.approval_id=a.id AND i.vendor_brand=?)", brand)
	}
	if c.Query("belowRedlineOnly") == "true" {
		q = q.Where("a.below_redline = true")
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
	unmask := s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount")
	if err := s.hydrateApprovals(db, u, rows, unmask, false); err != nil {
		reply(c, nil, err)
		return
	}
	if !unmask {
		for i := range rows {
			rows[i].mask()
		}
	}
	response.OKPage(c, rows, page, size, total)
}

func (s service) getApproval(c *gin.Context) {
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	unmask := s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount")
	a, err := s.getByID(s.deps.DB.WithContext(ctx), u, c.Param("id"), unmask)
	reply(c, a, err)
}

func (s service) calculatePreview(c *gin.Context) {
	var in struct {
		TaxMode                                 string
		ExpenseEstimate, EstimatedExpenseAmount json.Number

		Items []struct {
			PriceItem
			Brand, Model, ProductName string
			Qty                       int
			UnitPrice, CostPrice      json.Number
		}
		Payments, PurchaseLines []Payment
	}
	if c.ShouldBindJSON(&in) != nil || len(in.Items) == 0 {
		response.BadRequest(c, "请检查报价明细")
		return
	}
	expense := in.ExpenseEstimate
	if expense == "" {
		expense = in.EstimatedExpenseAmount
	}
	if expense == "" {
		expense = "0"
	}
	items := make([]PriceItem, len(in.Items))
	for i, row := range in.Items {
		item := row.PriceItem
		if item.ProductLine == "" {
			item.ProductLine = row.ProductName
		}
		if row.Qty != 0 && item.Quantity == 0 {
			item.Quantity = row.Qty
			item.TaxRate = percentToRate(item.TaxRate)
		}
		if item.VendorBrand == "" {
			item.VendorBrand = row.Brand
		}
		if item.ProductModel == "" {
			item.ProductModel = row.Model
		}
		if item.SalesUnitPrice == "" && row.UnitPrice != "" {
			item.SalesUnitPrice = row.UnitPrice
		}
		if item.PurchaseUnitPrice == "" && row.CostPrice != "" {
			item.PurchaseUnitPrice = row.CostPrice
		}
		if item.TaxRate != "" {
			item.TaxRate = normalizeRate(item.TaxRate, "0.1300")
		}
		items[i] = item
	}
	var db *gorm.DB
	if s.deps.DB != nil {
		db = s.deps.DB.WithContext(c.Request.Context())
	}
	pricing, redline, err := quoteRules(db, items)
	if err != nil {
		reply(c, nil, err)
		return
	}
	incl, err := CalculatePriceFinancials(items, expense, redline, pricing.SpecialDiscountThresholdPct)
	if err != nil {
		reply(c, nil, err)
		return
	}
	excl, err := CalculateTaxExcludedFinancials(items, expense, redline, pricing.SpecialDiscountThresholdPct)
	if err != nil {
		reply(c, nil, err)
		return
	}
	payments := in.Payments
	if len(payments) == 0 && len(in.PurchaseLines) > 0 {
		payments = in.PurchaseLines
		for i := range payments {
			payments[i].PurchaseDiscountRate = normalizeRate(payments[i].PurchaseDiscountRate, "0")
		}
	}
	for _, p := range payments {
		if p.IsSpecialPurchase || strings.TrimSpace(p.VendorApprovalNo) != "" {
			incl.IsSpecial = true
			excl.IsSpecial = true
		}
	}
	salesDisc, purchaseDisc := computeAggregateDiscounts(items, payments)
	taxMode := "incl"
	if in.TaxMode == "excl" {
		taxMode = "excl"
	}
	response.OK(c, gin.H{
		"taxMode":              taxMode,
		"incl":                 incl,
		"excl":                 excl,
		"salesDiscountRate":    salesDisc,
		"purchaseDiscountRate": purchaseDisc,
	})
}

func (s service) actApproval(c *gin.Context) {
	var in struct {
		Action  string `json:"action"`
		Comment string `json:"comment"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查审批操作参数")
		return
	}
	nextStatus := ""
	switch strings.TrimSpace(in.Action) {
	case "approve":
		nextStatus = "approved"
	case "reject":
		nextStatus = "rejected"
	case "cancel":
		nextStatus = "cancelled"
	default:
		response.BadRequest(c, "不支持的操作类型")
		return
	}
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	id := c.Param("id")
	var out Approval
	err := s.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := s.visibleApprovals(tx, u).Where("a.id=?", id).Take(&out).Error; err != nil {
			return err
		}
		if out.Status != "pending" && out.Status != "draft" {
			return invalid("审批已结束")
		}
		if out.WorkflowID != "" {
			return invalid("请通过审批流程待办处理该价格单")
		}
		if !u.IsAdmin && (nextStatus != "cancelled" || !sameUserAlias(u, out.OwnerID)) {
			return denied
		}
		if _, err := s.lockProject(tx, u, out.ProjectID); err != nil {
			return err
		}
		result := tx.Table("sal_price_approvals").Where("id=? AND workflow_id IS NULL AND status=?", out.ID, out.Status).Update("status", nextStatus)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return invalid("审批状态已变化")
		}
		if nextStatus == "approved" {
			if err := tx.Table("sal_projects").Where("id=? AND ?=(SELECT id FROM sal_price_approvals WHERE project_id=? ORDER BY created_at DESC,id DESC LIMIT 1)", out.ProjectID, out.ID, out.ProjectID).
				Updates(map[string]any{"price_approved": true, "updated_at": time.Now()}).Error; err != nil {
				return err
			}
		}
		out.Status = nextStatus
		return logChange(tx, out.ProjectID, u.ID, "price_"+in.Action, strings.TrimSpace(in.Comment))
	})
	if err == nil && (!s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount") || (!u.IsAdmin && !out.Reviewer && !sameUserAlias(u, out.ProjectOwner))) {
		out.mask()
	}
	reply(c, out, err)
}

func (s service) latestApproval(c *gin.Context) {
	a, err := s.latest(s.deps.DB.WithContext(c.Request.Context()), shared.CurrentUser(c), c.Param("projectId"))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.OK(c, nil)
		return
	}
	reply(c, a, err)
}
