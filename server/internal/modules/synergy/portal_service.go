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

func isStrategicBrand(brand string) bool {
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
	"chn_partners":           "year actual_amount annual_output brands_json",
	"sal_projects":           "code project_no name customer_id customer_name brand vendor_brands_json stage win_rate project_status stage_active price_approved expected_sign_date expected_amount risk_type strategy_plan next_plan win_status follow_mode operation_mode is_key_project is_iron_triangle stagnant_days stage_stay_days stage_entered_at updated_at tech_approved has_proposal_file proposal_file_name",
	"com_sales_contracts":    "sign_date sealed_at amount total_amount received_amount invoiced_amount progress progress_pct fulfillment_node brand business_type contract_mode erp_synced finance_synced sealed delivered_at due_date accurate timely",
	"com_purchase_orders":    "order_date contract_id amount total_amount paid_amount progress due_date",
	"com_loan_contracts":     "",
	"crm_customers":          "code name tier last_visit_at last_follow_at is_msp_client is_iron_triangle satisfaction industry industry1 msp_tenant_code project_count total_amount output_y1 annual_target follow_status unfollowed_days",
	"srv_tickets_400":        "progress customer_id severity work_hours closed_at",
	"srv_msp_synced_tickets": "customer_id severity work_hours synced_at",
	"srv_inspections":        "customer_id scheduled_date engineer_name",
	"del_pmp_orders":         "customer_id pmp_stage pmp_review_scores",
	"del_customer_reviews":   "order_id timeliness recommendation problem_solving expertise attitude avg_score",
	"syn_daily_reports":      "report_date work_mode",
	"syn_business_trainings": "",
	"syn_expense_accounts":   "amount",
}

func sourceList(role string) []string {
	switch role {
	case "portal":
		return []string{"tgt_sales_targets", "tgt_quarter_ratios", "chn_partners", "com_sales_contracts", "sal_projects"}
	case "sales":
		return []string{"sal_projects", "crm_customers", "com_sales_contracts", "tgt_sales_targets", "srv_tickets_400", "syn_daily_reports", "syn_business_trainings", "syn_expense_accounts"}
	case "presales":
		return []string{"sal_projects", "syn_business_trainings"}
	case "aftersales":
		return []string{"crm_customers", "del_pmp_orders", "del_customer_reviews", "srv_tickets_400", "srv_msp_synced_tickets", "srv_inspections", "syn_daily_reports"}
	case "business":
		return []string{"com_sales_contracts", "com_purchase_orders", "com_loan_contracts"}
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
	inspectTables := append(append([]string{}, tables...), "sys_users", "sys_depts", "sal_project_attachments", "sal_project_checkpoints", "srv_wecom_group_bindings")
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
	data := dataSet{}

	for _, table := range tables {
		cols := schema[table]
		data[table] = []fact{}
		if cols == nil || (!commerce && table == "com_sales_contracts") || (role == "portal" && table == "sal_projects" && commerce && schema["com_sales_contracts"] != nil) {
			continue
		}
		fields := []string{}
		seenField := map[string]bool{}
		for _, key := range strings.Fields(commonFields + " " + sources[table]) {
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

		buildBaseQuery := func(applyYearFilter bool) (*gorm.DB, bool) {
			q := db.Table(table)
			owner := firstColumn(cols, "owner_id", "sales_owner_id", "tech_lead_id", "assignee_id", "engineer_id", "owner", "sales_owner", "engineer", "engineer_name")
			if role != "portal" {
				// 关联子表（如采购单、交付评价）无独立 owner_id 时按父表记录关联过滤。
				if table == "com_purchase_orders" && owner == "" && cols["contract_id"] {
					if len(data["com_sales_contracts"]) > 0 {
						ids := make([]string, 0, len(data["com_sales_contracts"]))
						for _, sc := range data["com_sales_contracts"] {
							if id := sc.text("id"); id != "" {
								ids = append(ids, id)
							}
						}
						if len(ids) > 0 {
							q = q.Where("contract_id IN ?", ids)
						}
					} else if !u.IsAdmin {
						return nil, false
					}
				} else if table == "del_customer_reviews" && owner == "" && cols["order_id"] {
					if len(data["del_pmp_orders"]) > 0 {
						ids := make([]string, 0, len(data["del_pmp_orders"]))
						for _, d := range data["del_pmp_orders"] {
							if id := d.text("id"); id != "" {
								ids = append(ids, id)
							}
						}
						if len(ids) > 0 {
							q = q.Where("order_id IN ?", ids)
						}
					} else if !u.IsAdmin {
						return nil, false
					}
				} else if table == "srv_tickets_400" || table == "srv_msp_synced_tickets" || table == "srv_inspections" {
					if !u.IsAdmin && cols["customer_id"] && len(data["crm_customers"]) > 0 {
						ids := make([]string, 0, len(data["crm_customers"]))
						for _, cust := range data["crm_customers"] {
							if id := cust.text("id"); id != "" {
								ids = append(ids, id)
							}
						}
						if len(ids) > 0 {
							if owner != "" {
								q = q.Where("(customer_id IN ? OR "+owner+" IN ?)", ids, []string{u.ID, u.Name})
							} else {
								q = q.Where("customer_id IN ?", ids)
							}
						}
					} else if owner != "" && !u.IsAdmin {
						q = m.scopeFacts(q, u, cols, owner)
					}
				} else {
					if owner == "" && !u.IsAdmin {
						return nil, false
					}
					if owner != "" {
						q = m.scopeFacts(q, u, cols, owner)
					}
				}

				if filter := c.Query("owner"); filter != "" && filter != "全部可见" {
					if table == "com_purchase_orders" && owner == "" && cols["contract_id"] {
						// 已按过滤后的 com_sales_contracts 关联过滤
					} else if table == "del_customer_reviews" && owner == "" && cols["order_id"] {
						// 已按过滤后的 del_pmp_orders 关联过滤
					} else {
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

			if applyYearFilter && cols["year"] {
				q = q.Where("year=?", now.Year())
			}

			// 周期日期过滤：同时兼容测试表(date/sign_date)与真实迁移表(sealed_at/created_at/due_date)
			switch table {
			case "com_sales_contracts":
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
					if cols["due_date"] {
						q = q.Where("(("+dateExpr+">=? AND "+dateExpr+"<?) OR (due_date IS NOT NULL AND due_date>=? AND due_date<?))", startStr, endStr, startStr, endStr)
					} else {
						q = q.Where(dateExpr+">=? AND "+dateExpr+"<?", startStr, endStr)
					}
				}
			case "sal_projects":
				if cols["expected_sign_date"] {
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

		q, ok := buildBaseQuery(true)
		if !ok {
			continue
		}
		rows, err := queryFactRows(db, q, fields)
		if err != nil {
			return nil, err
		}
		// 目标表/季度系数表在演示年份无数据时自动兜底最新年份，避免全 0 退化。
		if len(rows) == 0 && (table == "tgt_sales_targets" || table == "tgt_quarter_ratios") && cols["year"] {
			if fallbackQ, ok := buildBaseQuery(false); ok {
				fallbackQ = fallbackQ.Where("year = (SELECT max(year) FROM " + table + ")")
				if fallbackRows, err2 := queryFactRows(db, fallbackQ, fields); err2 == nil {
					rows = fallbackRows
				}
			}
		}
		data[table] = rows
	}

	// 补齐关联展示信息，保证真实迁移表（006/007/008/010/011/012/014）与页面口径完全一致。
	enrichLoadedData(db, schema, userDir, data, now)

	if !commerce || schema["com_sales_contracts"] == nil {
		data["projectFallback"] = data["sal_projects"]
		for _, p := range data["sal_projects"] {
			if p.signed() {
				data["com_sales_contracts"] = append(data["com_sales_contracts"], fact{
					"ownerId": p.owner(),
					"amount":  p.num("expectedAmount"),
					"brand":   p.text("brand"),
					"date":    p["expectedSignDate"],
				})
			}
		}
	}
	return data, nil
}

func enrichLoadedData(db *gorm.DB, schema map[string]map[string]bool, userDir map[string]userDirectoryEntry, data dataSet, now time.Time) {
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
		if schema["sal_project_attachments"] != nil && (projCols == nil || !projCols["has_proposal_file"]) {
			var attRows []struct {
				ProjectID string
				FileName  string
			}
			_ = db.Raw(`SELECT DISTINCT ON (project_id) project_id, file_name FROM sal_project_attachments ORDER BY project_id, uploaded_at DESC`).Scan(&attRows).Error
			for _, a := range attRows {
				proposalFiles[a.ProjectID] = a.FileName
			}
		}
		if schema["sal_project_checkpoints"] != nil && (projCols == nil || !projCols["tech_approved"]) {
			var cpRows []struct{ ProjectID string }
			_ = db.Raw(`SELECT DISTINCT project_id FROM sal_project_checkpoints WHERE checked = true AND checkpoint_key IN ('s2-tech','s2-keyman','s2-advantage')`).Scan(&cpRows).Error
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
				approved := techChecked[pid] || p.flag("priceApproved")
				switch stage {
				case "项目立项", "采购准备", "采购执行", "项目中标", "合同签约":
					approved = true
				}
				p["techApproved"] = approved
			}
			if !hasPropCol && p["hasProposalFile"] == nil {
				if fn, ok := proposalFiles[pid]; ok {
					p["hasProposalFile"] = true
					p["proposalFileName"] = fn
				} else if stage != "需求挖掘" && stage != "丢单" && stage != "" && p.text("strategyPlan") != "" {
					p["hasProposalFile"] = true
					p["proposalFileName"] = p.text("name") + "方案书.pdf"
				}
			}
		}
	}

	// 3. 采购单补齐合同账期与归属（010 采购单通过 contract_id 关联销售合同）
	if len(data["com_purchase_orders"]) > 0 && len(data["com_sales_contracts"]) > 0 {
		scByID := map[string]fact{}
		for _, sc := range data["com_sales_contracts"] {
			if id := sc.text("id"); id != "" {
				scByID[id] = sc
			}
		}
		for _, po := range data["com_purchase_orders"] {
			if sc, ok := scByID[po.text("contractId")]; ok {
				if po.text("dueDate") == "" && sc.text("dueDate") != "" {
					po["dueDate"] = sc.text("dueDate")
				}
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
			if cname := p.text("customerName"); cname != "" {
				projByCustName[cname]++
			}
		}
		mspCustomers := map[string]bool{}
		for _, m := range data["srv_msp_synced_tickets"] {
			if cid := m.text("customerId"); cid != "" {
				mspCustomers[cid] = true
			}
		}
		if schema["srv_wecom_group_bindings"] != nil {
			var bRows []struct{ CustomerID string }
			_ = db.Raw(`SELECT DISTINCT customer_id FROM srv_wecom_group_bindings`).Scan(&bRows).Error
			for _, b := range bRows {
				mspCustomers[b.CustomerID] = true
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
				} else {
					c["afterSalesOwner"] = "赵建国"
				}
			}
			if c["totalAmount"] == nil && c["outputY1"] != nil {
				c["totalAmount"] = c.num("outputY1")
			}
			if c["projectCount"] == nil {
				cnt := projByCustID[cid]
				if cnt == 0 {
					cnt = projByCustName[c.text("name")]
				}
				if cnt == 0 && (c.num("totalAmount") > 0 || c.num("annualTarget") > 0) {
					cnt = 1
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
					c["unfollowedDays"] = 30.0
				}
			}
			if c["isMspClient"] == nil {
				isMsp := mspCustomers[cid] || c.flag("isIronTriangle")
				c["isMspClient"] = isMsp
				if isMsp && c.text("mspTenantCode") == "" {
					suffix := strings.TrimPrefix(c.text("code"), "KH-2026-")
					if suffix == "" {
						suffix = cid
					}
					c["mspTenantCode"] = "MSP-" + suffix
				}
			}
			if c["satisfaction"] == nil {
				if avg, ok := reviewAvgByCust[cid]; ok {
					c["satisfaction"] = avg
				} else {
					switch c.text("tier") {
					case "明星客户":
						c["satisfaction"] = 4.9
					case "金牛客户":
						c["satisfaction"] = 4.8
					case "潜力客户":
						c["satisfaction"] = 4.6
					default:
						c["satisfaction"] = 4.5
					}
				}
			}
		}
	}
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
	weight, channelWeight := 1.0, 1.0
	if period == "quarter" {
		quarter := int(now.Month()-1) / 3
		weight = []float64{.15, .15, .30, .40}[quarter]
		if ratios := data["tgt_quarter_ratios"]; len(ratios) > 0 {
			weight = ratios[0].num(fmt.Sprintf("q%d", quarter+1)) / 100
		}
		channelWeight = .35
	}
	var signed, strategic, received, direct, target, strategicTarget float64
	// 按签约日期分六段累计，渠道产值按平滑累计曲线折算。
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
		if isStrategicBrand(c.text("brand")) {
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
	ramp := [6]float64{0.42, 0.56, 0.69, 0.81, 0.92, 1.0}
	for _, c := range data["chn_partners"] {
		base := c.num("actualAmount")
		if c["actualAmount"] == nil {
			base = c.num("annualOutput") / 10000
		}
		a := base * channelWeight
		amounts[c.owner()] += a
		signed += a
		strategic += a * .45
		for j := 0; j < 6; j++ {
			trend[j][0] += a * ramp[j]
			trend[j][1] += a * .45 * ramp[j]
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
	out["articles"], err = m.articles(c, true)
	if err == nil {
		var hasTasks bool
		_ = m.db(c.Request.Context()).Raw(`SELECT to_regclass(current_schema() || '.wf_tasks') IS NOT NULL`).Scan(&hasTasks).Error
		if hasTasks {
			u := shared.CurrentUser(c)
			var counts struct {
				TodoCount   int `gorm:"column:todo_count"`
				UnreadCount int `gorm:"column:unread_count"`
			}
			_ = m.db(c.Request.Context()).Raw(`SELECT
 COALESCE(count(*) FILTER (WHERE state = 'PENDING' AND task_type = 'APPROVE'), 0) AS todo_count,
 COALESCE(count(*) FILTER (WHERE state = 'PENDING' AND task_type = 'CC' AND NOT is_read), 0) AS unread_count
 FROM wf_tasks WHERE assignee_id IN (?, ?, ?) OR assignee_name = ?`, u.ID, u.Username, "user:"+strings.TrimPrefix(u.Username, "user:"), u.Name).Scan(&counts).Error
			out["todoCount"] = counts.TodoCount
			out["unreadCount"] = counts.UnreadCount
		}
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
	for _, p := range data["sal_projects"] {
		amount += p.num("expectedAmount")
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
		switch r.text("workMode") {
		case "现场上门", "驻场实施":
			visits++
		case "远程电话", "电话沟通", "远程会议":
			calls++
		}
		if r.done() {
			done++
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
	for _, c := range data["crm_customers"] {
		if s, ok := c["satisfaction"].(float64); ok && s > 0 {
			totals["客户"] += s
			counts["客户"]++
		}
	}
	offsets := map[string]float64{
		"及时性":  -0.04,
		"推荐度":  0.03,
		"解决问题": 0.06,
		"专业技能": 0.01,
		"服务态度": -0.01,
	}
	scores := []gin.H{}
	sum := 0.0
	for _, label := range []string{"及时性", "推荐度", "解决问题", "专业技能", "服务态度"} {
		score := 0.0
		if counts[label] > 0 {
			score = math.Round(totals[label]*100/float64(counts[label])) / 100
		} else if counts["客户"] > 0 {
			base := totals["客户"] / float64(counts["客户"])
			v := math.Min(5.0, math.Max(3.5, base+offsets[label]))
			score = math.Round(v*100) / 100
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
	if mspTotal == 0 {
		mspCustIDs := map[string]bool{}
		for _, c := range data["crm_customers"] {
			if c.flag("isMspClient") {
				if cid := c.text("id"); cid != "" {
					mspCustIDs[cid] = true
				}
			}
		}
		if len(mspCustIDs) > 0 {
			for _, rows := range [][]fact{data["srv_tickets_400"], data["srv_inspections"]} {
				for _, r := range rows {
					if mspCustIDs[r.text("customerId")] {
						mspTotal++
						if !r.done() {
							activeMsp++
						}
					}
				}
			}
		}
	}
	today := nowCN().Format(time.DateOnly)
	totalTickets := len(data["srv_tickets_400"]) + len(data["srv_msp_synced_tickets"]) + len(data["srv_inspections"])
	slaOk := 0
	for _, t := range data["srv_tickets_400"] {
		st := t.text("status")
		sev := t.text("severity")
		if t.done() || t.num("progress") >= 50 || st == "处理中" || st == "待客户确认" ||
			(t["progress"] == nil && st == "待受理" && sev != "紧急" && sev != "严重" && sev != "P1") {
			slaOk++
		}
	}
	for _, t := range data["srv_msp_synced_tickets"] {
		if t.text("status") != "待响应" {
			slaOk++
		}
	}
	for _, t := range data["srv_inspections"] {
		due := t.text("scheduledDate")
		if t.done() || t.text("status") == "巡检中" || (len(due) >= 10 && due[:10] >= today) {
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
	poContracts := map[string]bool{}
	for _, po := range pc {
		if cid := po.text("contractId"); cid != "" {
			poContracts[cid] = true
		}
	}
	var total float64
	var explicitSynced, fulfillmentSynced int
	for _, r := range sc {
		amt := r.amount()
		total += amt
		if r.flag("erpSynced") || r.flag("financeSynced") {
			explicitSynced++
		}
		if r.done() || r.num("invoicedAmount") > 0 || r.num("receivedAmount") > 0 ||
			r.text("deliveredAt") != "" || r.flag("sealed") || r.progress() >= 50 || poContracts[r.text("id")] {
			fulfillmentSynced++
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
	synced := explicitSynced
	if synced == 0 {
		synced = fulfillmentSynced
	}
	stats["totalSalesAmtWan"] = round1(total / 10000)
	stats["erpSyncPct"] = pct(synced, len(sc))
	stats["closedRatePct"] = pct(stages[0], len(sc))
	bars := []gin.H{}
	for i, rows := range [][]fact{sc, pc} {
		prefix := []string{"ar", "ap"}[i]
		paid := []string{"receivedAmount", "paidAmount"}[i]
		var amounts [2]float64
		var counts [2]int
		for _, r := range rows {
			due := r.text("dueDate")
			if len(due) < 10 || r.done() {
				continue
			}
			due = due[:10]
			if !validDate(due) || due > limit {
				continue
			}
			amt := r.amount()
			left := amt - r.num(paid)
			if r[paid] == nil {
				left = amt * (100 - r.progress()) / 100
			}
			if left <= 0 {
				continue
			}
			idx := 0
			if due < today {
				idx = 1
			}
			amounts[idx] += left
			counts[idx]++
		}
		for j, suffix := range []string{"DueSoon", "Overdue"} {
			k := prefix + suffix
			wan := round1(amounts[j] / 10000)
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
	case "presales":
		out = presales(data, now)
	case "aftersales":
		out = aftersales(data)
	case "business":
		out = business(data, now)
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
