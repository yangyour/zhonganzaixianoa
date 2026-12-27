package synergy

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

func round1(v float64) float64 { return math.Round(v*10) / 10 }
func rate(n, d float64) float64 {
	if d <= 0 || math.IsInf(d, 0) {
		return 0
	}
	v := round1(n * 100 / d)
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}
func pct(n, d int) float64 { return rate(float64(n), float64(d)) }

func parseFlexibleTime(s string) (time.Time, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02T15:04:05.999999-07:00",
		"2006-01-02 15:04:05.999999-07",
		"2006-01-02 15:04:05-07",
		"2006-01-02 15:04:05",
	} {
		if t, err := time.Parse(layout, s); err == nil {
			return t, true
		}
	}
	if len(s) >= 10 {
		if t, err := time.ParseInLocation(time.DateOnly, s[:10], china); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

func canonicalStage(raw string) string {
	switch strings.TrimSpace(raw) {
	case "1-1", "需求挖掘", "需求识别":
		return "需求挖掘"
	case "2-1", "方案评估", "价值认可":
		return "方案评估"
	case "2-2", "项目立项", "推动立项":
		return "项目立项"
	case "3-1", "采购准备", "引导采购方式及标准":
		return "采购准备"
	case "3-2", "采购执行", "制定投标策略":
		return "采购执行"
	case "3-3", "项目中标":
		return "项目中标"
	case "4-1", "4-0", "合同签约":
		return "合同签约"
	case "lost", "丢单", "丢单/取消":
		return "丢单"
	default:
		return raw
	}
}

// 目标按当年负责人和品牌匹配。显式关闭的产品线优先于厂家默认值。
func markStrategic(db *gorm.DB, schema map[string]map[string]bool, data dataSet) error {
	targets := map[string]string{}
	ids := []string{}
	for _, t := range data["tgt_sales_targets"] {
		if id := t.text("id"); id != "" {
			targets[id] = t.owner()
			ids = append(ids, id)
		}
	}
	type key struct{ owner, brand string }
	norm := func(s string) string { return strings.ToLower(strings.TrimSpace(s)) }
	vendors := map[string]bool{}
	aliases := map[string]string{}
	if cols := schema["sys_upstream_vendors"]; cols["is_strategic"] {
		var rows []struct {
			DisplayName, VendorCode string
			Aliases                 []string `gorm:"column:aliases_json;serializer:json"`
			IsStrategic             bool
		}
		q := db.Table("sys_upstream_vendors")
		if cols["enabled"] {
			q = q.Where("enabled")
		}
		if err := q.Find(&rows).Error; err != nil {
			return err
		}
		for _, v := range rows {
			brand := norm(v.DisplayName)
			vendors[brand] = v.IsStrategic
			for _, a := range append(v.Aliases, v.VendorCode) {
				if a != "" {
					aliases[norm(a)] = brand
				}
			}
		}
	}
	canonical := func(b string) string {
		b = norm(b)
		if v, ok := aliases[b]; ok {
			return v
		}
		return b
	}
	lines := map[key]bool{}
	if len(ids) > 0 && schema["tgt_sales_product_lines"]["is_strategic"] {
		var rows []struct {
			TargetID, Brand string
			IsStrategic     bool
		}
		if err := db.Table("tgt_sales_product_lines").Select("target_id,brand,is_strategic").Where("target_id IN ?", ids).Find(&rows).Error; err != nil {
			return err
		}
		for _, r := range rows {
			lines[key{targets[r.TargetID], canonical(r.Brand)}] = r.IsStrategic
		}
	}
	for _, r := range data["com_sales_contracts"] {
		b := canonical(r.text("brand"))
		strategic, ok := lines[key{r.owner(), b}]
		if !ok {
			strategic = vendors[b]
		}
		r["isStrategic"] = strategic
	}
	return nil
}

// 仅兼容未带战略标记的旧快照。实时数据始终使用 markStrategic 的明确结果。
func isStrategicBrand(c fact) bool {
	if v, ok := c["isStrategic"].(bool); ok {
		return v
	}
	brand := c.text("brand")
	switch strings.TrimSpace(brand) {
	case "深信服", "华为", "长亭", "安恒", "IP-guard", "IPG":
		return true
	}
	return false
}

type fact map[string]any

func (f fact) text(keys ...string) string {
	for _, k := range keys {
		if s, ok := f[k].(string); ok && s != "" {
			return s
		}
	}
	return ""
}
func (f fact) num(k string) float64 { v, _ := f[k].(float64); return v }
func (f fact) amount() float64 {
	if f["amount"] != nil {
		return f.num("amount")
	}
	return f.num("totalAmount")
}
func (f fact) progress() float64 {
	if f["progress"] != nil {
		return f.num("progress")
	}
	return f.num("progressPct")
}
func (f fact) flag(k string) bool { return f[k] == true }
func (f fact) owner() string {
	return f.text("ownerId", "salesOwnerId", "owner", "salesOwner", "ownerName")
}
func (f fact) stageName() string {
	return canonicalStage(f.text("stage"))
}
func (f fact) projectState() string {
	if s := f.text("projectStatus", "status"); s != "" {
		return s
	}
	st := f.stageName()
	if st == "合同签约" {
		return "签约"
	}
	if st == "丢单" || f["stageActive"] == false {
		return "丢单"
	}
	return "跟单中"
}
func (f fact) signed() bool {
	return f.projectState() == "签约" || f.stageName() == "合同签约"
}
func (f fact) done() bool {
	switch f.text("status", "pmpStage") {
	case "已完成", "完成", "已闭环", "已结清", "已关闭":
		return true
	}
	return false
}

type dataSet map[string][]fact

type userDirectoryEntry struct {
	ID       string
	Username string
	Name     string
	DeptID   string
	DeptName string
}

// 只读取当前页面需要的列。各业务域分期上线，缺表返回空集，已上线表的查询错误必须上抛。
const commonFields = "id owner_id owner_name owner dept_id dept_name dept sales_owner_id sales_owner pre_sales_owner_id pre_sales_owner after_sales_owner_id after_sales_owner delivery_owner_id tech_lead_id tech_lead_name assignee_id assignee_name engineer_id engineer engineer_name status date created_at"

var sources = map[string]string{
	"tgt_sales_targets":      "year product_target_wan renew_target_wan strategic_target_wan",
	"tgt_quarter_ratios":     "year q1 q2 q3 q4",
	"sal_projects":           "code project_no name customer_id customer_name brand vendor_brands_json stage win_rate project_status stage_active price_approved expected_sign_date expected_amount risk_type strategy_plan next_plan win_status follow_mode operation_mode is_key_project is_iron_triangle stagnant_days stage_stay_days stage_entered_at updated_at tech_approved has_proposal_file proposal_file_name",
	"com_sales_contracts":    "sign_date sealed_at amount total_amount received_amount invoiced_amount progress progress_pct fulfillment_node brand business_type contract_mode erp_synced finance_synced sealed delivered_at due_date accurate timely",
	"com_purchase_orders":    "order_date contract_id amount total_amount paid_amount progress due_date",
	"crm_customers":          "code name tier last_visit_at last_follow_at is_msp_client is_iron_triangle satisfaction industry industry1 msp_tenant_code project_count total_amount output_y1 annual_target follow_status unfollowed_days",
	"srv_tickets_400":        "progress customer_id severity work_hours closed_at",
	"srv_msp_synced_tickets": "customer_id severity work_hours synced_at",
	"del_pmp_orders":         "customer_id pmp_stage pmp_review_scores",
	"del_customer_reviews":   "order_id timeliness recommendation problem_solving expertise attitude avg_score",
	"syn_daily_reports":      "report_date work_mode",
	"syn_business_trainings": "",
	"syn_expense_accounts":   "amount",
}

func sourceList(role string) []string {
	switch role {
	case "portal":
		return []string{"tgt_sales_targets", "tgt_quarter_ratios", "com_sales_contracts", "sal_projects"}
	case "sales":
		return []string{"sal_projects", "crm_customers", "com_sales_contracts", "tgt_sales_targets", "srv_tickets_400", "syn_daily_reports", "syn_business_trainings", "syn_expense_accounts"}
	case "presales":
		return []string{"sal_projects", "syn_business_trainings"}
	case "aftersales":
		return []string{"crm_customers", "del_pmp_orders", "del_customer_reviews", "srv_tickets_400", "srv_msp_synced_tickets", "syn_daily_reports"}
	case "business":
		return []string{"com_sales_contracts", "com_purchase_orders"}
	}
	return nil
}

func periodStart(now time.Time, period string) time.Time {
	month := time.January
	if period == "month" {
		month = now.Month()
	} else if period == "quarter" {
		month = (now.Month()-1)/3*3 + 1
	}
	return time.Date(now.Year(), month, 1, 0, 0, 0, 0, china)
}

func firstColumn(cols map[string]bool, keys ...string) string {
	for _, key := range keys {
		if cols[key] {
			return key
		}
	}
	return ""
}

func loadUserDirectory(db *gorm.DB, schema map[string]map[string]bool) map[string]userDirectoryEntry {
	dir := map[string]userDirectoryEntry{}
	if schema["sys_users"] == nil {
		return dir
	}
	var rows []userDirectoryEntry
	if schema["sys_depts"] != nil {
		_ = db.Raw(`SELECT u.id, COALESCE(u.username,'') AS username, COALESCE(u.name,'') AS name,
 COALESCE(u.dept_id,'') AS dept_id, COALESCE(NULLIF(d.name,''), u.dept_name, '') AS dept_name
 FROM sys_users u LEFT JOIN sys_depts d ON d.id = u.dept_id`).Scan(&rows).Error
	} else {
		_ = db.Raw(`SELECT id, COALESCE(username,'') AS username, COALESCE(name,'') AS name,
 COALESCE(dept_id,'') AS dept_id, COALESCE(dept_name,'') AS dept_name FROM sys_users`).Scan(&rows).Error
	}
	for _, r := range rows {
		dir[r.ID] = r
	}
	return dir
}

func resolveFilterTokens(filter string, dir map[string]userDirectoryEntry) []string {
	tokens := []string{filter}
	seen := map[string]bool{filter: true}
	for _, u := range dir {
		if u.ID == filter || u.Name == filter || u.Username == filter {
			for _, candidate := range []string{u.ID, u.Name, u.Username} {
				if candidate != "" && !seen[candidate] {
					seen[candidate] = true
					tokens = append(tokens, candidate)
				}
			}
		}
	}
	return tokens
}

func queryFactRows(db *gorm.DB, q *gorm.DB, fields []string) ([]fact, error) {
	var raw string
	if err := db.Raw("SELECT COALESCE(json_agg(src),'[]')::text FROM (?) src", q.Select(strings.Join(fields, ","))).Row().Scan(&raw); err != nil {
		return nil, err
	}
	var rows []fact
	if err := json.Unmarshal([]byte(raw), &rows); err != nil {
		return nil, err
	}
	return rows, nil
}

func (m *Module) load(c *gin.Context, role, period string, now time.Time) (dataSet, error) {
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	db := m.db(ctx)
	tables := sourceList(role)
	inspectTables := append(append([]string{}, tables...), "sys_users", "sys_depts", "tgt_sales_product_lines", "sys_upstream_vendors", "sal_project_attachments", "sal_project_analyses", "wf_instances", "wf_approval_logs", "op_renewal_projects")
	var columns []struct{ TableName, ColumnName string }
	err := db.Raw(`SELECT table_name,column_name FROM information_schema.columns
 WHERE table_schema=current_schema() AND table_name IN ?`, inspectTables).Scan(&columns).Error
	if err != nil {
		return nil, err
	}
	schema := map[string]map[string]bool{}
	for _, col := range columns {
		if schema[col.TableName] == nil {
			schema[col.TableName] = map[string]bool{}
		}
		schema[col.TableName][col.ColumnName] = true
	}
	userDir := loadUserDirectory(db, schema)
	commerce := m.deps.Features == nil || m.deps.Features.IsEnabled(ctx, "commerce.salesContract")
	start := periodStart(now, period)
	end := start.AddDate(0, map[string]int{"year": 12, "month": 1, "quarter": 3}[period], 0)
	startStr, endStr := start.Format(time.DateOnly), end.Format(time.DateOnly)
	data := dataSet{"renewalReminders": {}}

	var visibleContracts, visibleCustomers *gorm.DB
	for _, table := range tables {
		cols := schema[table]
		data[table] = []fact{}
		switch table {
		case "com_purchase_orders":
			if rbac.MenuDenied(m.deps.Perm, u, "commerce", "com-contracts", "purchaseContractsOverview") {
				continue
			}
		case "syn_daily_reports":
			if rbac.MenuDenied(m.deps.Perm, u, "syn-portals", "workReportDashboard") {
				continue
			}
		case "syn_expense_accounts":
			if rbac.MenuDenied(m.deps.Perm, u, "syn-daily", "lx_expense_account") {
				continue
			}
		case "syn_business_trainings":
			if rbac.MenuDenied(m.deps.Perm, u, "syn-daily", "lx_business_cultivate") {
				continue
			}
		}
		if m.deps.Features != nil {
			feature := map[string]string{
				"sal_projects": "sales.projects", "crm_customers": "basics.customer",
				"com_purchase_orders": "commerce.purchase", "srv_msp_synced_tickets": "integration.msp",
				"srv_tickets_400": "consign.ticket400", "del_pmp_orders": "consign.pmpDelivery",
				"del_customer_reviews": "consign.pmpDelivery", "syn_expense_accounts": "synergy.expense",
				"syn_business_trainings": "synergy.expense", "syn_daily_reports": "synergy.dailyReport",
			}[table]
			if table == "srv_msp_synced_tickets" && !m.deps.Features.IsEnabled(ctx, "consign.ticket400") {
				continue
			}
			if feature != "" && !m.deps.Features.IsEnabled(ctx, feature) {
				continue
			}
		}
		if cols == nil || (!commerce && table == "com_sales_contracts") || (role == "portal" && table == "sal_projects" && commerce && schema["com_sales_contracts"] != nil) {
			continue
		}
		fields := []string{}
		// 采购状态环按下单周期，欠款按实际付款日统计。金额仅在数据库按日汇总。
		payable := table == "com_purchase_orders" && cols["due_date"] && cols["paid_amount"] && cols["total_amount"] && cols["status"]
		seenField := map[string]bool{}
		for _, key := range strings.Fields(commonFields + " " + sources[table]) {
			if payable && (key == "paid_amount" || key == "total_amount" || key == "amount") {
				continue
			}
			if cols[key] && !seenField[key] {
				seenField[key] = true
				parts := strings.Split(key, "_")
				for i := 1; i < len(parts); i++ {
					parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
				}
				fields = append(fields, key+` AS "`+strings.Join(parts, "")+`"`)
			}
		}
		if len(fields) == 0 {
			continue
		}

		var newProjects, payableOrders *gorm.DB
		buildBaseQuery := func() (*gorm.DB, bool) {
			q := db.Table(table)
			owner := firstColumn(cols, "owner_id", "sales_owner_id", "tech_lead_id", "assignee_id", "engineer_id", "owner", "sales_owner", "engineer", "engineer_name")
			if table != "tgt_quarter_ratios" {
				// 关联子表（如采购单、交付评价）无独立 owner_id 时按父表记录关联过滤。
				var parent, foreignKey string
				switch table {
				case "com_purchase_orders":
					parent, foreignKey = "com_sales_contracts", "contract_id"
				case "del_customer_reviews":
					parent, foreignKey = "del_pmp_orders", "order_id"
				case "srv_tickets_400", "srv_msp_synced_tickets":
					parent, foreignKey = "crm_customers", "customer_id"
				}
				if role == "aftersales" && parent == "crm_customers" && visibleCustomers != nil && cols[foreignKey] {
					q = q.Where("customer_id IN (?)", visibleCustomers)
				} else if table == "com_purchase_orders" && visibleContracts != nil && cols["contract_id"] {
					// 采购单按自己的日期统计，销售合同仅限定归属和可见范围。
					q = q.Where("contract_id IN (?)", visibleContracts)
				} else if parent != "" {
					// Never widen an empty parent result into an unfiltered child query.
					ids := make([]string, 0, len(data[parent]))
					for _, row := range data[parent] {
						if id := row.text("id"); id != "" {
							ids = append(ids, id)
						}
					}
					if len(ids) == 0 || !cols[foreignKey] {
						return nil, false
					}
					q = q.Where(foreignKey+" IN ?", ids)
				} else {
					if owner == "" && !u.IsAdmin {
						return nil, false
					}
					if owner != "" {
						q = m.scopeFacts(q, u, cols, owner)
					}
				}

				if table == "crm_customers" && role == "aftersales" && cols["id"] {
					visibleCustomers = q.Session(&gorm.Session{}).Select("id")
				}
				if filter := c.Query("owner"); filter != "" && filter != "全部可见" {
					// 售后按工单实际处理人统计，客户只决定当前账号可见的范围。
					if role == "aftersales" && parent == "crm_customers" {
						agent := firstColumn(cols, "assignee_id", "engineer_id", "assignee_name", "engineer_name", "engineer")
						if agent == "" {
							return nil, false
						}
						q = q.Where(agent+" IN ?", resolveFilterTokens(filter, userDir))
					} else if parent == "" {
						names := []string{}
						added := map[string]bool{}
						addCol := func(k string) {
							if k != "" && cols[k] && !added[k] {
								added[k] = true
								names = append(names, k)
							}
						}
						for _, k := range []string{owner, "owner_name", "sales_owner", "engineer", "engineer_name", "assignee_id", "assignee_name", "tech_lead_id", "tech_lead_name"} {
							addCol(k)
						}
						if role == "presales" || table == "crm_customers" || role == "aftersales" {
							for _, k := range []string{"pre_sales_owner_id", "pre_sales_owner", "after_sales_owner_id", "after_sales_owner", "delivery_owner_id"} {
								addCol(k)
							}
						}
						if len(names) == 0 {
							return nil, false
						}
						tokens := resolveFilterTokens(filter, userDir)
						conds := make([]string, 0, len(names))
						args := make([]any, 0, len(names))
						for _, colName := range names {
							conds = append(conds, colName+" IN ?")
							args = append(args, tokens)
						}
						q = q.Where("("+strings.Join(conds, " OR ")+")", args...)
					}
				}
			}

			if table == "com_sales_contracts" && role == "business" && cols["id"] {
				visibleContracts = q.Session(&gorm.Session{}).Select("id")
			}
			if cols["year"] {
				q = q.Where("year=?", now.Year())
			}

			if role == "sales" && table == "sal_projects" && cols["created_at"] && cols["owner_id"] && cols["expected_amount"] {
				// 立项按创建时间统计，不受预计签约时间影响。
				newProjects = q.Session(&gorm.Session{}).Where("created_at>=? AND created_at<?", start, end)
			}
			// 周期日期过滤：同时兼容测试表(date/sign_date)与真实迁移表(sealed_at/created_at/due_date)
			switch table {
			case "com_sales_contracts":
				if role != "business" && cols["status"] {
					signed := "status IN ('已签约','已生效','履约中','已完成')"
					if cols["sealed"] {
						signed = "(" + signed + " OR sealed)"
					}
					q = q.Where(signed)
				}
				if date := firstColumn(cols, "sign_date", "date"); date != "" {
					q = q.Where(date+">=? AND "+date+"<?", startStr, endStr)
				} else if cols["sealed_at"] || cols["created_at"] {
					tsExpr := "created_at"
					if cols["sealed_at"] && cols["created_at"] {
						tsExpr = "COALESCE(sealed_at, created_at)"
					} else if cols["sealed_at"] {
						tsExpr = "sealed_at"
					}
					dateExpr := "(" + tsExpr + " AT TIME ZONE 'Asia/Shanghai')::date"
					if role == "business" && cols["due_date"] {
						q = q.Where("(("+dateExpr+">=? AND "+dateExpr+"<?) OR (due_date IS NOT NULL AND due_date>=? AND due_date<?))", startStr, endStr, startStr, endStr)
					} else {
						q = q.Where(dateExpr+">=? AND "+dateExpr+"<?", startStr, endStr)
					}
				}
			case "com_purchase_orders":
				if payable {
					payableOrders = q.Session(&gorm.Session{}).Where("total_amount>paid_amount")
				}
				if date := firstColumn(cols, "order_date", "date"); date != "" {
					q = q.Where(date+">=? AND "+date+"<?", startStr, endStr)
				} else if cols["created_at"] {
					q = q.Where("created_at>=? AND created_at<?", start, end)
				}
			case "syn_daily_reports":
				if role == "aftersales" {
					month := periodStart(now, "month")
					q = q.Where("report_date>=? AND report_date<? AND status='已闭环'", month.Format(time.DateOnly), month.AddDate(0, 1, 0).Format(time.DateOnly))
				} else {
					q = q.Where("report_date>=? AND report_date<?", startStr, endStr)
				}
			case "srv_tickets_400", "srv_msp_synced_tickets", "del_pmp_orders":
				if table == "del_pmp_orders" && cols["order_type"] {
					q = q.Where("order_type='DELIVERY'")
				}
				if date := firstColumn(cols, "synced_at", "created_at"); date != "" {
					q = q.Where(date+">=? AND "+date+"<?", start, end)
				}
			case "sal_projects":
				if role == "portal" && cols["stage_entered_at"] {
					q = q.Where("stage_entered_at>=? AND stage_entered_at<?", start, end)
				} else if cols["expected_sign_date"] {
					if period == "year" && cols["created_at"] {
						q = q.Where("((expected_sign_date>=? AND expected_sign_date<?) OR ((created_at AT TIME ZONE 'Asia/Shanghai')::date>=? AND (created_at AT TIME ZONE 'Asia/Shanghai')::date<?))", startStr, endStr, startStr, endStr)
					} else if cols["created_at"] {
						q = q.Where("((expected_sign_date>=? AND expected_sign_date<?) OR (expected_sign_date IS NULL AND (created_at AT TIME ZONE 'Asia/Shanghai')::date>=? AND (created_at AT TIME ZONE 'Asia/Shanghai')::date<?))", startStr, endStr, startStr, endStr)
					} else {
						q = q.Where("expected_sign_date>=? AND expected_sign_date<?", startStr, endStr)
					}
				}
			default:
				if date := firstColumn(cols, "report_date", "expected_sign_date", "sign_date", "order_date", "date"); date != "" {
					q = q.Where(date+">=? AND "+date+"<?", startStr, endStr)
				}
			}

			if cols["id"] {
				q = q.Order("id")
			}
			return q, true
		}

		q, ok := buildBaseQuery()
		if !ok {
			continue
		}
		rows, err := queryFactRows(db, q, fields)
		if err != nil {
			return nil, err
		}
		data[table] = rows
		if payableOrders != nil {
			data["payableAlerts"], err = payableBalances(db, payableOrders, now, m.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount"), schema["wf_instances"] != nil)
			if err != nil {
				return nil, err
			}
		}
		if newProjects != nil {
			projectFields := []string{`owner_id AS "ownerId"`, `expected_amount AS "expectedAmount"`}
			if cols["owner_name"] {
				projectFields = append(projectFields, `owner_name AS "ownerName"`)
			}
			data["newProjects"], err = queryFactRows(db, newProjects, projectFields)
			if err != nil {
				return nil, err
			}
		}
	}

	// 补齐关联展示信息，保证真实迁移表（006/007/008/010/011/012/014）与页面口径完全一致。
	if err := enrichLoadedData(db, schema, userDir, data, now); err != nil {
		return nil, err
	}
	if role == "business" && schema["wf_instances"] != nil && schema["wf_approval_logs"] != nil {
		if err := contractReviewStats(db, data["com_sales_contracts"]); err != nil {
			return nil, err
		}
	}
	if role == "portal" && schema["op_renewal_projects"] != nil && m.deps.Features != nil &&
		m.deps.Features.IsEnabled(ctx, "operation.renewal") && m.deps.Perm.HasAction(ctx, u, "operation.renewal", "view") {
		q := m.owned(db.Table("op_renewal_projects"), u, "owner_id", "dept_id").Where("owner_id=? AND stage='待跟进'", u.ID).Order("service_end,id")
		data["renewalReminders"], err = queryFactRows(db, q, []string{"id", `renewal_no AS "renewalNo"`, `customer_name AS "customerName"`, `vendor_brand AS "vendorBrand"`, `service_end AS "serviceEnd"`})
		if err != nil {
			return nil, err
		}
	}

	if (role == "sales" || role == "portal") && (!commerce || schema["com_sales_contracts"] == nil) {
		data["projectFallback"] = data["sal_projects"]
		for _, p := range data["sal_projects"] {
			if p.signed() {
				if t, ok := parseFlexibleTime(p.text("stageEnteredAt")); ok && (t.Before(start) || !t.Before(end)) {
					continue
				}
				data["com_sales_contracts"] = append(data["com_sales_contracts"], fact{
					"ownerId": p.owner(),
					"amount":  p.num("expectedAmount"),
					"brand":   p.text("brand"),
					"date":    p.text("stageEnteredAt", "expectedSignDate"),
				})
			}
		}
	}
	if role == "portal" {
		if err := markStrategic(db, schema, data); err != nil {
			return nil, err
		}
	}
	return data, nil
}

func enrichLoadedData(db *gorm.DB, schema map[string]map[string]bool, userDir map[string]userDirectoryEntry, data dataSet, now time.Time) error {
	// 1. 补齐 tgt_sales_targets 的姓名与部门（014 仅存 owner_id）
	for _, t := range data["tgt_sales_targets"] {
		if entry, ok := userDir[t.text("ownerId")]; ok {
			if t.text("ownerName") == "" && entry.Name != "" {
				t["ownerName"] = entry.Name
			}
			if t.text("deptId") == "" && entry.DeptID != "" {
				t["deptId"] = entry.DeptID
			}
			if t.text("deptName") == "" && entry.DeptName != "" {
				t["deptName"] = entry.DeptName
			}
		}
	}

	// 2. 补齐 sal_projects 展示字段、阶段名称、耗时、品牌、技术认可与方案归档状态
	proposalFiles := map[string]string{}
	techChecked := map[string]bool{}
	if len(data["sal_projects"]) > 0 {
		projCols := schema["sal_projects"]
		ids := make([]string, 0, len(data["sal_projects"]))
		for _, p := range data["sal_projects"] {
			ids = append(ids, p.text("id"))
		}
		if schema["sal_project_attachments"] != nil && (projCols == nil || !projCols["has_proposal_file"]) {
			var attRows []struct {
				ProjectID string
				FileName  string
			}
			if err := db.Raw(`SELECT DISTINCT ON (project_id) project_id, file_name FROM sal_project_attachments WHERE project_id IN ? AND file_name ~* '(方案|proposal)' ORDER BY project_id, uploaded_at DESC,id`, ids).Scan(&attRows).Error; err != nil {
				return err
			}
			for _, a := range attRows {
				proposalFiles[a.ProjectID] = a.FileName
			}
		}
		if schema["sal_project_analyses"] != nil && (projCols == nil || !projCols["tech_approved"]) {
			var cpRows []struct{ ProjectID string }
			if err := db.Raw(`SELECT project_id FROM sal_project_analyses WHERE project_id IN ? AND elements_json @> '{"an-tech":{"achieved":true}}'`, ids).Scan(&cpRows).Error; err != nil {
				return err
			}
			for _, cp := range cpRows {
				techChecked[cp.ProjectID] = true
			}
		}
		hasTechCol := projCols != nil && projCols["tech_approved"]
		hasPropCol := projCols != nil && projCols["has_proposal_file"]
		for _, p := range data["sal_projects"] {
			pid := p.text("id")
			stage := p.stageName()
			if stage != "" {
				p["stage"] = stage
			}
			if p.text("code") == "" && p.text("projectNo") != "" {
				p["code"] = p.text("projectNo")
			}
			if p.text("projectStatus") == "" {
				p["projectStatus"] = p.projectState()
			}
			if p.text("brand") == "" {
				if brands, ok := p["vendorBrandsJson"].([]any); ok && len(brands) > 0 {
					if b, ok := brands[0].(string); ok && b != "" {
						p["brand"] = b
					}
				}
			}
			if p.text("salesOwner") == "" {
				if n := p.text("ownerName"); n != "" {
					p["salesOwner"] = n
				} else if entry, ok := userDir[p.text("ownerId")]; ok && entry.Name != "" {
					p["salesOwner"] = entry.Name
				}
			}
			if p.text("preSalesOwner") == "" {
				if entry, ok := userDir[p.text("preSalesOwnerId")]; ok && entry.Name != "" {
					p["preSalesOwner"] = entry.Name
				}
			}
			if p.text("operationMode") == "" {
				if p.flag("isIronTriangle") {
					p["operationMode"] = "ironTriangle"
				} else {
					p["operationMode"] = "standard"
				}
			}
			if p["stageStayDays"] == nil {
				if t, ok := parseFlexibleTime(p.text("stageEnteredAt")); ok {
					d := math.Floor(now.Sub(t).Hours() / 24)
					if d < 0 {
						d = 0
					}
					p["stageStayDays"] = d
				}
			}
			if p["stagnantDays"] == nil {
				if p["stageStayDays"] != nil {
					p["stagnantDays"] = p.num("stageStayDays")
				}
			}
			if p.text("followMode") == "" {
				switch {
				case p.text("winStatus") == "必签" || p.flag("isKeyProject"):
					p["followMode"] = "主导项目"
				case p.text("winStatus") == "可控":
					p["followMode"] = "选型报价"
				default:
					p["followMode"] = "配合跟进"
				}
			}
			if !hasTechCol && p["techApproved"] == nil {
				p["techApproved"] = techChecked[pid]
			}
			if !hasPropCol && p["hasProposalFile"] == nil {
				if fn, ok := proposalFiles[pid]; ok {
					p["hasProposalFile"] = true
					p["proposalFileName"] = fn
				}
			}
		}
	}

	// 采购单沿用合同归属，供应商付款日不能借用客户回款日。
	if len(data["com_purchase_orders"]) > 0 && len(data["com_sales_contracts"]) > 0 {
		scByID := map[string]fact{}
		for _, sc := range data["com_sales_contracts"] {
			if id := sc.text("id"); id != "" {
				scByID[id] = sc
			}
		}
		for _, po := range data["com_purchase_orders"] {
			if sc, ok := scByID[po.text("contractId")]; ok {

				if po.text("ownerId") == "" && sc.text("ownerId") != "" {
					po["ownerId"] = sc.text("ownerId")
				}
				if po.text("ownerName") == "" && sc.text("ownerName") != "" {
					po["ownerName"] = sc.text("ownerName")
				}
			}
		}
	}

	// 4. 补齐 crm_customers 的最近拜访、未跟进天数、商机数、年产值、MSP 与满意度
	if len(data["crm_customers"]) > 0 {
		projByCustID := map[string]int{}
		projByCustName := map[string]int{}
		for _, p := range data["sal_projects"] {
			if cid := p.text("customerId"); cid != "" {
				projByCustID[cid]++
			}
			if cname := p.text("customerName"); cname != "" && p.text("customerId") == "" {
				projByCustName[cname]++
			}
		}
		mspCustomers := map[string]bool{}
		for _, m := range data["srv_msp_synced_tickets"] {
			if cid := m.text("customerId"); cid != "" {
				mspCustomers[cid] = true
			}
		}
		reviewAvgByCust := map[string]float64{}
		if len(data["del_customer_reviews"]) > 0 && len(data["del_pmp_orders"]) > 0 {
			orderCust := map[string]string{}
			for _, d := range data["del_pmp_orders"] {
				orderCust[d.text("id")] = d.text("customerId")
			}
			sumMap, cntMap := map[string]float64{}, map[string]int{}
			for _, rv := range data["del_customer_reviews"] {
				if cid := orderCust[rv.text("orderId")]; cid != "" && rv.num("avgScore") > 0 {
					sumMap[cid] += rv.num("avgScore")
					cntMap[cid]++
				}
			}
			for cid, s := range sumMap {
				reviewAvgByCust[cid] = math.Round(s*10/float64(cntMap[cid])) / 10
			}
		}
		for _, c := range data["crm_customers"] {
			cid := c.text("id")
			if c.text("industry1") == "" && c.text("industry") != "" {
				c["industry1"] = c.text("industry")
			}
			if c.text("salesOwner") == "" {
				if n := c.text("ownerName"); n != "" {
					c["salesOwner"] = n
				} else if entry, ok := userDir[c.text("ownerId")]; ok && entry.Name != "" {
					c["salesOwner"] = entry.Name
				}
			}
			if c.text("preSalesOwner") == "" {
				if entry, ok := userDir[c.text("preSalesOwnerId")]; ok && entry.Name != "" {
					c["preSalesOwner"] = entry.Name
				}
			}
			if c.text("afterSalesOwner") == "" {
				if entry, ok := userDir[c.text("deliveryOwnerId")]; ok && entry.Name != "" {
					c["afterSalesOwner"] = entry.Name
				}
			}
			if c["totalAmount"] == nil && c["outputY1"] != nil {
				c["totalAmount"] = c.num("outputY1")
			}
			if c["projectCount"] == nil {
				cnt := projByCustID[cid]
				if cid == "" {
					cnt = projByCustName[c.text("name")]
				}

				c["projectCount"] = float64(cnt)
			}
			lastStr := c.text("lastVisitAt", "lastFollowAt")
			if c.text("lastVisitAt") == "" {
				if t, ok := parseFlexibleTime(lastStr); ok {
					c["lastVisitAt"] = t.In(china).Format(time.DateOnly)
				} else {
					c["lastVisitAt"] = "待跟进"
				}
			}
			if c["unfollowedDays"] == nil {
				if t, ok := parseFlexibleTime(lastStr); ok {
					days := math.Floor(now.Sub(t).Hours() / 24)
					if days < 0 {
						days = 0
					}
					c["unfollowedDays"] = days
				} else {
					c["unfollowedDays"] = 0.0
				}
			}
			if c["isMspClient"] == nil {
				c["isMspClient"] = mspCustomers[cid] || c.text("mspTenantCode") != ""
			}
			if c["satisfaction"] == nil {
				if avg, ok := reviewAvgByCust[cid]; ok {
					c["satisfaction"] = avg
				} else {
					c["satisfaction"] = 0.0
				}
			}
		}
	}
	return nil
}

func (m *Module) scopeFacts(q *gorm.DB, u *shared.AuthUser, cols map[string]bool, owner string) *gorm.DB {
	col := func(names ...string) string {
		if s := firstColumn(cols, names...); s != "" {
			return s
		}
		return owner
	}
	return m.deps.Perm.ApplyDataScope(q, u, shared.ScopeColumns{
		OwnerCol:       owner,
		DeptCol:        col("dept_id"),
		SalesCol:       col("sales_owner_id", "sales_owner", "owner_id"),
		PreSalesCol:    col("pre_sales_owner_id", "pre_sales_owner", "tech_lead_id"),
		AfterSalesCol:  col("after_sales_owner_id", "after_sales_owner", "delivery_owner_id", "tech_lead_id"),
		CollabArrayCol: col("collaborators"),
	})
}

type rank struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Subtitle string  `json:"subtitle"`
	Actual   float64 `json:"actualWan"`
	Target   float64 `json:"targetWan"`
	Value    float64 `json:"value"`
}

func ranks(groups map[string]*rank) ([]rank, float64) {
	rows := make([]rank, 0, len(groups))
	sum := 0.0
	for _, r := range groups {
		r.Actual = round1(r.Actual)
		r.Target = round1(r.Target)
		r.Value = rate(r.Actual, r.Target)
		r.Subtitle = fmt.Sprintf("¥%.0f万 / %.0f万", r.Actual, r.Target)
		sum += r.Value
		rows = append(rows, *r)
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Value == rows[j].Value {
			return rows[i].ID < rows[j].ID
		}
		return rows[i].Value > rows[j].Value
	})
	if len(rows) == 0 {
		return rows, 0
	}
	return rows, round1(sum / float64(len(rows)))
}

func portalStats(data dataSet, period string, now time.Time) gin.H {
	weight := 1.0
	if period == "quarter" {
		quarter := int(now.Month()-1) / 3
		weight = []float64{.15, .15, .30, .40}[quarter]
		if ratios := data["tgt_quarter_ratios"]; len(ratios) > 0 {
			weight = ratios[0].num(fmt.Sprintf("q%d", quarter+1)) / 100
		}

	}
	var signed, strategic, received, direct, target, strategicTarget float64
	// 按签约日期分六段累计。
	var trend [6][4]float64
	start := periodStart(now, period)
	end := start.AddDate(1, 0, 0)
	if period == "quarter" {
		end = start.AddDate(0, 3, 0)
	}
	amounts := map[string]float64{}
	for _, c := range data["com_sales_contracts"] {
		a := c.amount() / 10000
		amounts[c.owner()] += a
		direct += a
		signed += a
		s := 0.0
		if isStrategicBrand(c) {
			s = a
		}
		paid := c.num("receivedAmount") / 10000
		if c["receivedAmount"] == nil {
			paid = a * c.progress() / 100
		}
		strategic += s
		received += paid
		slot := 5
		if t, ok := parseFlexibleTime(c.text("signDate", "sealedAt", "date", "createdAt")); ok {
			tCN := t.In(china)
			if !tCN.Before(start) && tCN.Before(end) {
				slot = int(tCN.Sub(start) * 6 / end.Sub(start))
				if slot < 0 {
					slot = 0
				} else if slot > 5 {
					slot = 5
				}
			}
		}
		for j := slot; j < 6; j++ {
			trend[j][0] += a
			trend[j][1] += s
			trend[j][2] += paid
			trend[j][3] += a
		}
	}
	people, teams := map[string]*rank{}, map[string]*rank{}
	for _, t := range data["tgt_sales_targets"] {
		id, name := t.owner(), t.text("ownerName", "owner", "salesOwner", "ownerId")
		deptRaw := t.text("deptName", "dept", "deptId")
		dept := strings.Split(deptRaw, "（")[0]
		if dept == "" {
			dept = "销售团队"
		}
		k := t.text("deptId")
		if k == "" {
			k = dept
		}
		goal := (t.num("productTargetWan") + t.num("renewTargetWan")) * weight
		target += goal
		strategicTarget += t.num("strategicTargetWan") * weight
		if teams[k] == nil {
			teams[k] = &rank{ID: "dept-" + k, Name: dept}
		}
		if people[id] == nil {
			a := amounts[id]
			if name != id {
				a += amounts[name]
			}
			people[id] = &rank{ID: "emp-" + id, Name: name, Actual: a}
			teams[k].Actual += a
		}
		people[id].Target += goal
		teams[k].Target += goal
	}
	personal, pm := ranks(people)
	team, tm := ranks(teams)
	metrics := []gin.H{}
	_, fallback := data["projectFallback"]
	trend[5] = [4]float64{signed, strategic, received, direct}
	for i, pair := range [][2]float64{{signed, target}, {strategic, strategicTarget}, {received, direct}} {
		title := []string{"销售目标完成率", "战略产品完成率", "公司回款完成率"}[i]
		if period == "quarter" {
			title = []string{"本季销售完成率", "本季战略产品率", "本季回款完成率"}[i]
		}
		spark := make([]float64, 6)
		for j, point := range trend {
			denom := pair[1]
			if i == 2 {
				denom = point[3]
			}
			spark[j] = rate(point[i], denom)
		}
		to := []string{"/application/analysis/salesBoardQuarterlyStatistics", "/application/analysis/strategicProductsStatistics", "/application/commerce/contractsOverview"}[i]
		if i == 2 && fallback {
			to = "/application/sales/projectManage"
		}
		metrics = append(metrics, gin.H{
			"key":       []string{"sales", "strategic", "collection"}[i],
			"title":     title,
			"actualWan": round1(pair[0]),
			"targetWan": round1(pair[1]),
			"rate":      rate(pair[0], pair[1]),
			"hasTarget": pair[1] > 0,
			"sparkline": spark,
			"to":        to,
		})
	}
	return gin.H{
		"period":               period,
		"metrics":              metrics,
		"salesRate":            metrics[0]["rate"],
		"strategicRate":        metrics[1]["rate"],
		"collectRate":          metrics[2]["rate"],
		"degradedFromProjects": fallback,
		"personalRankings":     personal,
		"teamRankings":         team,
		"personalMean":         pm,
		"teamMean":             tm,
	}
}

func (m *Module) overview(c *gin.Context) {
	period := c.DefaultQuery("period", "year")
	if period != "year" && period != "quarter" {
		finish(c, nil, errInvalid)
		return
	}
	now := nowCN()
	data, err := m.load(c, "portal", period, now)
	if err != nil {
		finish(c, nil, err)
		return
	}
	out := portalStats(data, period, now)
	out["renewalReminders"] = data["renewalReminders"]
	if rbac.MenuDenied(m.deps.Perm, shared.CurrentUser(c), "syn-daily", "lx_info_release") {
		out["articles"] = []Article{}
	} else {
		out["articles"], err = m.articles(c, true)
	}
	if err == nil {
		var todo, unread int64
		todo, unread, err = workflow.InboxCounts(m.db(c.Request.Context()), shared.CurrentUser(c))
		out["todoCount"], out["unreadCount"] = todo, unread
	}
	finish(c, out, err)
}

func funnel(projects []fact) ([]gin.H, float64) {
	rows := []gin.H{}
	weighted := 0.0
	for i, stage := range []string{"需求挖掘", "方案评估", "项目立项", "采购准备", "采购执行", "项目中标", "合同签约"} {
		win := []float64{20, 30, 50, 60, 70, 90, 100}[i]
		count, amount := 0, 0.0
		for _, p := range projects {
			if p.stageName() == stage && p.projectState() != "丢单" {
				count++
				amount += p.num("expectedAmount")
			}
		}
		wan := math.Round(amount/100) / 100
		forecast := math.Round(wan*win) / 100
		weighted += forecast
		rows = append(rows, gin.H{"stage": stage, "winRate": win, "count": count, "amountWan": wan, "weightedAmountWan": forecast})
	}
	return rows, math.Round(weighted*100) / 100
}

func salesStats(data dataSet) gin.H {
	overdue, key, following := []fact{}, []fact{}, []fact{}
	var lead, quote, withOpp, withRev, stale, visits, calls, done, open, late int
	var amount, goal, contracts, cost float64
	for _, p := range data["newProjects"] {
		amount += p.num("expectedAmount")
	}
	for _, p := range data["sal_projects"] {
		switch p.text("followMode") {
		case "主导项目":
			lead++
		case "选型报价":
			quote++
		}
		if p.projectState() != "跟单中" {
			continue
		}
		following = append(following, p)
		if p.num("stagnantDays") > 15 {
			overdue = append(overdue, p)
		}
		if w := p.text("winStatus"); w == "必签" || w == "可控" {
			key = append(key, p)
		}
	}
	sort.SliceStable(overdue, func(i, j int) bool { return overdue[i].num("stagnantDays") > overdue[j].num("stagnantDays") })
	sort.SliceStable(key, func(i, j int) bool { return key[i].num("expectedAmount") > key[j].num("expectedAmount") })
	if len(key) == 0 {
		key = following
	}
	for _, c := range data["crm_customers"] {
		if c.num("projectCount") > 0 {
			withOpp++
		}
		if c.num("totalAmount") > 0 || c.num("outputY1") > 0 {
			withRev++
		}
		if c.num("unfollowedDays") > 15 {
			stale++
		}
	}
	for _, r := range data["syn_daily_reports"] {
		if !r.done() {
			continue
		}
		done++
		switch r.text("workMode") {
		case "现场上门", "驻场实施":
			visits++
		case "远程电话", "电话沟通", "远程会议":
			calls++
		}

	}
	for _, r := range data["srv_tickets_400"] {
		if !r.done() {
			open++
			if (r["progress"] != nil && r.num("progress") < 50) || r.text("status") == "待受理" {
				late++
			}
		}
	}
	for _, r := range data["tgt_sales_targets"] {
		goal += r.num("productTargetWan") + r.num("renewTargetWan")
	}
	for _, r := range data["com_sales_contracts"] {
		contracts += r.amount() / 10000
	}
	for _, r := range data["syn_expense_accounts"] {
		cost += r.amount() / 10000
	}
	n := len(data["sal_projects"])
	leadPct := math.Round(pct(lead, n))
	quotePct := math.Round(pct(quote, n))
	coopPct := 0.0
	if n > 0 {
		coopPct = math.Max(0, 100-leadPct-quotePct)
	}
	return gin.H{
		"overdueProjectList":   overdue,
		"overdueProjects":      len(overdue),
		"keyFollowingProjects": key,
		"overdueCustomers":     stale,
		"activeCustWithOpp":    withOpp,
		"activeCustWithRev":    withRev,
		"leadModePct":          leadPct,
		"quoteModePct":         quotePct,
		"coopModePct":          coopPct,
		"onsiteVisits":         visits,
		"remoteCalls":          calls,
		"newProjWan":           math.Round(amount / 10000),
		"targetAchievePct":     math.Min(100, math.Round(rate(contracts, goal))),
		"custConvPct":          math.Min(100, math.Round(pct(withRev, withOpp))),
		"expenseRatioPct":      rate(cost, contracts),
		"totalExpenseWan":      round1(cost),
		"trainingCount":        len(data["syn_business_trainings"]),
		"todayPlanCount":       len(data["syn_daily_reports"]),
		"todayDoneCount":       done,
		"openTicketCount":      open,
		"overdueTicketCount":   late,
	}
}

func presales(data dataSet, now time.Time) gin.H {
	var signed, tech, proposal, fast, mid, slow int
	var totalAmt, signedAmt float64
	following := []fact{}
	type trackerRow struct {
		rank int
		item gin.H
	}
	rawTracker := []trackerRow{}
	for _, p := range data["sal_projects"] {
		a := p.num("expectedAmount")
		totalAmt += a
		if p.signed() {
			signed++
			signedAmt += a
		} else if p.projectState() == "跟单中" {
			following = append(following, p)
		}
		if p.flag("techApproved") {
			tech++
		}
		if p.flag("hasProposalFile") {
			proposal++
		}
		days := p.num("stageStayDays")
		if p["stageStayDays"] == nil {
			t, ok := parseFlexibleTime(p.text("stageEnteredAt"))
			if !ok || t.After(now) {
				continue
			}
			days = math.Floor(now.Sub(t).Hours() / 24)
		}
		state, rankOrder := "emerald", 0
		switch {
		case days < 3:
			fast++
		case days <= 5:
			mid++
			state, rankOrder = "brand", 1
		default:
			slow++
			state, rankOrder = "amber", 2
		}
		detail := "方案推进中"
		if p.flag("techApproved") {
			detail = "技术已认可"
		}
		rawTracker = append(rawTracker, trackerRow{
			rank: rankOrder,
			item: gin.H{
				"id":     p["id"],
				"label":  p.text("name") + "（" + p.stageName() + "）",
				"status": state,
				"detail": fmt.Sprintf("耗时 %.0f 天 · %s", days, detail),
			},
		})
	}
	sort.SliceStable(rawTracker, func(i, j int) bool { return rawTracker[i].rank < rawTracker[j].rank })
	tracker := make([]gin.H, 0, len(rawTracker))
	for _, row := range rawTracker {
		tracker = append(tracker, row.item)
	}
	n, timed := len(data["sal_projects"]), fast+mid+slow
	lt3Pct := math.Round(pct(fast, timed))
	d3to5Pct := math.Round(pct(mid, timed))
	gt5Pct := 0.0
	if timed > 0 {
		gt5Pct = math.Max(0, 100-lt3Pct-d3to5Pct)
	}
	return gin.H{"presalesTrackerItems": tracker, "preSalesStats": gin.H{
		"totalCount": n, "following": following, "signedCount": signed, "winAmtRate": rate(signedAmt, totalAmt), "winCountRate": pct(signed, n),
		"techOkRate": pct(tech, n), "techOkCount": tech, "proposalCount": proposal, "trainingCount": len(data["syn_business_trainings"]),
		"signedAmtWan": round1(signedAmt / 10000), "totalAmtWan": round1(totalAmt / 10000), "lt3Cnt": fast, "d3to5Cnt": mid, "gt5Cnt": slow,
		"lt3Pct": lt3Pct, "d3to5Pct": d3to5Pct, "gt5Pct": gt5Pct, "slaPassRate": pct(fast+mid, timed)}}
}

func active(rows []fact) int {
	n := 0
	for _, r := range rows {
		if !r.done() {
			n++
		}
	}
	return n
}

func aftersales(data dataSet) gin.H {
	totals := map[string]float64{}
	counts := map[string]int{}
	for _, d := range data["del_pmp_orders"] {
		scores, _ := d["pmpReviewScores"].([]any)
		for _, v := range scores {
			s, _ := v.(map[string]any)
			label, _ := s["label"].(string)
			score, ok := s["score"].(float64)
			if ok {
				totals[label] += score
				counts[label]++
			}
		}
	}
	reviewFieldMap := []struct{ key, label string }{
		{"timeliness", "及时性"},
		{"recommendation", "推荐度"},
		{"problemSolving", "解决问题"},
		{"expertise", "专业技能"},
		{"attitude", "服务态度"},
	}
	for _, rv := range data["del_customer_reviews"] {
		for _, pair := range reviewFieldMap {
			if score, ok := rv[pair.key].(float64); ok && score > 0 {
				totals[pair.label] += score
				counts[pair.label]++
			}
		}
	}
	scores := []gin.H{}
	sum := 0.0
	for _, label := range []string{"及时性", "推荐度", "解决问题", "专业技能", "服务态度"} {
		score := 0.0
		if counts[label] > 0 {
			score = math.Round(totals[label]*100/float64(counts[label])) / 100
		}
		scores = append(scores, gin.H{"label": label, "score": score})
		sum += score
	}
	activeDel := active(data["del_pmp_orders"])
	totalDel := len(data["del_pmp_orders"])
	doneDel := totalDel - activeDel
	active400 := active(data["srv_tickets_400"])
	mspTotal := len(data["srv_msp_synced_tickets"])
	activeMsp := active(data["srv_msp_synced_tickets"])
	totalTickets := len(data["srv_tickets_400"]) + mspTotal
	slaOk := 0
	for _, ticket := range data["srv_tickets_400"] {
		// Match the client progress mapping: 执行 50%, 复核 75%, 完成 100%.
		status := ticket.text("status")
		if ticket.done() || ticket.num("progress") >= 50 || status == "处理中" || status == "待客户确认" {
			slaOk++
		}
	}
	for _, t := range data["srv_msp_synced_tickets"] {
		if t.text("status") != "待响应" {
			slaOk++
		}
	}
	onsiteLoad := 0
	for _, r := range data["syn_daily_reports"] {
		if mode := r.text("workMode"); mode == "现场上门" || mode == "驻场实施" {
			onsiteLoad++
		}
	}
	return gin.H{
		"afterSalesScores":   scores,
		"avgAfterSalesScore": math.Round(sum*20) / 100,
		"activeDeliveries":   activeDel,
		"doneDeliveries":     doneDel,
		"deliveryTotal":      totalDel,
		"deliveryDonePct":    math.Round(pct(doneDel, totalDel)),
		"active400":          active400,
		"activeMsp":          activeMsp,
		"mspTotal":           mspTotal,
		"slaRate":            pct(slaOk, totalTickets),
		"onsiteLoadCount":    onsiteLoad,
		"scopedCustomers":    data["crm_customers"],
	}
}

// 只按已生效采购单的未付余额预警。历史单据可以没有审批实例，不拿入库、出库进度替代付款。
func payableBalances(db, q *gorm.DB, now time.Time, unmask, hasWorkflow bool) ([]fact, error) {
	q = q.Where("status IN ('待入库','部分入库','已入库','待出库','已出库','已完成')").
		Where("(due_date IS NULL OR due_date<=?)", now.AddDate(0, 0, 7).Format(time.DateOnly))
	if hasWorkflow {
		q = q.Where(`COALESCE((SELECT w.status='APPROVED' AND w.amount=com_purchase_orders.total_amount FROM wf_instances w
            WHERE w.related_biz_type='purchaseContract' AND w.template_code='wf_purchase_contract'
              AND w.related_biz_id=com_purchase_orders.id ORDER BY w.created_at DESC,w.id DESC LIMIT 1),true)`)
	}
	fields := []string{`due_date AS "dueDate"`, `count(*) AS "orderCount"`}
	if unmask {
		fields = append(fields, `sum(total_amount-paid_amount) AS amount`)
	}
	return queryFactRows(db, q.Group("due_date"), fields)
}

func business(data dataSet, now time.Time) gin.H {
	sc, pc := data["com_sales_contracts"], data["com_purchase_orders"]
	donePurchase := 0
	for _, r := range pc {
		if r.done() || r.text("status") == "已出库" {
			donePurchase++
		}
	}
	pendingPurchase := len(pc) - donePurchase
	stats := gin.H{
		"pendingSales":    active(sc),
		"pendingPurchase": pendingPurchase,
		"pendingLoans":    active(data["com_loan_contracts"]),
		"salesTotal":      len(sc),
		"purchaseTotal":   len(pc),
		"donePurchase":    donePurchase,
	}
	today, limit := now.Format(time.DateOnly), now.AddDate(0, 0, 7).Format(time.DateOnly)
	var stages [6]int
	var quality [2]struct {
		count, accurate, timely, checked, timed int
		amount                                  float64
	}
	var total float64
	var synced int
	for _, r := range sc {
		amt := r.amount()
		total += amt
		if r.flag("erpSynced") {
			synced++
		}
		node := r.text("fulfillmentNode")
		p := r.progress()
		switch {
		case r.done() || node == "已完成":
			stages[0]++
		case node == "待核销":
			stages[1]++
		case node == "待交付":
			stages[2]++
		case node == "待出库":
			stages[3]++
		case node == "待采购" || node == "待入库":
			stages[4]++
		case node == "待审批":
			stages[5]++
		case p >= 70:
			stages[1]++
		case p >= 50:
			stages[2]++
		case p >= 30:
			stages[3]++
		case p > 10:
			stages[4]++
		default:
			stages[5]++
		}
		q := &quality[0]
		if r.text("businessType", "contractMode") == "过单" {
			q = &quality[1]
		}
		q.count++
		q.amount += amt
		if r["accurate"] != nil {
			q.checked++
			if r.flag("accurate") {
				q.accurate++
			}
		}
		if r["timely"] != nil {
			q.timed++
			if r.flag("timely") {
				q.timely++
			}
		}
	}
	selfPct := math.Round(pct(quality[0].count, len(sc)))
	passPct := 0.0
	if len(sc) > 0 {
		passPct = math.Max(0, 100-selfPct)
	}
	for i, k := range []string{"selfOwned", "passThrough"} {
		q := quality[i]
		stats[k+"Count"] = q.count
		stats[k+"Wan"] = round1(q.amount / 10000)
		if i == 0 {
			stats[k+"Pct"] = selfPct
		} else {
			stats[k+"Pct"] = passPct
		}
		stats[k+"AccuracyRate"] = pct(q.accurate, q.checked)
		stats[k+"TimelyRate"] = pct(q.timely, q.timed)
	}
	salesDonut := []gin.H{}
	for i, k := range []string{"doneSales", "waitPay", "waitInvoice", "waitDeliver", "waitProc", "waitApprove"} {
		stats[k] = stages[i]
		if stages[i] > 0 {
			salesDonut = append(salesDonut, gin.H{"name": []string{"已完成", "待收款核销", "待开票归档", "待出库交付", "待采购处理", "待审批启动"}[i], "value": stages[i]})
		}
	}
	stats["totalSalesAmtWan"] = round1(total / 10000)
	stats["erpSyncPct"] = pct(synced, len(sc))
	stats["closedRatePct"] = pct(stages[0], len(sc))
	bars := []gin.H{}
	alerts, aggregated := data["payableAlerts"]
	if !aggregated {
		alerts = pc
	}
	for i, rows := range [][]fact{sc, alerts} {
		prefix := []string{"ar", "ap"}[i]
		paid := []string{"receivedAmount", "paidAmount"}[i]
		var amounts [2]float64
		var counts [2]int
		unknown := 0
		for _, r := range rows {
			due := r.text("dueDate")
			if r.done() || r.text("status") == "待审批" || r.text("status") == "审批中" {
				continue
			}
			left := r.amount() - r.num(paid)
			count := 1
			if i == 1 && aggregated {
				count = int(r.num("orderCount"))
			} else if left <= 0 {
				continue
			}
			if len(due) < 10 || !validDate(due[:10]) {
				unknown += count
				continue
			}
			due = due[:10]
			if due > limit {
				continue
			}
			idx := 0
			if due < today {
				idx = 1
			}
			amounts[idx] += left
			counts[idx] += count
		}
		stats[prefix+"UndatedCnt"] = unknown
		for j, suffix := range []string{"DueSoon", "Overdue"} {
			k := prefix + suffix
			wan := round1(amounts[j] / 10000)
			if i == 1 {
				wan = math.Round(amounts[j]*100) / 1e6
			}
			stats[k+"Cnt"] = counts[j]
			stats[k+"Wan"] = wan
			bars = append(bars, gin.H{"key": k, "amountWan": wan, "count": counts[j]})
		}
		if i == 0 {
			stats["overdueCntPct"] = math.Round(pct(counts[1], len(sc)))
			stats["overdueAmtPct"] = math.Min(100, math.Round(rate(amounts[1], total)))
		}
	}
	purchaseDonut := []gin.H{}
	if donePurchase > 0 {
		purchaseDonut = append(purchaseDonut, gin.H{"name": "已完成", "value": donePurchase})
	}
	if pendingPurchase > 0 {
		purchaseDonut = append(purchaseDonut, gin.H{"name": "执行中", "value": pendingPurchase})
	}
	return gin.H{"bizStats": stats, "arApAlerts": bars, "salesDonutData": salesDonut, "purchaseDonutData": purchaseDonut}
}

func collectOwnerOptions(data dataSet) []string {
	seen := map[string]bool{}
	names := []string{}
	add := func(name string) {
		name = strings.TrimSpace(name)
		if name == "" || strings.HasPrefix(name, "user:") || seen[name] {
			return
		}
		seen[name] = true
		names = append(names, name)
	}
	for _, rows := range data {
		for _, r := range rows {
			add(r.text("ownerName", "salesOwner"))
			add(r.text("preSalesOwner"))
			add(r.text("afterSalesOwner"))
			add(r.text("techLeadName"))
			add(r.text("assigneeName"))
			add(r.text("engineerName"))
		}
	}
	sort.Strings(names)
	return names
}

func (m *Module) dashboard(c *gin.Context) {
	role, period := c.Param("role"), c.DefaultQuery("period", "year")
	page := map[string]string{"sales": "salesPersonalPortal", "presales": "preSalesPersonalPortal", "aftersales": "afterSalesPersonalPortal", "business": "businessPersonalBoard"}[role]
	if rbac.MenuDenied(m.deps.Perm, shared.CurrentUser(c), page) {
		finish(c, nil, errDenied)
		return
	}
	if sourceList(role) == nil || role == "portal" || (period != "year" && period != "quarter" && period != "month") {
		finish(c, nil, errInvalid)
		return
	}
	now := nowCN()
	data, err := m.load(c, role, period, now)
	if err != nil {
		finish(c, nil, err)
		return
	}
	var out gin.H
	switch role {
	case "sales":
		out = gin.H{"salesStats": salesStats(data)}
		out["onsiteRankings"] = activityRanks(data["syn_daily_reports"], "onsite")
		out["callRankings"] = activityRanks(data["syn_daily_reports"], "call")
		out["newProjectRankings"] = activityRanks(data["newProjects"], "new")
	case "presales":
		out = presales(data, now)
		out["proposalRankings"] = activityRanks(data["sal_projects"], "proposal")
	case "aftersales":
		out = aftersales(data)
	case "business":
		out = business(data, now)
		if !m.deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), "field", "unmaskAmount") {
			stats := out["bizStats"].(gin.H)
			stats["apDueSoonWan"], stats["apOverdueWan"] = nil, nil
			for _, bar := range out["arApAlerts"].([]gin.H) {
				if strings.HasPrefix(bar["key"].(string), "ap") {
					bar["amountWan"] = nil
				}
			}
		}
	}
	if role == "sales" || role == "presales" {
		out["funnelMetrics"], out["weightedForecastWan"] = funnel(data["sal_projects"])
	}
	out["role"], out["period"] = role, period
	out["owner"], out["syncedAt"] = c.DefaultQuery("owner", "全部可见"), now
	out["ownerOptions"] = collectOwnerOptions(data)
	summary := gin.H{}
	fields := out
	for _, key := range []string{"salesStats", "bizStats", "preSalesStats"} {
		if stats, ok := out[key].(gin.H); ok {
			fields = stats
		}
	}
	for k, v := range fields {
		switch v.(type) {
		case int, float64:
			summary[k] = v
		}
	}
	out["summary"] = summary
	out["projectCount"], out["salesContractCount"] = len(data["sal_projects"]), len(data["com_sales_contracts"])
	finish(c, out, nil)
}

// 商务审核以每份合同最近一次终审为准。准确率按一次通过计算，退回后通过仍计为返工。
func contractReviewStats(db *gorm.DB, contracts []fact) error {
	byID := map[string]fact{}
	ids := []string{}
	for _, c := range contracts {
		if id := c.text("id"); id != "" {
			byID[id] = c
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var rows []struct {
		ID               string
		Timely, Accurate bool
	}
	err := db.Raw(`SELECT DISTINCT ON (i.related_biz_id) i.related_biz_id AS id,
        i.updated_at<=i.sla_deadline AS timely,
        i.status='APPROVED' AND NOT EXISTS (
            SELECT 1 FROM wf_instances x JOIN wf_approval_logs l ON l.instance_id=x.id
            WHERE x.related_biz_type='salesContract' AND x.related_biz_id=i.related_biz_id AND l.action='reject'
        ) AS accurate
        FROM wf_instances i WHERE i.template_code='wf_sales_contract' AND i.related_biz_type='salesContract'
        AND i.related_biz_id IN ? AND i.status IN ('APPROVED','REJECTED')
        ORDER BY i.related_biz_id,i.updated_at DESC,i.id`, ids).Scan(&rows).Error
	if err != nil {
		return err
	}
	for _, r := range rows {
		byID[r.ID]["timely"] = r.Timely
		byID[r.ID]["accurate"] = r.Accurate
	}
	return nil
}

type activityRank struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}

func activityRanks(rows []fact, kind string) []activityRank {
	counts := map[string]*activityRank{}
	for _, r := range rows {
		id, name := r.owner(), r.text("ownerName", "salesOwner")
		switch kind {
		case "onsite", "call":
			if !r.done() {
				continue
			}
			mode := r.text("workMode")
			if kind == "onsite" && mode != "现场上门" || kind == "call" && mode != "远程电话" {
				continue
			}
		case "proposal":
			if !r.flag("hasProposalFile") {
				continue
			}
			id, name = r.text("preSalesOwnerId"), r.text("preSalesOwner")
		}
		if id == "" {
			continue
		}
		if counts[id] == nil {
			counts[id] = &activityRank{ID: id, Name: name}
		}
		counts[id].Count++
	}
	out := make([]activityRank, 0, len(counts))
	for _, row := range counts {
		out = append(out, *row)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count == out[j].Count {
			return out[i].ID < out[j].ID
		}
		return out[i].Count > out[j].Count
	})
	return out
}
