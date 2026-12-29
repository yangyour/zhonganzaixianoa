package sales

import (
	"encoding/json"
	"errors"
	"math"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/modules/customer"
	"zhonganoa-server/internal/shared"
)

type invalid string

func (e invalid) Error() string { return string(e) }

var errClaimed = errors.New("这条线索已被认领，请刷新公海")
var errConverted = errors.New("该线索已转立项或已关闭")
var stages = []string{"1-1", "2-1", "2-2", "3-1", "3-2", "3-3", "4-1"}
var businessZone = time.FixedZone("CST", 8*3600)

func first(values ...string) string {
	for _, v := range values {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}

func number(prefix, id string) string {
	return prefix + "-" + time.Now().In(businessZone).Format("20060102") + "-" + strings.ToUpper(strings.ReplaceAll(id, "-", "")[:16])
}

func claim(db *gorm.DB, id string, u *shared.AuthUser) (lead, error) {
	var l lead
	err := db.Transaction(func(tx *gorm.DB) error {
		result := tx.Raw(`UPDATE sal_leads SET owner_id=?,owner_name=?,dept_id=?,status='跟进中',updated_at=NOW()
 WHERE id=? AND status='公海待认领' AND (owner_id IS NULL OR owner_id='') RETURNING *`, u.ID, u.Name, u.DeptID, id).Scan(&l)
		if err := claimResult(result); err != nil {
			return err
		}
		// 只有认领成功后才能读取跟进历史，与“我的线索”保持一致。
		return tx.Where("lead_id=?", id).Order("created_at,id").Find(&l.Comments).Error
	})
	return l, err
}

func claimResult(result *gorm.DB) error {
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return errClaimed
	}
	return nil
}

// 跟进和转立项都只接受本人持有且仍在跟进的线索。先加行锁，避免重复生成项目。
func lockLead(tx *gorm.DB, id, owner string) (lead, error) {
	var l lead
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND owner_id=?", id, owner).Take(&l).Error
	if err == nil && l.Status != "跟进中" {
		err = errConverted
	}
	return l, err
}

func productsFor(id string, items []productInput) ([]product, []string, money, error) {
	rows := make([]product, 0, len(items))
	brands := []string{}
	var total money
	for i, item := range items {
		qty := item.Quantity
		if qty == 0 {
			qty = item.Qty
		}
		brand, model := first(item.VendorBrand, item.Brand), first(item.ProductModel, item.Model, item.ProductName)
		if item.TaxRate > 10000 || item.ServiceYears < 0 || item.ServiceYears > math.MaxInt32 {
			return nil, nil, 0, invalid("请检查设备税率和服务年限")
		}
		item.ProductName = first(item.ProductName, model)
		if qty <= 0 || qty > math.MaxInt32 || brand == "" || model == "" || item.UnitPrice < 0 {
			return nil, nil, 0, invalid("请填写设备品牌、型号、正整数数量和有效单价")
		}
		var subtotal money
		if !item.IsGift {
			if item.UnitPrice > (maxAmount-total)/money(qty) {
				return nil, nil, 0, invalid("设备金额超出范围")
			}
			subtotal = money(qty) * item.UnitPrice
		}
		total += subtotal
		rows = append(rows, product{
			ID: uuid.NewString(), ProjectID: id, VendorBrand: brand, ProductModel: model,
			EquipmentFields: item.EquipmentFields, LineNo: i + 1,
			Quantity: qty, UnitPrice: item.UnitPrice, Subtotal: subtotal,
			IsGift: item.IsGift, IsStrategic: item.IsStrategic,
		})
		if !slices.Contains(brands, brand) {
			brands = append(brands, brand)
		}
	}
	return rows, brands, total, nil
}

func validPool(s string) bool { return s == "必签" || s == "可控" || s == "参与" }

func writeTrack(tx *gorm.DB, u *shared.AuthUser, id, action string, detail any) error {
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	return tx.Create(&track{ID: uuid.NewString(), ProjectID: id, ActorID: u.ID, ActorName: u.Name, Action: action, Detail: raw}).Error
}

// A project form can supply just the company name. Resolve it within the
// seller's CRM scope. Prospects without a customer file remain name-only.
func (s service) bindProjectCustomer(tx *gorm.DB, u *shared.AuthUser, p *project) error {
	q := s.deps.Perm.ApplyDataScope(tx.Table("crm_customers"), u, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
	})
	normalized := customer.NormalizeName(p.CustomerName)
	var customer struct{ ID, Name, PreSalesOwnerID, DeliveryOwnerID string }
	if p.CustomerID != "" {
		q = q.Where("id=?", p.CustomerID)
	} else {
		q = q.Where("normalized_name=?", normalized)
	}
	err := q.Select("id,name,pre_sales_owner_id,delivery_owner_id").Clauses(clause.Locking{Strength: "SHARE"}).Take(&customer).Error
	if errors.Is(err, gorm.ErrRecordNotFound) && p.CustomerID == "" {
		// 名称匹配到其他销售的客户时，不允许省略编号绕开客户权限。
		var exists bool
		if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM crm_customers WHERE normalized_name=?)", normalized).Row().Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return nil
		}
	}
	if err != nil {
		return err
	}
	p.CustomerID, p.CustomerName = customer.ID, customer.Name
	if p.IsIronTriangle {
		p.PreSalesOwnerID = first(p.PreSalesOwnerID, customer.PreSalesOwnerID)
		p.DeliveryOwnerID = first(p.DeliveryOwnerID, customer.DeliveryOwnerID)
	}
	return nil
}

func (s service) createProject(db *gorm.DB, u *shared.AuthUser, in projectInput, leadID string) (project, error) {
	id := uuid.NewString()
	p := project{ID: id, Background: in.Background, Driver: in.Driver, RiskDetail: in.RiskDetail, ProjectNo: number("PRJ", id), Name: first(in.Name, in.ProjectName),
		CustomerID: in.CustomerID, CustomerName: first(in.CustomerName), OwnerID: u.ID, OwnerName: u.Name, DeptID: u.DeptID, DeptName: u.Department,
		PreSalesOwnerID: in.PreSalesOwnerID, DeliveryOwnerID: in.DeliveryOwnerID, Collaborators: append([]string{}, in.Collaborators...),
		WinStatus: first(in.WinStatus, "参与"), Stage: "1-1", StageEnteredAt: time.Now(), StageActive: true,
		RiskType: first(in.RiskType), StrategyPlan: first(in.StrategyPlan), NextPlan: first(in.NextPlan), IsKeyProject: in.IsKeyProject, IsIronTriangle: in.IsIronTriangle}
	p.ProjectType, p.FollowMode, p.Source = first(in.ProjectType, "自产"), first(in.FollowMode, "主导项目"), first(in.Source, "主动拓展")
	p.ChannelFields = in.ChannelFields
	p.SourceMode = first(in.SourceMode, "选型")
	p.BizMode = first(in.BizMode, p.ProjectType)
	if p.BizMode != "自产" && p.BizMode != "支撑" && p.BizMode != "过单" || p.SourceMode != "选型" && p.SourceMode != "替换" && p.SourceMode != "协同" {
		return p, invalid("请选择业务类型和项目来源")
	}
	if p.IsIronTriangle {
		if !s.deps.Features.IsEnabled(db.Statement.Context, "sales.ironTriangle") {
			return p, invalid("未开通铁三角")
		}
		p.AdmissionType = in.AdmissionType
	}
	if !validPool(p.WinStatus) {
		return p, invalid("请选择必签、可控或参与")
	}
	if in.ExpectedSignDate != "" {
		d, err := time.Parse(time.DateOnly, in.ExpectedSignDate)
		if err != nil {
			return p, invalid("预计签约日期格式不正确")
		}
		p.ExpectedSignDate = &d
	}
	if len(in.Products) == 0 {
		in.Products = in.Items
	}
	if leadID == "" {
		if p.RiskType == "" {
			return p, invalid("请选择风险类型")
		}
		if p.Name == "" || p.CustomerName == "" {
			return p, invalid("请填写项目名称和客户名称")
		}
		if len(in.Products) == 0 {
			return p, invalid("请添加产品明细")
		}
	}
	rows, brands, total, err := productsFor(id, in.Products)
	if err != nil {
		return p, err
	}
	p.VendorBrands, p.ExpectedAmount = brands, total
	err = db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Raw("SELECT (config_json->'stages'->0->>'winRate')::int FROM sys_sales_methodology_configs WHERE id=1 FOR SHARE").Row().Scan(&p.WinRate); err != nil {
			return err
		}
		action := "立项"
		if leadID != "" {
			l, err := lockLead(tx, leadID, u.ID)
			if err != nil {
				return err
			}
			action = "线索转立项"
			p.Name = first(p.Name, l.Title)
			p.Source = l.Source
			p.CustomerID, p.CustomerName = l.CustomerID, l.CustomerName
			p.RiskType = first(p.RiskType, "待评估")
			if len(rows) == 0 {
				p.ExpectedAmount = l.EstimatedAmount
				if in.ExpectedAmount != nil {
					if *in.ExpectedAmount <= 0 {
						return invalid("请填写预签金额")
					}
					p.ExpectedAmount = *in.ExpectedAmount
				}
				if l.VendorBrand != "" {
					p.VendorBrands = []string{l.VendorBrand}
				}
			}
		}
		// Historical leads use sal-c-* identifiers outside the CRM namespace.
		if leadID == "" || !strings.HasPrefix(p.CustomerID, "sal-c-") {
			if err := s.bindProjectCustomer(tx, u, &p); err != nil {
				return err
			}
		}
		p.ChannelName, p.ChannelLevel, err = s.channel(tx, u, p.ChannelID)
		if err != nil {
			return err
		}
		if err := tx.Create(&p).Error; err != nil {
			return err
		}
		if len(rows) > 0 {
			if err := tx.Create(&rows).Error; err != nil {
				return err
			}
			p.Items = rows
		}
		if leadID != "" {
			if err := tx.Model(&lead{}).Where("id=?", leadID).Updates(map[string]any{"status": "已转立项", "converted_project_id": id}).Error; err != nil {
				return err
			}
		}
		return writeTrack(tx, u, id, action, map[string]any{
			"leadId": leadID, "stage": p.Stage, "winRate": p.WinRate,
			"expectedAmount": p.ExpectedAmount, "riskType": p.RiskType, "winStatus": p.WinStatus,
		})
	})
	return p, err
}

func (s service) projects(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return s.deps.Perm.ApplyDataScope(db.Model(&project{}), u, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id",
		PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
	})
}

func withEquipment(db *gorm.DB) *gorm.DB {
	// 只投影当前查询范围内的检查点、三环与复盘，刷新后与项目抽屉保持一致。
	return db.Select(`sal_projects.*,
        (SELECT jsonb_agg(content::jsonb ORDER BY created_at DESC,id DESC)
            FROM sal_project_follow_logs WHERE project_id=sal_projects.id AND action='follow') AS follow_logs,
        (SELECT max(created_at) FROM sal_project_follow_logs WHERE project_id=sal_projects.id AND action='follow') AS last_follow_at,
        (SELECT jsonb_object_agg(checkpoint_key, jsonb_build_object('passed',checked,'note',note,'selectedTags',selected_tags) ORDER BY checked_at,stage_code)
            FROM sal_project_checkpoints WHERE project_id=sal_projects.id) AS stage_checks,
        (SELECT elements_json || trend_json || strategy_json FROM sal_project_analyses WHERE project_id=sal_projects.id) AS analysis_entries,
        (SELECT jsonb_strip_nulls(jsonb_build_object('result',CASE WHEN result_type='won' THEN 'win' ELSE 'loss' END,
            'statusDesc',status_desc,'actualSignDate',actual_sign_date,'actualSignAmountWan',actual_sign_amount_wan,
            'lossReason',reason_code,'remark',summary_text,'updatedAt',created_at))
            FROM sal_project_closing_summaries WHERE project_id=sal_projects.id) AS closing_summary`).Preload("Items", func(q *gorm.DB) *gorm.DB {
		return q.Order("line_no,id")
	})
}

func (s service) updateStrategy(db *gorm.DB, u *shared.AuthUser, id string, patch strategyPatch) (project, error) {
	var p project
	changes := map[string]any{}
	for key, v := range map[string]*string{"driver": patch.Driver, "background": patch.Background, "risk_detail": patch.RiskDetail, "risk_type": patch.RiskType, "win_status": patch.WinStatus, "strategy_plan": patch.StrategyPlan, "next_plan": patch.NextPlan} {
		if v != nil {
			changes[key] = strings.TrimSpace(*v)
		}
	}
	if patch.Collaboration != nil {
		data, err := json.Marshal(patch.Collaboration)
		if err != nil {
			return p, err
		}
		changes["collaboration"] = gorm.Expr("collaboration || ?::jsonb", string(data))
	}
	if patch.Name != nil {
		if first(*patch.Name) == "" {
			return p, invalid("请填写项目名称")
		}
		changes["name"] = first(*patch.Name)
	}
	if patch.IsKeyProject != nil {
		changes["is_key_project"] = *patch.IsKeyProject
	}
	if patch.ExpectedSignDate != nil {
		changes["expected_sign_date"] = nil
		if *patch.ExpectedSignDate != "" {
			date, err := time.Parse(time.DateOnly, *patch.ExpectedSignDate)
			if err != nil {
				return p, invalid("预计签约日期格式不正确")
			}
			changes["expected_sign_date"] = date
		}
	}
	if patch.Items != nil && patch.Products != nil {
		return p, invalid("请只提交一份设备明细")
	}
	items := patch.Items
	if items == nil {
		items = patch.Products
	}
	if items != nil && len(items) == 0 {
		return p, invalid("请至少保留一条设备明细")
	}
	if len(changes) == 0 && items == nil && patch.CustomerID == nil {
		return p, invalid("请选择要更新的内容")
	}
	if patch.WinStatus != nil && !validPool(first(*patch.WinStatus)) {
		return p, invalid("请选择必签、可控或参与")
	}
	if changes["risk_type"] == "" {
		return p, invalid("请选择风险类型")
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		// 与客户交接保持相同锁序。名称线索和历史项目允许一次性补关联，已绑定的客户不可改派。
		var target project
		if patch.CustomerID != nil {
			target.CustomerID = strings.TrimSpace(*patch.CustomerID)
			if target.CustomerID == "" {
				return invalid("请选择客户")
			}
			if err := s.bindProjectCustomer(tx, u, &target); err != nil {
				return err
			}
		}
		if err := s.projects(tx, u).Where(projectTenant, salesTenant(u)).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&p).Error; err != nil {
			return err
		}
		if p.Stage == "lost" {
			return invalid("丢单项目已归档")
		}
		if patch.Collaboration != nil {
			c := patch.Collaboration
			if (c.DeliveryPreReviews != nil || c.PocMeetings != nil || c.HandoverSigned != nil || c.HandoverClientGoal != nil || c.HandoverSolutionBoundary != nil || c.HandoverPocConclusion != nil || c.EvidenceFiles != nil) && (!p.IsIronTriangle || !s.deps.Features.IsEnabled(tx.Statement.Context, "sales.ironTriangle")) {
				return invalid("项目未启用铁三角")
			}
		}
		if patch.CustomerID != nil {
			if !p.StageActive || p.Stage == "lost" || p.Stage == "4-1" || (p.CustomerID != "" && !strings.HasPrefix(p.CustomerID, "sal-c-")) {
				return invalid("仅跟进中且未关联客户的项目可以补充客户")
			}
			changes["customer_id"], changes["customer_name"] = target.CustomerID, target.CustomerName
			changes["price_approved"] = false
			changes["equipment_changed_at"] = gorm.Expr("clock_timestamp()")
		}
		before := map[string]any{
			"customer_id": p.CustomerID, "customer_name": p.CustomerName,
			"expected_amount": p.ExpectedAmount, "brands": p.VendorBrands,
			"name": p.Name, "expected_sign_date": p.ExpectedSignDate, "is_key_project": p.IsKeyProject,
			"win_status": p.WinStatus, "risk_type": p.RiskType,
			"strategy_plan": p.StrategyPlan, "next_plan": p.NextPlan,
			"background": p.Background, "driver": p.Driver, "risk_detail": p.RiskDetail, "collaboration": p.Collaboration,
		}
		if items != nil {
			if !p.StageActive || p.Stage == "4-1" || p.Stage == "lost" {
				return invalid("只能修改跟进中项目的设备明细")
			}
			rows, brands, total, err := productsFor(id, items)
			if err != nil {
				return err
			}
			if err := tx.Where("project_id=?", id).Delete(&product{}).Error; err != nil {
				return err
			}
			if err := tx.Create(&rows).Error; err != nil {
				return err
			}
			raw, err := json.Marshal(brands)
			if err != nil {
				return err
			}
			changes["vendor_brands_json"] = gorm.Expr("?::jsonb", string(raw))
			changes["expected_amount"] = total
			changes["price_approved"] = false
			changes["equipment_changed_at"] = gorm.Expr("clock_timestamp()")
		}
		if err := recordSlip(tx, u, p, changes); err != nil {
			return err
		}
		if err := tx.Model(&p).Updates(changes).Error; err != nil {
			return err
		}
		if err := withEquipment(tx).Where("id=?", id).Take(&p).Error; err != nil {
			return err
		}
		after := map[string]any{
			"customer_id": p.CustomerID, "customer_name": p.CustomerName,
			"expected_amount": p.ExpectedAmount, "brands": p.VendorBrands,
			"name": p.Name, "expected_sign_date": p.ExpectedSignDate, "is_key_project": p.IsKeyProject,
			"win_status": p.WinStatus, "risk_type": p.RiskType,
			"strategy_plan": p.StrategyPlan, "next_plan": p.NextPlan,
			"background": p.Background, "driver": p.Driver, "risk_detail": p.RiskDetail, "collaboration": p.Collaboration,
		}
		return writeTrack(tx, u, id, "更新策略", map[string]any{"before": before, "after": after})
	})
	return p, err
}

func riskGroup(risk string) string {
	switch strings.TrimSuffix(risk, "风险") {
	case "资金", "流程", "技术":
		return "高风险"
	case "时间", "竞争":
		return "冲刺"
	}
	return "其他"
}

type stageLimits struct {
	Warn     int `json:"stageWarnDays"`
	Escalate int `json:"stageEscalationDays"`
}

func readLimits(db *gorm.DB) (stageLimits, error) {
	var raw []byte
	limits := stageLimits{14, 30}
	if err := db.Raw("SELECT config_json FROM sys_sales_methodology_configs WHERE id=1").Row().Scan(&raw); err != nil {
		return limits, err
	}
	if err := json.Unmarshal(raw, &limits); err != nil {
		return limits, err
	}
	if limits.Warn < 1 {
		limits.Warn = 14
	}
	if limits.Escalate < 1 {
		limits.Escalate = 30
	}
	limits.Escalate = max(limits.Warn, limits.Escalate)
	return limits, nil
}

// 保留前端预警分组键，天数读取当前企业配置。
func (limits stageLimits) escalation(days int) string {
	if days >= limits.Escalate {
		return "platform30"
	}
	if days >= limits.Warn {
		return "meeting14"
	}
	return "none"
}

func (p *project) describe(now time.Time, limits stageLimits) {
	p.StageStayDays = max(0, int(now.Sub(p.StageEnteredAt)/(24*time.Hour)))
	p.EscalationLevel = "none"
	if p.StageActive && p.Stage != "lost" && p.Stage != "4-1" {
		p.EscalationLevel = limits.escalation(p.StageStayDays)
	}
	p.RiskGroup = riskGroup(p.RiskType)
}

type period struct{ start, end time.Time }

func windows(now time.Time) map[string]period {
	now = now.In(businessZone)
	day := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, businessZone)
	monday := day.AddDate(0, 0, -(int(day.Weekday())+6)%7)
	month := day.AddDate(0, 0, 1-day.Day())
	return map[string]period{
		"this_week":  {monday, monday.AddDate(0, 0, 7)},
		"next_week":  {monday.AddDate(0, 0, 7), monday.AddDate(0, 0, 14)},
		"this_month": {month, month.AddDate(0, 1, 0)},
	}
}

func normalizeStageParam(v string) string {
	switch strings.TrimSpace(v) {
	case "需求挖掘", "需求识别", "1-1":
		return "1-1"
	case "方案评估", "价值认可", "2-1":
		return "2-1"
	case "项目立项", "推动立项", "2-2":
		return "2-2"
	case "采购准备", "引导采购方式及标准", "3-1":
		return "3-1"
	case "采购执行", "制定投标策略", "3-2":
		return "3-2"
	case "项目中标", "3-3", "3-3a":
		return "3-3"
	case "合同签约", "4-0", "4-1", "3-3b":
		return "4-1"
	case "丢单/取消", "丢单", "lost":
		return "lost"
	default:
		return strings.TrimSpace(v)
	}
}

func filtered(db *gorm.DB, q url.Values, now time.Time, limits stageLimits, includePaused bool) (*gorm.DB, error) {
	// 看板可读取暂停和丢单归档，漏斗与预警仍只统计活跃项目。
	if !includePaused {
		db = db.Where("stage IN ? AND stage_active", stages)
	}
	for key, column := range map[string]string{
		"deptId": "dept_id", "ownerId": "owner_id", "customerId": "customer_id",
		"dept": "dept_name", "owner": "owner_name", "customer": "customer_name",
		"winStatus": "win_status", "bizMode": "biz_mode", "productLine": "product_line",
	} {
		if v := first(q.Get(key)); v != "" && v != "全部" {
			db = db.Where(column+" = ?", v)
		}
	}
	if v := first(q.Get("channelId")); v != "" && v != "全部" {
		if v == "__direct__" {
			v = ""
		}
		db = db.Where("channel_id=?", v)
	}
	if v := first(q.Get("stage")); v != "" && v != "全部" {
		db = db.Where("stage = ?", normalizeStageParam(v))
	}
	if v := first(q.Get("riskType")); v != "" && v != "全部" {
		short := strings.TrimSuffix(v, "风险")
		if short != "" && short != "无" && short != v {
			db = db.Where("risk_type IN ?", []string{v, short})
		} else if short == v && v != "无风险" && v != "待评估" {
			db = db.Where("risk_type IN ?", []string{v, v + "风险"})
		} else {
			db = db.Where("risk_type = ?", v)
		}
	}
	for key, col := range map[string]string{"isKeyProject": "is_key_project", "isIronTriangle": "is_iron_triangle"} {
		if v := q.Get(key); v != "" {
			b, err := strconv.ParseBool(v)
			if err != nil {
				return nil, invalid("项目标记不正确")
			}
			db = db.Where(col+" = ?", b)
		}
	}
	if q.Get("onlyKeyProject") == "true" {
		db = db.Where("is_key_project")
	}
	if v := first(q.Get("vendorBrand"), q.Get("brand")); v != "" && v != "全部" {
		db = db.Where("vendor_brands_json @> jsonb_build_array(?::text)", v)
	}
	if v := first(q.Get("keyword")); v != "" {
		like := "%" + v + "%"
		db = db.Where("(project_no ILIKE ? OR name ILIKE ? OR customer_name ILIKE ?)", like, like, like)
	}
	bucket := first(q.Get("signBucket"), q.Get("rhythmBucket"), q.Get("signRhythm"))
	if bucket != "" && bucket != "all" {
		if alias := map[string]string{"thisWeek": "this_week", "nextWeek": "next_week", "thisMonth": "this_month"}[bucket]; alias != "" {
			bucket = alias
		}
		w, ok := windows(now)[bucket]
		if !ok {
			return nil, invalid("请选择正确的签约时段")
		}
		db = db.Where("expected_sign_date >= ? AND expected_sign_date < ?", w.start.Format(time.DateOnly), w.end.Format(time.DateOnly))
	}
	for key, op := range map[string]string{"dateStart": ">=", "dateEnd": "<="} {
		if v := q.Get(key); v != "" {
			if _, err := time.Parse(time.DateOnly, v); err != nil {
				return nil, invalid("签约日期格式不正确")
			}
			db = db.Where("expected_sign_date "+op+" ?", v)
		}
	}
	warn := first(q.Get("stagnation"), q.Get("warning"), q.Get("stagnant"))
	if warn == "" && q.Get("onlyStagnant") == "true" {
		warn = "14d"
	}
	if warn != "" {
		days := map[string]int{"14d": limits.Warn, "30d": limits.Escalate}[warn]
		if days == 0 {
			return nil, invalid("请选择分析会或平台会预警")
		}
		db = db.Where("stage <> '4-1' AND stage_entered_at <= ?", now.AddDate(0, 0, -days))
	}
	return db, nil
}

// 同一查询范围内按项目实际赢率加权，每个阶段汇总后再四舍五入到分。
func funnel(db *gorm.DB) ([]funnelStage, error) {
	var grouped []funnelStage
	err := db.Select("stage, count(*) AS count, sum(expected_amount) AS amount, round(sum(expected_amount * win_rate) / 100, 2) AS weighted_amount").Group("stage").Scan(&grouped).Error
	if err != nil {
		return nil, err
	}
	out := make([]funnelStage, len(stages))
	for i, stage := range stages {
		out[i].Stage = stage
		for _, g := range grouped {
			if g.Stage == stage {
				out[i] = g
				break
			}
		}
	}
	return out, nil
}
