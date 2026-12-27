package methodology

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

var presets = map[string]string{"c631s": "C631S", "meddpicc": "MEDDPICC", "agile": "Agile"}

// M07 漏斗存储稳定编号。方法论显示编号可随预设变化，签约在配置里为 4-0，项目表为 4-1。
var stageCodes = [...]string{"1-1", "2-1", "2-2", "3-1", "3-2", "3-3", "4-1"}
var stageKeys = [...]string{"需求挖掘", "方案评估", "项目立项", "采购准备", "采购执行", "项目中标", "合同签约"}

func validateConfig(cfg Config) error {
	if presets[cfg.PresetID] == "" || len(cfg.Stages) != len(stageKeys) {
		return invalid("请选择有效预设并保留完整七步，最后一步为合同签约（100%）")
	}
	if cfg.StageWarnDays < 0 || cfg.StageEscalationDays < 0 || cfg.StageEscalationDays > 0 && cfg.StageWarnDays > cfg.StageEscalationDays {
		return invalid("请核对分析会与平台会预警天数")
	}
	codes := map[string]bool{}
	for i, s := range cfg.Stages {
		if s.StageKey != stageKeys[i] || strings.TrimSpace(s.Title) == "" || strings.TrimSpace(s.Code) == "" || codes[s.Code] {
			return invalid("阶段顺序、名称或编号无效")
		}
		codes[s.Code] = true
		if i == 6 {
			if s.Title != "合同签约" || s.Code != "4-0" || s.GroupLabel != "签约" || s.WinRate != 100 || !s.Locked {
				return invalid("第七步须锁定为合同签约（100%）")
			}
		} else if s.WinRate < 0 || s.WinRate >= 100 || s.GroupLabel == "签约" || strings.TrimSpace(s.Title) == "合同签约" {
			return invalid("只有最后一步可以签约")
		}
		keys := map[string]bool{}
		for _, cp := range s.Checkpoints {
			if strings.TrimSpace(cp.ID) == "" || strings.TrimSpace(cp.Title) == "" || keys[cp.ID] || cp.ID == "ATI" || cp.ID == "ATB" {
				return invalid("检查点编号或名称无效")
			}
			keys[cp.ID] = true
		}
	}
	ids := map[string]bool{}
	for _, d := range cfg.AnalysisItems {
		if d.ID == "" || ids[d.ID] || (d.Section != "elements" && d.Section != "winForce" && d.Section != "strategy") {
			return invalid("请检查三环分析项")
		}
		ids[d.ID] = true
	}
	return nil
}

const configView = `config_json || jsonb_build_object('version',version,'updatedAt',updated_at)`

func readConfig(db *gorm.DB) (json.RawMessage, error) {
	var raw []byte
	err := db.Raw("SELECT " + configView + " FROM sys_sales_methodology_configs WHERE id=1").Row().Scan(&raw)
	return raw, err
}

func currentConfig(tx *gorm.DB) (Config, error) {
	var cfg Config
	var raw []byte
	err := tx.Raw("SELECT config_json FROM sys_sales_methodology_configs WHERE id=1 FOR SHARE").Row().Scan(&raw)
	if err != nil {
		return cfg, err
	}
	if err = json.Unmarshal(raw, &cfg); err != nil {
		return cfg, err
	}
	return cfg, validateConfig(cfg)
}

func (s service) projects(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return s.deps.Perm.ApplyDataScope(db.Table("sal_projects AS p"), u, shared.ScopeColumns{
		OwnerCol: "p.owner_id", DeptCol: "p.dept_id", SalesCol: "p.owner_id", PreSalesCol: "p.pre_sales_owner_id",
		AfterSalesCol: "p.delivery_owner_id", CollabArrayCol: "p.collaborators",
	})
}

func (s service) lockProject(tx *gorm.DB, u *shared.AuthUser, id string) (project, error) {
	var p project
	err := s.projects(tx, u).Select("p.id,p.owner_id,p.name,p.customer_id,p.customer_name,p.expected_amount,p.stage,p.stage_active,p.is_iron_triangle,p.price_approved,p.next_plan").
		Where("p.id=?", id).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&p).Error
	return p, err
}

func activeIndex(p project) (int, error) {
	if p.Stage == "4-1" || p.Stage == "lost" {
		return 0, invalid("项目已结束")
	}
	if !p.StageActive {
		return 0, invalid("项目已暂停，请先恢复跟进")
	}
	idx := slices.Index(stageCodes[:], p.Stage)
	if idx < 0 || idx >= 6 {
		return 0, invalid("当前项目不能继续推进")
	}
	return idx, nil
}

func reviewKey(index int) string {
	switch index {
	case 0:
		return "ATI"
	case 4:
		return "ATB"
	}
	return ""
}

func checkStage(p project, stage Stage, index int, checked map[string]bool, ironEnabled bool) error {
	var missing []string
	for _, cp := range stage.Checkpoints {
		if cp.Required && !checked[cp.ID] {
			missing = append(missing, cp.Title)
		}
	}
	if len(missing) > 0 {
		return invalid("请先完成：" + strings.Join(missing, "、"))
	}
	if ironEnabled && p.IsIronTriangle {
		key := reviewKey(index)
		if key != "" && !checked[key] {
			return invalid("请先通过铁三角 " + key + " 评审")
		}
	}
	return nil
}

// 审批结果只取本单绑定的 M04 实例，不能用历史通过单抵消后续驳回。
const effectiveStatus = `CASE WHEN a.workflow_id IS NULL THEN a.status
 WHEN w.status='APPROVED' THEN 'approved' WHEN w.status='REJECTED' THEN 'rejected'
 WHEN w.status IN ('WITHDRAWN','CANCELLED') THEN 'cancelled' ELSE 'pending' END`

func approvalQuery(db *gorm.DB) *gorm.DB {
	return db.Table("sal_price_approvals AS a").Joins("LEFT JOIN wf_instances AS w ON w.id=a.workflow_id AND w.related_biz_id=a.id AND w.related_biz_type='priceApproval' AND w.amount=a.sales_total AND w.template_code='wf_price_approval'")
}

func (s service) CheckProjectPricingGate(ctx context.Context, tx *gorm.DB, p *project) error {
	if !s.deps.Features.IsEnabled(ctx, "sales.priceApproval") {
		return nil
	}
	var latest struct {
		ID, Status                              string
		Required, Stale, Broken, AmountMismatch bool
	}
	err := approvalQuery(tx).Joins("JOIN sal_projects sp ON sp.id=a.project_id").Select(`a.id,
        coalesce(a.created_at < sp.equipment_changed_at,false) AS stale,
        a.workflow_id IS NOT NULL AND w.id IS NULL AS broken,
        a.sales_total<>sp.expected_amount AS amount_mismatch,
        a.below_redline OR a.is_special AS required,`+effectiveStatus+" AS status").
		Where("a.project_id=?", p.ID).Order("a.created_at DESC,a.id DESC").Limit(1).Find(&latest).Error
	if err != nil {
		return err
	}
	if latest.Stale || latest.Broken {
		return invalid("报价或审批信息已变化，请重新提交报价")
	}
	// 未报价项目和核算器使用相同的特价门槛。
	pricing, err := loadPricing(tx)
	if err != nil {
		return err
	}
	var discounted bool
	if err = tx.Raw(`SELECT coalesce(sum(subtotal)<sum(quantity*list_price)*?::numeric,false)
        FROM sal_project_products WHERE project_id=? AND NOT is_gift`, percentToRate(pricing.SpecialDiscountThresholdPct), p.ID).Row().Scan(&discounted); err != nil {
		return err
	}
	p.PriceApproved = latest.Status == "approved"
	if (discounted || latest.Required || latest.Status == "rejected") && !p.PriceApproved {
		return invalid("请先完成价格审批，再推进签约")
	}
	if p.PriceApproved {
		// 同额不同明细不能沿用旧报价。同步接口使用报价行 ID 替换项目设备。
		var mismatch bool
		if err = tx.Raw(`SELECT EXISTS(
            SELECT 1 FROM (SELECT * FROM sal_price_approval_items WHERE approval_id=?) a
            FULL JOIN (SELECT * FROM sal_project_products WHERE project_id=?) i ON i.id='quote-item:'||a.id
            WHERE a.id IS NULL OR i.id IS NULL OR i.quantity<>a.quantity OR i.is_gift<>a.is_gift
              OR i.unit_price<>a.sales_unit_price OR i.vendor_brand<>a.vendor_brand OR i.product_model<>a.product_model
        )`, latest.ID, p.ID).Row().Scan(&mismatch); err != nil {
			return err
		}
		if latest.AmountMismatch || mismatch {
			return invalid("请先同步已批准的报价单")
		}
	}
	return nil
}

func logChange(tx *gorm.DB, id, user, action, content string) error {
	return tx.Exec("INSERT INTO sal_project_follow_logs(project_id,actor_id,action,content) VALUES (?,?,?,?)", id, user, action, content).Error
}

func (s service) ready(ctx context.Context, tx *gorm.DB, p *project, current, target string) (Stage, error) {
	idx, err := activeIndex(*p)
	if err != nil {
		return Stage{}, err
	}
	next := stageKeys[idx+1]
	if current != "" && current != p.Stage && current != stageKeys[idx] || target != "" && target != next && target != stageCodes[idx+1] && !(idx == 5 && target == "4-0") {
		return Stage{}, invalid("阶段已变化，请刷新后逐步推进")
	}
	cfg, err := currentConfig(tx)
	if err != nil {
		return Stage{}, err
	}
	stage := cfg.Stages[idx]
	var keys []string
	if err = tx.Table("sal_project_checkpoints").Where("project_id=? AND stage_code=? AND checked", p.ID, stage.Code).Pluck("checkpoint_key", &keys).Error; err != nil {
		return Stage{}, err
	}
	checked := map[string]bool{}
	for _, key := range keys {
		checked[key] = true
	}
	if err = checkStage(*p, stage, idx, checked, p.IsIronTriangle && s.deps.Features.IsEnabled(ctx, "sales.ironTriangle")); err != nil {
		return Stage{}, err
	}
	if next == "合同签约" {
		if err = s.CheckProjectPricingGate(ctx, tx, p); err != nil {
			return Stage{}, err
		}
	}
	return cfg.Stages[idx+1], nil
}

func (s service) advance(ctx context.Context, tx *gorm.DB, u *shared.AuthUser, p *project, current, target, contractID string) (string, error) {
	nextStage, err := s.ready(ctx, tx, p, current, target)
	if err != nil {
		return "", err
	}
	idx := slices.Index(stageCodes[:], p.Stage)
	next := nextStage.StageKey
	detail := stageKeys[idx] + " → " + next
	fields := map[string]any{"stage": stageCodes[idx+1], "win_rate": nextStage.WinRate,
		"stage_entered_at": gorm.Expr("clock_timestamp()"), "updated_at": gorm.Expr("clock_timestamp()")}
	if next == "合同签约" {
		if s.deps.Features.IsEnabled(ctx, "commerce.salesContract") {
			p.ContractID, err = s.signedContract(tx, u, *p, contractID)
			if err != nil {
				return "", err
			}
			if p.ContractID != "" {
				detail += " · " + p.ContractID
			}
		} else if contractID != "" {
			return "", invalid("当前套餐未开通销售合同")
		}
		fields["price_approved"] = p.PriceApproved
	}
	if err = tx.Table("sal_projects").Where("id=?", p.ID).Updates(fields).Error; err != nil {
		return "", err
	}
	return next, logChange(tx, p.ID, u.ID, "advance", detail)
}

func scoreAnalysis(cfg Config, a *Analysis) error {
	if a.Entries == nil {
		a.Entries = map[string]Entry{}
		for _, group := range []map[string]Entry{a.Elements, a.Trend, a.Strategy} {
			for k, v := range group {
				if _, ok := a.Entries[k]; ok {
					return invalid("分析项重复")
				}
				a.Entries[k] = v
			}
		}
	}
	a.Elements, a.Trend, a.Strategy = map[string]Entry{}, map[string]Entry{}, map[string]Entry{}
	a.WCount, a.FCount = 0, 0
	for _, d := range cfg.AnalysisItems {
		entry, ok := a.Entries[d.ID]
		if !ok {
			continue
		}
		switch d.Section {
		case "elements":
			a.Elements[d.ID] = entry
		case "strategy":
			a.Strategy[d.ID] = entry
		case "winForce":
			a.Trend[d.ID] = entry
			if d.Enabled && entry.Achieved {
				if d.IsCenterCore {
					a.WCount++
				} else {
					a.FCount++
				}
			}
		}
	}
	a.WinGrade = fmt.Sprintf("%dW%dF", a.WCount, a.FCount)
	switch {
	case a.WCount >= 1 && a.FCount >= 2:
		a.WinLevel = "高赢率"
	case a.WCount >= 1 || a.FCount >= 2:
		a.WinLevel = "中赢率"
	default:
		a.WinLevel = "低赢率"
	}
	return nil
}

// 每行优先使用品牌和产品线精确匹配的规则，同级或混合报价取较高红线。
func redlineFor(tx *gorm.DB, items []PriceItem, pricing pricingRules) (json.Number, error) {
	fallback := percentToRate(pricing.DefaultMarginRedlinePct)
	if tx == nil {
		return fallback, nil
	}
	var rules []struct {
		ProductLine, VendorBrand string
		RedlineRate              json.Number
	}
	if err := tx.Table("sys_margin_redlines AS r").
		Select(`product_line,vendor_brand,coalesce(to_jsonb(r)->>'min_margin_rate',to_jsonb(r)->>'redline_rate') AS redline_rate`).
		Where("coalesce((to_jsonb(r)->>'enabled')::boolean,true)").Find(&rules).Error; err != nil {
		return "", err
	}
	var result json.Number
	for _, item := range items {
		best := -1
		var rate json.Number
		for _, r := range rules {
			if r.ProductLine != "" && r.ProductLine != item.ProductLine || r.VendorBrand != "" && r.VendorBrand != item.VendorBrand {
				continue
			}
			level := 0
			if r.ProductLine != "" {
				level++
			}
			if r.VendorBrand != "" {
				level++
			}
			if level > best || level == best && decimal(r.RedlineRate).Cmp(decimal(rate)) > 0 {
				best, rate = level, r.RedlineRate
			}
		}
		// 009 的 18% 种子不能遮住管理员在系统参数中修改的公司默认值。
		if best < 0 || (best == 0 && (rate == pricing.ruleDefault || rate == "0.1800")) {
			rate = fallback
		}
		if result == "" || decimal(rate).Cmp(decimal(result)) > 0 {
			result = rate
		}
	}
	return result, nil
}

// M04 没有导出发起方法。按模板快照建立首批待办，后续派发、会签、驳回和终审均由 M04 处理。
// 表单仅携带业务标识，不复制受保护的采购与毛利字段。
func startWorkflow(tx *gorm.DB, u *shared.AuthUser, a *Approval) error {
	var t workflow.Template
	if err := tx.Take(&t, "code=?", "wf_price_approval").Error; err != nil {
		return err
	}
	nodes := t.Nodes
	if len(nodes) < 4 || nodes[0].Type != "START" || nodes[1].Type != "SUBMIT" || nodes[2].Type != "APPROVE" || nodes[len(nodes)-1].Type != "END" {
		return invalid("请检查价格审批模板")
	}
	nodes[1].Assignees = []workflow.Person{{ID: u.ID, Name: u.Name}}
	var managers []workflow.Person
	seen := map[string]bool{}
	for _, node := range nodes[2 : len(nodes)-1] {
		if len(node.Assignees) == 0 || node.Type != "APPROVE" && node.Type != "CC" {
			return invalid("请检查审批人员")
		}
		if node.Type != "APPROVE" {
			continue
		}
		for _, person := range node.Assignees {
			if !seen[person.ID] && (strings.Contains(node.Label, "总经理") || strings.Contains(node.Role, "总监") || node.Role == "管理层") {
				managers = append(managers, person)
				seen[person.ID] = true
			}
		}
	}
	if a.BelowRedline {
		if len(managers) < 2 {
			return invalid("请先配置价格审批的高管会签人员")
		}
		nodes = slices.Insert(nodes, len(nodes)-1, workflow.Node{Label: "低毛利高管会签", Role: "总经理/商务总监", Type: "APPROVE", Assignees: managers})
	}
	form, err := json.Marshal(map[string]string{"approvalId": a.ID, "projectId": a.ProjectID})
	if err != nil {
		return err
	}
	inst := workflow.Instance{ID: a.WorkflowID, InstanceNo: a.ApprovalNo, TemplateCode: t.Code, TemplateName: t.Name, Title: a.ProjectName + "价格审批",
		InitiatorID: u.ID, InitiatorName: u.Name, DeptName: u.Department, Status: "RUNNING", CurrentNodeIndex: 2, Nodes: nodes,
		FormData: form, Amount: a.SalesTotal, RelatedBizType: "priceApproval", RelatedBizID: a.ID,
		SLADeadline: time.Now().Add(time.Duration(t.SLAHours) * time.Hour), Version: 1}
	if err = tx.Create(&inst).Error; err != nil {
		return err
	}
	if err = tx.Create(&workflow.ApprovalLog{InstanceID: inst.ID, NodeIndex: 1, ActorID: u.ID, ActorName: u.Name, Action: "start"}).Error; err != nil {
		return err
	}
	for _, person := range nodes[2].Assignees {
		task := workflow.Task{ID: uuid.NewString(), InstanceID: inst.ID, NodeIndex: 2, NodeName: nodes[2].Label, AssigneeID: person.ID, AssigneeName: person.Name, TaskType: "APPROVE", State: "PENDING", Result: "待处理", Version: 1}
		var delegation workflow.Delegation
		d := tx.Where("delegator_id IN ?", userIDs(&shared.AuthUser{ID: person.ID})).
			Where(`active AND CURRENT_DATE BETWEEN start_date AND end_date
 AND (scope_templates='[]'::jsonb OR jsonb_exists(scope_templates,?))`, t.Code).
			Order("created_at DESC,id").Limit(1).Find(&delegation)
		if d.Error != nil {
			return d.Error
		}
		if d.RowsAffected > 0 {
			task.DelegatedFrom = "user:" + strings.TrimPrefix(person.ID, "user:")
			task.AssigneeID = "user:" + strings.TrimPrefix(delegation.DelegateeID, "user:")
			task.AssigneeName = delegation.DelegateeName
		}
		if err = tx.Create(&task).Error; err != nil {
			return err
		}
	}
	return nil
}

func createApproval(tx *gorm.DB, u *shared.AuthUser, p project, fields QuoteFields, items []PriceItem, payments []Payment, expense json.Number) (*Approval, error) {
	if p.Stage == "4-1" || p.Stage == "lost" {
		return nil, invalid("项目已结束")
	}
	pricing, redline, err := quoteRules(tx, items)
	if err != nil {
		return nil, err
	}
	fin, err := CalculatePriceFinancials(items, expense, redline, pricing.SpecialDiscountThresholdPct)
	if err != nil {
		return nil, err
	}
	id := uuid.NewString()
	if fields.Title == "" {
		fields.Title = p.Name
	}
	if fields.BusinessType == "" {
		fields.BusinessType = "自产"
	}
	if fields.ServiceType == "" {
		fields.ServiceType = "我司服务"
	}
	now := time.Now()
	number, err := commerce.NextNumber(tx, "price_approval", now, "JGSP-"+now.Format("20060102")+"-"+id[:12])
	if err != nil {
		return nil, err
	}
	a := &Approval{QuoteFields: fields, ID: id, ApprovalNo: number, ProjectID: p.ID, ProjectName: p.Name,
		CustomerName: p.CustomerName, OwnerID: p.OwnerID, Financials: fin, Status: "pending", WorkflowID: uuid.NewString(), Items: items, Payments: payments}
	if err = prepareDetails(a); err != nil {
		return nil, err
	}
	if a.IsSpecial && pricing.RequireVoucherForSpecial && !slices.ContainsFunc(a.Payments, Payment.validVoucher) {
		return nil, invalid("请上传原厂特价批文")
	}
	if err = tx.Table("sal_price_approvals").Clauses(clause.Returning{}).Create(a).Error; err != nil {
		return nil, err
	}
	if err = tx.Table("sal_price_approval_items").Create(&a.Items).Error; err != nil {
		return nil, err
	}
	if len(a.Payments) > 0 {
		if err = tx.Table("sal_price_purchase_payments").Create(&a.Payments).Error; err != nil {
			return nil, err
		}
	}
	if p.PriceApproved {
		if err = tx.Table("sal_projects").Where("id=?", p.ID).Updates(map[string]any{"price_approved": false, "updated_at": time.Now()}).Error; err != nil {
			return nil, err
		}
	}
	if err = startWorkflow(tx, u, a); err != nil {
		return nil, err
	}
	return a, nil
}

// 原审批人保留处理权。受托人的报价可见性和待办入口随委托到期、撤销或范围变更同步收回。
const priceReviewerSQL = `(COALESCE(NULLIF(t.delegated_from,''),t.assignee_id) IN ? OR EXISTS (
 SELECT 1 FROM wf_delegations d WHERE d.active AND CURRENT_DATE BETWEEN d.start_date AND d.end_date
 AND regexp_replace(d.delegator_id,'^user:','')=regexp_replace(COALESCE(NULLIF(t.delegated_from,''),t.assignee_id),'^user:','')
 AND d.delegatee_id IN ? AND (d.scope_templates='[]'::jsonb OR jsonb_exists(d.scope_templates,'wf_price_approval'))))`

func (s service) visibleApprovals(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return approvalRows(db, u).Where("a.project_id IN (?)", s.projects(db, u).Select("p.id"))
}

func approvalRows(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return approvalQuery(db).
		Joins("LEFT JOIN sal_projects AS sp ON sp.id=a.project_id").
		Select(`a.id,a.approval_no,a.title,a.business_type,a.service_type,a.apply_reason,a.sales_payment_cycle,a.project_id,a.project_name,a.customer_name,a.owner_id,
 sp.owner_id AS project_owner,
 EXISTS(SELECT 1 FROM wf_tasks t WHERE t.instance_id=w.id AND t.task_type='APPROVE'
    AND `+priceReviewerSQL+`) AS reviewer,
 COALESCE(NULLIF(sp.owner_name,''), a.owner_id) AS owner_name,
 COALESCE((SELECT nullif(i.vendor_brand,'') FROM sal_price_approval_items i WHERE i.approval_id=a.id ORDER BY i.id LIMIT 1),sp.vendor_brands_json->>0,'') AS brand,
 a.sales_total,a.purchase_cost,a.expense_estimate,a.net_margin,a.margin_rate,a.redline_rate,
 a.below_redline,a.strategic_amount,a.is_special,a.created_at,a.workflow_id,
 CASE WHEN w.status='RUNNING' THEN COALESCE(w.nodes_json->(w.current_node_index)->>'label','') ELSE '' END AS current_node_name,`+
			effectiveStatus+" AS status", userIDs(u), userIDs(u)).
		Order("a.created_at DESC,a.id DESC")
}

func userIDs(u *shared.AuthUser) []string {
	ids := []string{}
	for _, key := range []string{u.ID, u.Username} {
		if id := strings.TrimPrefix(strings.TrimSpace(key), "user:"); id != "" {
			ids = append(ids, id, "user:"+id)
		}
	}
	return ids
}

func sameUserAlias(u *shared.AuthUser, assigneeID string) bool {
	if u == nil || strings.TrimSpace(assigneeID) == "" {
		return false
	}
	bare := func(v string) string { return strings.TrimPrefix(strings.TrimSpace(v), "user:") }
	target := bare(assigneeID)
	return target != "" && (target == bare(u.ID) || (u.Username != "" && target == bare(u.Username)))
}

func (s service) hydrateApprovals(db *gorm.DB, u *shared.AuthUser, rows []Approval, includePayments, includeExcl bool) error {
	if len(rows) == 0 {
		return nil
	}
	ids := make([]string, 0, len(rows))
	wfIDs := make([]string, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
		if r.WorkflowID != "" && r.Status == "pending" {
			wfIDs = append(wfIDs, r.WorkflowID)
		}
	}
	var allItems []PriceItem
	if err := db.Table("sal_price_approval_items").Where("approval_id IN ?", ids).Order("id").Find(&allItems).Error; err != nil {
		return err
	}
	itemsByID := make(map[string][]PriceItem, len(ids))
	for _, it := range allItems {
		itemsByID[it.ApprovalID] = append(itemsByID[it.ApprovalID], it)
	}
	paymentsByID := make(map[string][]Payment, len(ids))
	if includePayments {
		var allPayments []Payment
		if err := db.Table("sal_price_purchase_payments").Where("approval_id IN ?", ids).Order("id").Find(&allPayments).Error; err != nil {
			return err
		}
		for _, p := range allPayments {
			paymentsByID[p.ApprovalID] = append(paymentsByID[p.ApprovalID], p)
		}
	}
	tasksByWf := make(map[string][]workflow.Task, len(wfIDs))
	if len(wfIDs) > 0 {
		var pendingTasks []workflow.Task
		if err := db.Table("wf_tasks AS t").Where("t.instance_id IN ? AND t.state='PENDING' AND t.task_type='APPROVE'", wfIDs).
			Where("("+priceReviewerSQL+" OR ?)", userIDs(u), userIDs(u), u.IsAdmin).Order("id").Find(&pendingTasks).Error; err != nil {
			return err
		}
		for _, t := range pendingTasks {
			tasksByWf[t.InstanceID] = append(tasksByWf[t.InstanceID], t)
		}
	}
	for i := range rows {
		row := &rows[i]
		row.Items = itemsByID[row.ID]
		if includePayments {
			row.Payments = paymentsByID[row.ID]
		}
		if row.Brand == "" {
			for _, it := range row.Items {
				if strings.TrimSpace(it.VendorBrand) != "" {
					row.Brand = strings.TrimSpace(it.VendorBrand)
					break
				}
			}
		}
		row.SalesDiscountRate, row.PurchaseDiscountRate = computeAggregateDiscounts(row.Items, row.Payments)
		if includeExcl && len(row.Items) > 0 {
			if excl, err := CalculateTaxExcludedFinancials(row.Items, row.ExpenseEstimate, row.RedlineRate); err == nil {
				excl.IsSpecial = row.IsSpecial
				row.Excl = &excl
			}
		}
		if tasks := tasksByWf[row.WorkflowID]; len(tasks) > 0 {
			if row.CurrentNodeName == "" {
				row.CurrentNodeName = tasks[0].NodeName
			}
			for _, t := range tasks {
				if !u.IsAdmin || sameUserAlias(u, t.AssigneeID) || sameUserAlias(u, t.DelegatedFrom) {
					row.PendingTaskID = t.ID
					row.PendingTaskAction = "approve"
					break
				}
			}
			if row.PendingTaskID == "" && u != nil && u.IsAdmin {
				row.PendingTaskID = tasks[0].ID
				row.PendingTaskAction = "forceComplete"
			}
		}
		if !u.IsAdmin && !row.Reviewer && !sameUserAlias(u, row.ProjectOwner) {
			row.mask()
		} else if includePayments {
			s.showVouchers(db, u, row, row.ProjectOwner)
		}
	}
	return nil
}

func (s service) getByID(db *gorm.DB, u *shared.AuthUser, id string, unmask bool) (*Approval, error) {
	var a Approval
	// 跨部门会签只允许读取本人当前待办绑定的单条报价，不扩展项目、列表和附件范围。
	query := approvalRows(db, u).Where("a.id=?", id).
		Where(`(a.project_id IN (?) OR (w.status='RUNNING' AND EXISTS (
 SELECT 1 FROM wf_tasks t WHERE t.instance_id=w.id AND t.node_index=w.current_node_index
 AND t.task_type='APPROVE' AND t.state='PENDING' AND `+priceReviewerSQL+`)))`,
			s.projects(db, u).Select("p.id"), userIDs(u), userIDs(u))
	if err := query.Take(&a).Error; err != nil {
		return nil, err
	}
	slice := []Approval{a}
	if err := s.hydrateApprovals(db, u, slice, unmask, unmask); err != nil {
		return nil, err
	}
	out := slice[0]
	if !unmask {
		out.mask()
	}
	return &out, nil
}

func (s service) latest(db *gorm.DB, u *shared.AuthUser, projectID string) (*Approval, error) {
	var a Approval
	// 先锁定最新一单再判断可用性，不回退到已被替代的历史报价。
	err := s.visibleApprovals(db, u).Where(`a.project_id=? AND (sp.equipment_changed_at IS NULL OR a.created_at>=sp.equipment_changed_at)
        AND (a.workflow_id IS NULL OR w.id IS NOT NULL)`, projectID).Where("a.id=(SELECT id FROM sal_price_approvals WHERE project_id=? ORDER BY created_at DESC,id DESC LIMIT 1)", projectID).
		Where("(" + effectiveStatus + ") IN ('approved','pending','draft')").Take(&a).Error
	if err != nil {
		return nil, err
	}
	unmask := s.deps.Perm.HasAction(db.Statement.Context, u, "field", "unmaskAmount")
	slice := []Approval{a}
	if err = s.hydrateApprovals(db, u, slice, unmask, unmask); err != nil {
		return nil, err
	}
	out := slice[0]
	if !unmask {
		out.mask()
	}
	return &out, nil
}
