package hrai

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"zhonganoa-server/internal/shared"
)

func (m module) summary(c *gin.Context, u *shared.AuthUser) (gin.H, error) {
	card := gin.H{}
	if m.Perm == nil || m.DB == nil {
		return card, nil
	}
	cols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators", DeptCol: "dept_id"}
	for _, s := range []struct{ table, flag, name string }{{"crm_customers", "basics.customer", "customers"}, {"sal_projects", "sales.projects", "projects"}} {
		if m.Features == nil || !m.Features.IsEnabled(c.Request.Context(), s.flag) {
			continue
		}
		if !m.db(c).Migrator().HasTable(s.table) {
			continue
		}
		if s.table == "sal_projects" && !m.Perm.HasAction(c.Request.Context(), u, s.flag, "view") {
			continue
		}
		q := m.Perm.ApplyDataScope(m.db(c).Table(s.table), u, cols)
		if s.table == "sal_projects" {
			q = q.Where(activeProjects)
		}
		var n int64
		if err := q.Count(&n).Error; err != nil {
			return nil, err
		}
		card[s.name] = n
	}
	return card, nil
}

func isSalesDeliverySummaryQuery(q string) bool {
	compact := normalizeCompact(q)
	hasSales := strings.Contains(compact, "商机") || strings.Contains(compact, "销售") || strings.Contains(compact, "重点项目") || strings.Contains(compact, "本月重点")
	hasDeliveryRisk := strings.Contains(compact, "交付风险") || strings.Contains(compact, "交付预警") || strings.Contains(compact, "交付情况") || (strings.Contains(compact, "交付") && strings.Contains(compact, "风险"))
	hasSummary := strings.Contains(compact, "汇总") || strings.Contains(compact, "总结") || strings.Contains(compact, "盘点") || strings.Contains(compact, "概览") || strings.Contains(compact, "风险")
	return hasDeliveryRisk || (hasSales && hasSummary)
}

func stageDisplayName(code string) string {
	switch code {
	case "1-1":
		return "1-1 需求挖掘"
	case "2-1":
		return "2-1 方案评估"
	case "2-2":
		return "2-2 价值确认"
	case "3-1":
		return "3-1 立项推进"
	case "3-2":
		return "3-2 投标策略"
	case "3-3":
		return "3-3 项目中标"
	case "4-1":
		return "4-1 已签约"
	default:
		return code
	}
}

func (m module) buildSalesDeliveryAggregate(c *gin.Context, u *shared.AuthUser) (gin.H, bool, error) {
	db := m.db(c)
	if db == nil {
		return nil, false, nil
	}
	hasProjectsTable := db.Migrator().HasTable("sal_projects")
	hasDeliveryTable := db.Migrator().HasTable("del_pmp_orders")
	if !hasProjectsTable && !hasDeliveryTable {
		return nil, false, nil
	}

	cols := shared.ScopeColumns{
		OwnerCol:       "owner_id",
		SalesCol:       "owner_id",
		PreSalesCol:    "pre_sales_owner_id",
		AfterSalesCol:  "delivery_owner_id",
		CollabArrayCol: "collaborators",
		DeptCol:        "dept_id",
	}

	type projectRow struct {
		ID             string
		Name           string
		CustomerName   string
		OwnerName      string
		WinStatus      string
		Stage          string
		ExpectedAmount float64
		RiskType       string
		NextPlan       string
		IsKeyProject   bool
		StageEnteredAt time.Time
	}
	var projects []projectRow
	canViewProjects := u.IsAdmin || (m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "sales.projects", "view"))
	showProjects := hasProjectsTable && canViewProjects && (m.Features == nil || m.Features.IsEnabled(c.Request.Context(), "sales.projects"))
	if showProjects {
		pq := db.Table("sal_projects").
			Select("id,name,customer_name,owner_name,win_status,stage,expected_amount,risk_type,next_plan,is_key_project,stage_entered_at").
			Where("stage_active = ? AND stage NOT IN ('lost','4-1')", true)
		if m.Perm != nil {
			pq = m.Perm.ApplyDataScope(pq, u, cols)
		} else if !u.IsAdmin {
			pq = pq.Where("owner_id=?", u.ID)
		}
		if err := pq.Order("is_key_project DESC, expected_amount DESC").Limit(8).Find(&projects).Error; err != nil {
			return nil, false, err
		}
	}

	type deliveryOrderRow struct {
		ID             string
		OrderNo        string
		CustomerName   string
		PmpStage       string
		GradeLevel     string
		TechLeadName   string
		ContractAmount float64
		KcpGatesJSON   string
	}
	var deliveries []deliveryOrderRow
	type riskRow struct {
		OrderID        string
		OrderNo        string
		CustomerName   string
		PmpStage       string
		TechLeadName   string
		ContractAmount float64
		RiskLevel      string
		Description    string
		MitigationPlan string
	}
	var risks []riskRow

	canViewDelivery := u.IsAdmin || (m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "consign.pmpDelivery", "view"))
	showDelivery := hasDeliveryTable && canViewDelivery && (m.Features == nil || m.Features.IsEnabled(c.Request.Context(), "consign.pmpDelivery"))
	if showDelivery {
		dq := db.Table("del_pmp_orders").
			Select("id,order_no,customer_name,pmp_stage,grade_level,tech_lead_name,contract_amount,kcp_gates_json").
			Where("pmp_stage <> '完成'")
		if m.Perm != nil {
			delCols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "tech_lead_id", AfterSalesCol: "tech_lead_id", CollabArrayCol: "collaborators", DeptCol: "dept_id"}
			dq = m.Perm.ApplyDataScope(dq, u, delCols)
		} else if !u.IsAdmin {
			dq = dq.Where("owner_id=? OR tech_lead_id=?", u.ID, u.ID)
		}
		if err := dq.Order("contract_amount DESC").Limit(6).Find(&deliveries).Error; err != nil {
			return nil, false, err
		}

		if db.Migrator().HasTable("del_pmp_risk_logs") && len(deliveries) > 0 {
			orderIDs := make([]string, 0, len(deliveries))
			for _, d := range deliveries {
				orderIDs = append(orderIDs, d.ID)
			}
			_ = db.Table("del_pmp_risk_logs AS r").
				Select("r.order_id, d.order_no, d.customer_name, d.pmp_stage, d.tech_lead_name, d.contract_amount, r.risk_level, r.description, r.mitigation_plan").
				Joins("JOIN del_pmp_orders d ON d.id = r.order_id").
				Where("r.resolved = ? AND r.order_id IN ?", false, orderIDs).
				Order("CASE r.risk_level WHEN '阻塞风险' THEN 1 WHEN '高风险' THEN 2 ELSE 3 END, r.created_at DESC").
				Limit(6).
				Scan(&risks).Error
		}
	}

	showAmount := u.IsAdmin || m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount")
	var totalWan float64
	keyOrMustCnt := 0
	now := time.Now()
	widgetItems := make([]gin.H, 0, 6)
	bullets := make([]string, 0, 8)

	// 项目与风险的自由文本也可能带有薪酬、联系方式和密钥，卡片与正文共用过滤结果。
	safeText := func(value string) string {
		if restrictedReason(db, u, value) != "" {
			return "内容受限"
		}
		return redact(value)
	}
	for i, p := range projects {
		p.Name, p.CustomerName, p.RiskType = safeText(p.Name), safeText(p.CustomerName), safeText(p.RiskType)
		amtWan := math.Round(p.ExpectedAmount/1000) / 10
		totalWan += amtWan
		if p.IsKeyProject || p.WinStatus == "必签" || p.WinStatus == "可控" {
			keyOrMustCnt++
		}
		stayDays := 0
		if !p.StageEnteredAt.IsZero() {
			stayDays = int(now.Sub(p.StageEnteredAt).Hours() / 24)
			if stayDays < 0 {
				stayDays = 0
			}
		}
		severity := "normal"
		if stayDays >= 30 || (p.IsKeyProject && p.RiskType != "" && p.RiskType != "无风险") {
			severity = "high"
		} else if stayDays >= 14 || (p.RiskType != "" && p.RiskType != "无风险") {
			severity = "warn"
		}
		if i < 4 {
			widgetItems = append(widgetItems, gin.H{
				"id":        p.ID,
				"name":      p.Name,
				"customer":  p.CustomerName,
				"owner":     p.OwnerName,
				"stage":     stageDisplayName(p.Stage),
				"stayDays":  stayDays,
				"amountWan": amtWan,
				"severity":  severity,
			})
			riskNote := ""
			if p.RiskType != "" && p.RiskType != "无风险" {
				riskNote = fmt.Sprintf(" · 风险：%s", p.RiskType)
			}
			amount := ""
			if showAmount {
				amount = fmt.Sprintf(" · ¥%.1f万", amtWan)
			}
			bullets = append(bullets, fmt.Sprintf("【商机】%s（%s · 负责人 %s · %s%s%s）", p.Name, p.CustomerName, p.OwnerName, stageDisplayName(p.Stage), amount, riskNote))
		}
	}

	riskCount := len(risks)
	if len(risks) > 0 {
		for i, r := range risks {
			r.Description, r.MitigationPlan, r.CustomerName = safeText(r.Description), safeText(r.MitigationPlan), safeText(r.CustomerName)
			if i < 3 {
				mit := ""
				if strings.TrimSpace(r.MitigationPlan) != "" {
					mit = "；应对：" + strings.TrimSpace(r.MitigationPlan)
				}
				bullets = append(bullets, fmt.Sprintf(
					"【交付风险·%s】%s（%s · 当前阶段：%s · 交付负责人：%s）：%s%s",
					r.RiskLevel, r.CustomerName, r.OrderNo, r.PmpStage, r.TechLeadName, r.Description, mit,
				))
			}
			if i < 2 {
				sev := "warn"
				if r.RiskLevel == "阻塞风险" || r.RiskLevel == "高风险" {
					sev = "high"
				}
				widgetItems = append(widgetItems, gin.H{
					"id":        r.OrderID,
					"name":      fmt.Sprintf("[交付风险] %s · %s", r.OrderNo, r.Description),
					"customer":  r.CustomerName,
					"owner":     r.TechLeadName,
					"stage":     "交付-" + r.PmpStage,
					"stayDays":  0,
					"amountWan": math.Round(r.ContractAmount/1000) / 10,
					"severity":  sev,
				})
			}
		}
	} else {
		for i, d := range deliveries {
			d.CustomerName = safeText(d.CustomerName)
			pendingKcp := "待推进 KCP 质量关卡"
			var gates map[string]bool
			if json.Unmarshal([]byte(d.KcpGatesJSON), &gates) == nil {
				var undone []string
				for _, k := range []string{"kcp1", "kcp2", "kcp3", "kcp4"} {
					if !gates[k] {
						undone = append(undone, strings.ToUpper(k))
					}
				}
				if len(undone) > 0 {
					pendingKcp = "待关闭 " + strings.Join(undone, "/")
				}
			}
			if i < 3 {
				bullets = append(bullets, fmt.Sprintf(
					"【在途交付·%s级】%s（%s · 阶段：%s · 交付负责人：%s · %s）",
					d.GradeLevel, d.CustomerName, d.OrderNo, d.PmpStage, d.TechLeadName, pendingKcp,
				))
			}
			if i < 2 {
				widgetItems = append(widgetItems, gin.H{
					"id":        d.ID,
					"name":      fmt.Sprintf("[在途交付] %s · %s", d.OrderNo, pendingKcp),
					"customer":  d.CustomerName,
					"owner":     d.TechLeadName,
					"stage":     "交付-" + d.PmpStage,
					"stayDays":  0,
					"amountWan": math.Round(d.ContractAmount/1000) / 10,
					"severity":  "warn",
				})
			}
		}
	}

	totalLabel := ""
	if showAmount {
		totalLabel = fmt.Sprintf(" · ¥%.1f万", totalWan)
	} else {
		for _, item := range widgetItems {
			delete(item, "amountWan")
		}
	}
	var sb strings.Builder
	sb.WriteString("【本月重点销售商机】\n")
	if len(projects) == 0 {
		sb.WriteString("当前权限范围内暂无在途销售商机。\n")
	} else {
		sb.WriteString(fmt.Sprintf("当前在途商机共 %d 个%s，其中必签/可控及重点冲刺项目 %d 个。\n", len(projects), totalLabel, keyOrMustCnt))
	}
	sb.WriteString("【交付在途与风险明细】\n")
	if len(risks) > 0 {
		sb.WriteString(fmt.Sprintf("当前未闭环交付风险共 %d 项，涉及 %d 个在途交付单，请优先跟进阻塞与高风险事项。", riskCount, len(deliveries)))
	} else if len(deliveries) > 0 {
		sb.WriteString(fmt.Sprintf("当前在途交付单 %d 个，暂无阻塞级风险登记，请持续盯紧 KCP 节点签认与终验进度。", len(deliveries)))
	} else {
		sb.WriteString("当前暂无在途交付风险单。")
	}

	text := sb.String()
	highlights := []gin.H{
		{"label": "重点在途商机", "value": fmt.Sprintf("%d 个%s", len(projects), totalLabel)},
		{"label": "必签/可控冲刺", "value": fmt.Sprintf("%d 个", keyOrMustCnt)},
		{"label": "交付风险/在途单", "value": fmt.Sprintf("%d 项风险 · %d 个在途", riskCount, len(deliveries))},
	}
	actions := []gin.H{}
	if showProjects {
		actions = append(actions, gin.H{"label": "查看项目", "type": "navigate", "target": "/application/sales/projectManage"})
	}
	if showDelivery {
		actions = append(actions, gin.H{"label": "查看交付", "type": "navigate", "target": "/application/consign/projectDeliveryOverview"})
	}

	payload := gin.H{
		"id":         "ai-agg-" + uuid.NewString(),
		"content":    text,
		"answer":     text,
		"mode":       "live_aggregate",
		"sourceTag":  "实时商机与交付风险汇总",
		"highlights": highlights,
		"bullets":    bullets,
		"actions":    actions,
		"sources":    []entry{},
		"hitCount":   len(projects) + len(deliveries),
		"card":       gin.H{"projects": len(projects), "deliveries": len(deliveries), "risks": riskCount},
		"timestamp":  time.Now().Format("15:04"),
	}
	if len(widgetItems) > 0 {
		payload["widget"] = gin.H{
			"type":  "project_alert_cards",
			"items": widgetItems,
		}
	}
	return payload, true, nil
}
