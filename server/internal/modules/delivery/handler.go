package delivery

import (
	"context"
	"errors"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var errDenied = errors.New("无权操作该单据")

func fail(c *gin.Context, err error) {
	var invalid inputError
	switch {
	case errors.As(err, &invalid):
		response.BadRequest(c, invalid.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "未找到记录")
	case errors.Is(err, errDenied):
		response.Forbidden(c, err.Error())
	case errors.Is(err, errQueue):
		response.Fail(c, http.StatusServiceUnavailable, 50301, err.Error())
	default:
		_ = c.Error(err)
		response.ServerError(c, "交付数据处理失败")
	}
}

func bind(c *gin.Context, dst any) bool {
	if c.ShouldBindJSON(dst) != nil {
		response.BadRequest(c, "请检查填写的信息")
		return false
	}
	return true
}

func (h handler) audit(c *gin.Context, action, id string, detail map[string]any) {
	if h.Audit != nil {
		h.Audit.Record(c.Request.Context(), shared.CurrentUser(c), "delivery", action, id, detail, c.ClientIP())
	}
}

type orderView struct {
	order
	Amount any `json:"contractAmount"`
}

func (h handler) view(u *shared.AuthUser, o order) orderView {
	var amount any = "***"
	if h.Perm != nil {
		amount = h.Perm.MaskAmount(u, o.ContractAmount)
	} else if u.IsAdmin {
		amount = o.ContractAmount
	}
	return orderView{order: o, Amount: amount}
}

func (h handler) visible(c *gin.Context) *gorm.DB {
	q := scoped(h.DB.WithContext(c.Request.Context()), h.Perm, shared.CurrentUser(c))
	rawType := strings.TrimSpace(c.Query("type"))
	if rawType == "" {
		rawType = strings.TrimSpace(c.Query("hub"))
	}
	if rawType != "" {
		normalized, ok := normalizeOrderType(rawType)
		if !ok {
			response.BadRequest(c, "请选择交付单或测试单")
			return nil
		}
		q = q.Where("order_type = ?", normalized)
	}
	mode := strings.TrimSpace(c.DefaultQuery("serviceMode", c.Query("serviceProviderType")))
	if mode == "原厂服务" || mode == "我司服务" || mode == "第三方服务" {
		q = q.Where("service_provider_type = ?", mode)
	}
	return q
}

func (h handler) list(c *gin.Context) {
	q := h.visible(c)
	if q == nil {
		return
	}
	if id := c.Param("id"); id != "" {
		q = q.Where("id=?", id)
	}
	var rows []order
	err := q.Preload("Risks", func(db *gorm.DB) *gorm.DB { return db.Order("created_at DESC") }).
		Preload("Review").Preload("Stakeholders").Order("created_at DESC, id").Find(&rows).Error
	if err != nil {
		fail(c, err)
		return
	}
	rules, err := loadRules(h.DB.WithContext(c.Request.Context()))
	if err != nil {
		fail(c, err)
		return
	}
	data := make([]orderView, len(rows))
	for i, o := range rows {
		rules.currentGrade(&o)
		data[i] = h.view(shared.CurrentUser(c), o)
	}
	if c.Param("id") != "" {
		if len(data) == 0 {
			fail(c, gorm.ErrRecordNotFound)
			return
		}
		response.OK(c, data[0])
		return
	}
	response.OK(c, data)
}

func (h handler) stats(c *gin.Context) {
	q := h.visible(c)
	if q == nil {
		return
	}
	if months := map[string]int{"quarter": 3, "6m": 6, "12m": 12}[c.Query("range")]; months > 0 {
		now := time.Now().In(time.FixedZone("CST", 8*3600))
		start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
		q = q.Where("created_at>=? AND created_at<?", start.AddDate(0, 1-months, 0), start.AddDate(0, 1, 0))
	}
	rows, err := analytics(h.DB.WithContext(c.Request.Context()), q)
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

func (h handler) edit(c *gin.Context) {
	u := shared.CurrentUser(c)
	var updated order
	err := h.change(c, "update", func(tx *gorm.DB, o *order) error {
		if !u.IsAdmin && u.ID != o.OwnerID {
			return errDenied
		}
		var in struct {
			Title               *string           `json:"title"`
			ServiceProviderType *string           `json:"serviceProviderType" binding:"omitempty,oneof=原厂服务 我司服务 第三方服务"`
			HandoverSummary     map[string]string `json:"handoverSummary"`
			ContractAmount      *float64          `json:"contractAmount" binding:"omitempty,gte=0,lt=10000000000000000"`
			IsIronTriangle      *bool             `json:"isIronTriangle"`
		}
		if c.ShouldBindJSON(&in) != nil {
			return inputError("请检查交付信息")
		}
		if in.Title == nil && in.ServiceProviderType == nil && in.HandoverSummary == nil && in.ContractAmount == nil && in.IsIronTriangle == nil {
			return inputError("请填写修改内容")
		}
		if in.ServiceProviderType != nil {
			o.ServiceProviderType = *in.ServiceProviderType
		}
		if o.HandoverSummary == nil {
			o.HandoverSummary = map[string]string{}
		}
		for key, val := range in.HandoverSummary {
			o.HandoverSummary[key] = val
		}
		if in.Title != nil {
			o.HandoverSummary["title"] = strings.TrimSpace(*in.Title)
		}
		if in.ContractAmount != nil || in.IsIronTriangle != nil {
			if o.PMPStage != "启动" || o.ContractID != "" || o.ProjectID != "" {
				return inputError("请在原合同或项目中核对定级信息")
			}
			if in.ContractAmount != nil {
				if math.Round(*in.ContractAmount*100)/100 != *in.ContractAmount {
					return inputError("合同金额最多保留两位小数")
				}
				o.ContractAmount = *in.ContractAmount
			}
			if in.IsIronTriangle != nil {
				o.IsIronTriangle = *in.IsIronTriangle
			}
			rules, err := loadRules(tx)
			if err != nil {
				return err
			}
			o.GradeLevel = ComputeDeliveryGrade(o.ContractAmount, o.IsIronTriangle, rules.GradeThresholdsWan)
		}
		err := tx.Model(o).Select("ServiceProviderType", "HandoverSummary", "ContractAmount", "IsIronTriangle", "GradeLevel", "UpdatedAt").Updates(o).Error
		updated = *o
		return err
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, h.view(u, updated))
}

func (h handler) remove(c *gin.Context) {
	u := shared.CurrentUser(c)
	err := h.change(c, "delete", func(tx *gorm.DB, o *order) error {
		if !u.IsAdmin && u.ID != o.OwnerID {
			return errDenied
		}
		if o.ContractID != "" && o.OrderType == "DELIVERY" {
			return inputError("合同交付单不能删除")
		}
		if o.PMPStage != "启动" {
			return inputError("已推进的单据不能删除")
		}
		for _, model := range []any{&risk{}, &stakeholder{}, &review{}} {
			var n int64
			if err := tx.Model(model).Where("order_id=?", o.ID).Count(&n).Error; err != nil {
				return err
			}
			if n != 0 {
				return inputError("单据已有处理记录，不能删除")
			}
		}
		return tx.Delete(o).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{"id": c.Param("id")})
}

func (h handler) create(c *gin.Context) {
	var in struct {
		OrderInput
		Title string `json:"title"`
	}
	if !bind(c, &in) {
		return
	}
	in.CustomerID = strings.TrimSpace(in.CustomerID)
	in.CustomerName = strings.TrimSpace(in.CustomerName)
	in.TechLeadID = strings.TrimSpace(in.TechLeadID)
	in.TechLeadName = strings.TrimSpace(in.TechLeadName)
	if in.CustomerID == "" || in.CustomerName == "" || (in.TechLeadID == "") != (in.TechLeadName == "") {
		response.BadRequest(c, "请检查客户和实施负责人信息")
		return
	}
	if math.Round(in.ContractAmount*100)/100 != in.ContractAmount {
		response.BadRequest(c, "合同金额最多保留两位小数")
		return
	}
	u := shared.CurrentUser(c)
	var o order
	err := h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if err := h.resolveLinks(tx, u, &in.OrderInput); err != nil {
			return err
		}
		rules, err := loadRules(tx)
		if err != nil {
			return err
		}
		o = rules.newOrder(in.OrderInput, u)
		if in.Title != "" {
			o.HandoverSummary["title"] = strings.TrimSpace(in.Title)
		}
		return createOrder(tx, &o)
	})
	if err != nil {
		fail(c, err)
		return
	}
	h.audit(c, "create", o.ID, gin.H{"orderType": o.OrderType, "gradeLevel": o.GradeLevel})
	response.OK(c, h.view(u, o))
}

// 修改清单、风险及推进阶段共用同一把订单行锁，锁内重新读取当前状态。
func (h handler) change(c *gin.Context, action string, fn func(*gorm.DB, *order) error) error {
	u := shared.CurrentUser(c)
	var o order
	err := h.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		q := scoped(tx, h.Perm, u)
		if action == "manDays" && tx.Dialector.Name() == "postgres" {
			q = q.Where("coalesce(to_jsonb(del_pmp_orders)->>'tenant_id','default')=?", commerce.TenantID(u))
		}
		if err := q.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", c.Param("id")).Take(&o).Error; err != nil {
			return err
		}
		if o.PMPStage == "完成" && action != "review" {
			return inputError("单据已完成")
		}
		return fn(tx, &o)
	})
	if err == nil {
		h.audit(c, action, o.ID, gin.H{"stage": o.PMPStage})
	}
	return err
}

func (h handler) checklist(c *gin.Context) {
	var in struct {
		Key     string `json:"key"`
		Checked *bool  `json:"checked" binding:"required"`
	}
	if !bind(c, &in) {
		return
	}
	in.Key = strings.TrimSpace(in.Key)
	if in.Key == "" {
		in.Key = strings.TrimSpace(c.Param("key"))
	}
	if c.Param("key") != "" && c.Param("key") != in.Key {
		response.BadRequest(c, "检查项不一致")
		return
	}
	if in.Key == "" {
		response.BadRequest(c, "请选择检查项")
		return
	}
	var updated map[string]bool
	err := h.change(c, "checklist", func(tx *gorm.DB, o *order) error {
		rules, err := loadRules(tx)
		if err != nil {
			return err
		}
		valid := slices.Contains(rules.keys(o.OrderType, o.PMPStage, false), in.Key)
		// 在途单据允许补勾新设的前序必做项，不能撤销已通过阶段的检查。
		if !valid && *in.Checked && !o.Checklist[in.Key] {
			for _, stage := range stages {
				if stage == o.PMPStage {
					break
				}
				if slices.Contains(rules.keys(o.OrderType, stage, true), in.Key) {
					valid = true
					break
				}
			}
		}
		if !valid {
			return inputError("请选择有效的检查项")
		}
		if o.Checklist == nil {
			o.Checklist = map[string]bool{}
		}
		o.Checklist[in.Key] = *in.Checked
		updated = o.Checklist
		return tx.Model(o).Select("Checklist", "UpdatedAt").Updates(o).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{
		"key":       in.Key,
		"checked":   *in.Checked,
		"checklist": updated,
		"pmpChecks": updated,
	})
}

func (h handler) kcp(c *gin.Context) {
	var in struct {
		Key     string `json:"key"`
		KcpCode string `json:"kcpCode"`
		Passed  *bool  `json:"passed" binding:"required"`
	}
	if !bind(c, &in) {
		return
	}
	key := strings.TrimSpace(in.Key)
	if key == "" {
		key = strings.TrimSpace(in.KcpCode)
	}
	if key == "" {
		key = strings.TrimSpace(c.Param("kcpCode"))
	}
	key = strings.ToLower(key)
	if path := c.Param("kcpCode"); path != "" && !strings.EqualFold(path, key) {
		response.BadRequest(c, "评审项不一致")
		return
	}
	if key == "" {
		response.BadRequest(c, "请选择评审项")
		return
	}
	var updated map[string]bool
	err := h.change(c, "kcp", func(tx *gorm.DB, o *order) error {
		idx := slices.Index(stages, o.PMPStage)
		if o.OrderType != "DELIVERY" || key == "" || idx < 0 || idx+1 >= len(stages) || gateBefore[stages[idx+1]] != key {
			return inputError("请选择有效的评审项")
		}
		if o.KCPGates == nil {
			o.KCPGates = map[string]bool{"kcp1": false, "kcp2": false, "kcp3": false, "kcp4": false}
		}
		o.KCPGates[key] = *in.Passed
		updated = o.KCPGates
		return tx.Model(o).Select("KCPGates", "UpdatedAt").Updates(o).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{
		"key":      key,
		"kcpCode":  key,
		"passed":   *in.Passed,
		"kcpGates": updated,
	})
}

func (h handler) advance(c *gin.Context) {
	enabled := h.Features != nil && h.Features.IsEnabled(c.Request.Context(), "sales.ironTriangle")
	var in struct{ FromStage, ToStage, Hub string }
	if c.Request.ContentLength != 0 && !bind(c, &in) {
		return
	}
	var previous, next string
	err := h.change(c, "advance", func(tx *gorm.DB, o *order) error {
		previous = o.PMPStage
		if in.FromStage != "" && in.FromStage != previous {
			return inputError("阶段已变化，请刷新")
		}
		if in.Hub != "" {
			kind, ok := normalizeOrderType(in.Hub)
			if !ok || kind != o.OrderType {
				return inputError("单据类型不匹配")
			}
		}
		if o.PMPStage == "执行" {
			if err := tx.Where("order_id = ? AND NOT resolved", o.ID).Find(&o.Risks).Error; err != nil {
				return err
			}
		}
		rules, err := loadRules(tx)
		if err != nil {
			return err
		}
		rules.currentGrade(o)
		next, err = rules.nextStage(o, enabled)
		if err != nil {
			return err
		}
		if in.ToStage != "" && in.ToStage != next {
			return inputError("请按顺序推进")
		}
		if next == "完成" && o.OrderType == "DELIVERY" && o.ContractID != "" {
			if err := commerce.CompleteDelivery(tx, h.Deps, o.ContractID, o.CustomerID); err != nil {
				if errors.Is(err, commerce.ErrDeliveryApproval) || errors.Is(err, commerce.ErrDeliveryStock) {
					return inputError(err.Error())
				}
				return err
			}
		}
		return tx.Model(o).Updates(map[string]any{"pmp_stage": next, "grade_level": o.GradeLevel}).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{"pmpStage": next, "fromStage": previous, "toStage": next, "isFinal": next == "完成", "id": c.Param("id"), "ok": true})
}

func (h handler) assign(c *gin.Context) {
	var in struct {
		TechLeadID   string `json:"techLeadId" binding:"required"`
		TechLeadName string `json:"techLeadName" binding:"required"`
	}
	if !bind(c, &in) {
		return
	}
	in.TechLeadID = strings.TrimSpace(in.TechLeadID)
	in.TechLeadName = strings.TrimSpace(in.TechLeadName)
	if in.TechLeadID == "" || in.TechLeadName == "" {
		response.BadRequest(c, "请选择实施负责人")
		return
	}
	u := shared.CurrentUser(c)
	err := h.change(c, "assign", func(tx *gorm.DB, o *order) error {
		if !u.IsAdmin && u.ID != o.OwnerID && !u.IsDeptLead && (h.Perm == nil || !h.Perm.HasAction(c.Request.Context(), u, "delivery", "assign")) {
			return errDenied
		}
		return tx.Model(o).Updates(map[string]any{"tech_lead_id": in.TechLeadID, "tech_lead_name": in.TechLeadName}).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, in)
}

func (h handler) risks(c *gin.Context) {
	var in struct {
		RiskID         string  `json:"riskId"`
		ImpactDays     *int    `json:"impactDays" binding:"omitempty,min=1,max=2147483647"`
		Owner          string  `json:"owner"`
		RiskLevel      string  `json:"riskLevel"`
		Level          string  `json:"level"`
		Description    string  `json:"description"`
		Title          string  `json:"title"`
		MitigationPlan *string `json:"mitigationPlan"`
		Resolved       *bool   `json:"resolved"`
	}
	if !bind(c, &in) {
		return
	}
	if in.RiskLevel == "" {
		in.RiskLevel = in.Level
	}
	if strings.TrimSpace(in.RiskLevel) == "一般关注" {
		in.RiskLevel = "中风险"
	}
	if strings.TrimSpace(in.Description) == "" {
		in.Description = in.Title
	}
	if in.RiskLevel != "" && in.RiskLevel != "高风险" && in.RiskLevel != "阻塞风险" && in.RiskLevel != "中风险" {
		response.BadRequest(c, "请选择有效的风险等级")
		return
	}
	var r risk
	err := h.change(c, "risk", func(tx *gorm.DB, o *order) error {
		previous := ""
		if in.RiskID != "" {
			if in.MitigationPlan == nil && in.Resolved == nil && in.RiskLevel == "" {
				return inputError("请填写应对措施或更新风险状态")
			}
			if err := tx.Where("order_id = ? AND id = ?", o.ID, in.RiskID).Take(&r).Error; err != nil {
				return err
			}
			previous = r.RiskLevel
			if in.RiskLevel != "" && in.RiskLevel != previous {
				if previous == "阻塞风险" || in.RiskLevel == "中风险" {
					return inputError("请填写应对措施或解除风险")
				}
				r.RiskLevel = in.RiskLevel
			}
			if in.Resolved != nil {
				r.Resolved = *in.Resolved
			}
		} else {
			if in.RiskLevel == "" {
				return inputError("请选择有效的风险等级")
			}
			if strings.TrimSpace(in.Description) == "" {
				return inputError("请填写风险等级和说明")
			}
			r = risk{
				ID: uuid.NewString(), OrderID: o.ID, RiskLevel: in.RiskLevel,
				Description: strings.TrimSpace(in.Description), ReportedBy: shared.CurrentUser(c).ID,
				ImpactDays: in.ImpactDays, Owner: strings.TrimSpace(in.Owner),
			}
		}
		if in.MitigationPlan != nil {
			r.MitigationPlan = strings.TrimSpace(*in.MitigationPlan)
		}
		if in.RiskID == "" {
			if err := tx.Create(&r).Error; err != nil {
				return err
			}
		} else if err := tx.Model(&r).Select("RiskLevel", "Resolved", "MitigationPlan").Updates(&r).Error; err != nil {
			return err
		}
		if !r.Resolved && previous != r.RiskLevel && (r.RiskLevel == "阻塞风险" || r.RiskLevel == "高风险") {
			return h.riskNotice(tx, o, r, shared.CurrentUser(c))
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, r)
}

func (h handler) reviews(c *gin.Context) {
	var scores Ratings
	if !bind(c, &scores) {
		return
	}
	r := review{ID: uuid.NewString(), Ratings: scores, AvgScore: scores.average()}
	err := h.change(c, "review", func(tx *gorm.DB, o *order) error {
		if o.PMPStage != "评价" && o.PMPStage != "完成" {
			return inputError("请在评价阶段提交评分")
		}
		r.OrderID = o.ID
		result := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&r)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return inputError("该单据已评价")
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, r)
}

func (h handler) notify(c *gin.Context) {
	var in struct {
		Stakeholders []Recipient `json:"stakeholders" binding:"required,min=1,dive"`
	}
	if !bind(c, &in) {
		return
	}
	batch := uuid.NewString()
	records := make([]stakeholder, 0, len(in.Stakeholders))
	seen := map[string]bool{}
	for _, person := range in.Stakeholders {
		person.Name = strings.TrimSpace(person.Name)
		email := strings.ToLower(person.Email)
		if person.Name == "" || seen[email] {
			response.BadRequest(c, "请检查收件人姓名和重复邮箱")
			return
		}
		seen[email] = true
		records = append(records, stakeholder{ID: uuid.NewString(), OrderID: c.Param("id"), BatchID: batch, Recipient: person, SentBy: shared.CurrentUser(c).ID, Status: "pending"})
	}
	err := h.change(c, "notify-stakeholders", func(tx *gorm.DB, o *order) error {
		return tx.Create(&records).Error
	})
	if err != nil {
		fail(c, err)
		return
	}

	// 先提交收件人记录，再等待 RabbitMQ 确认，避免在网络调用期间持有订单锁。
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 5*time.Second)
	defer cancel()
	publishErr := publishKickoff(ctx, h.RabbitMQ, kickoffQueue, records)
	status := "queued"
	if publishErr != nil {
		status = "failed"
	}
	updateCtx, stop := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 5*time.Second)
	defer stop()
	if err := h.DB.WithContext(updateCtx).Model(&stakeholder{}).Where("batch_id = ?", batch).Update("status", status).Error; err != nil {
		fail(c, err)
		return
	}
	if publishErr != nil {
		fail(c, errQueue)
		return
	}
	response.OK(c, gin.H{"batchId": batch, "status": status, "count": len(records)})
}

// Resolve references under the creator's scope before the order can grant collaborators access.
func (h handler) resolveLinks(tx *gorm.DB, u *shared.AuthUser, in *OrderInput) error {
	scope := shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"}
	query := func(table string, cols shared.ScopeColumns) *gorm.DB {
		q := tx.Table(table)
		if h.Perm != nil {
			return h.Perm.ApplyDataScope(q, u, cols)
		}
		if u.IsAdmin {
			return q
		}
		return q.Where("owner_id=?", u.ID)
	}
	if in.ContractID != "" {
		cols := scope
		cols.PreSalesCol, cols.AfterSalesCol = "owner_id", "owner_id"
		var linked struct {
			ID, CustomerID, CustomerName, ProjectID, Status, FulfillmentNode string
			TotalAmount                                                      float64
		}
		if err := query("com_sales_contracts", cols).Clauses(clause.Locking{Strength: "UPDATE"}).Select("id,customer_id,customer_name,project_id,total_amount,status,fulfillment_node").Where("id=?", in.ContractID).Take(&linked).Error; err != nil {
			return err
		}
		if linked.CustomerID != in.CustomerID || (in.ProjectID != "" && in.ProjectID != linked.ProjectID) {
			return inputError("项目、客户与合同不匹配")
		}
		if linked.FulfillmentNode == "待审批" || (linked.Status != "履约中" && linked.Status != "已审批" && linked.Status != "已完成") {
			return inputError("请先完成合同审批")
		}
		in.CustomerName, in.ContractAmount, in.ProjectID = linked.CustomerName, linked.TotalAmount, linked.ProjectID
		if in.OrderType == "DELIVERY" {
			if exists, err := hasDelivery(tx, in.ContractID); err != nil {
				return err
			} else if exists {
				return inputError("该合同已有交付单")
			}
		}
		return contractTeam(tx, in, false)
	} else if in.ProjectID != "" {
		var project struct {
			CustomerName   string
			IsIronTriangle bool
		}
		if err := query("sal_projects", scope).Select("customer_name,is_iron_triangle").Where("id=? AND customer_id=?", in.ProjectID, in.CustomerID).Take(&project).Error; err != nil {
			return err
		}
		in.CustomerName, in.IsIronTriangle = project.CustomerName, project.IsIronTriangle
	} else if h.Perm != nil {
		var customer struct {
			Name           string
			IsIronTriangle bool
		}
		if err := query("crm_customers", scope).Select("name,is_iron_triangle").Where("id=?", in.CustomerID).Take(&customer).Error; err != nil {
			return err
		}
		in.CustomerName = customer.Name
		in.IsIronTriangle = in.IsIronTriangle || customer.IsIronTriangle
	}
	return nil
}
