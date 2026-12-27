package hrai

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"zhonganoa-server/internal/shared"
)

type toolSpec struct {
	name, title, feature, action string
	match                        *regexp.Regexp
}

var caseIntent = regexp.MustCompile(`(?i)案例|赢单|排障|BOM`)
var aiTools = []toolSpec{
	{"my_todos", "我的待办", "sales.priceApproval", "workflow.todo", regexp.MustCompile(`(?i)待办|超期流程|待审批|todo`)},
	{"overdue_receivables", "逾期应收里程碑", "commerce.salesContract", "commerce.salesContract", regexp.MustCompile(`应收|回款|催收|逾期合同|里程碑`)},
	{"model_prices", "近一年型号成交分位", "commerce.salesContract", "commerce.salesContract", regexp.MustCompile(`成交价|成交分位|历史成交|型号.*价格`)},
	{"stalled_projects", "停滞与延期商机", "sales.projects", "sales.projects", regexp.MustCompile(`商机|滑坡|停滞|延期项目`)},
	{"expiring_assets", "临期维保资产", "basics.asset", "basics.asset", regexp.MustCompile(`维保|在保|续费|临期资产`)},
	{"vendor_cert_gaps", "原厂持证缺口", "hr.core", "hr.employee", regexp.MustCompile(`持证|原厂认证|证书|保级`)},
	{"team_reports", "团队日报与外勤", "synergy.dailyReport", "synergy.dailyReport", regexp.MustCompile(`外勤|日报|未填报`)},
	{"case_search", "赢单与排障案例", "sales.projects", "sales.projects", caseIntent},
}

type toolArgs struct {
	Query string `json:"query"`
	Model string `json:"model"`
	Scene string `json:"scene"`
}
type toolReply struct {
	Answer  string  `json:"answer"`
	Items   []gin.H `json:"items"`
	Widget  string  `json:"-"`
	AuditID string  `json:"-"`
}

var errToolDenied = errors.New("当前账号无权访问该数据范围")
var modelCode = regexp.MustCompile(`[a-zA-Z0-9][a-zA-Z0-9._/-]{1,100}`)
var moneyText = regexp.MustCompile(`(?:[¥￥]\s*[\d,.]+|[\d,.]+\s*(?:万元|元|万块)|(?:金额|单价|合同价|报价|价格|底价|成本|毛利|采购价)\s*[:：]?\s*[\d,.]+)`)

func (m module) safeToolText(c *gin.Context, s string) string {
	u := shared.CurrentUser(c)
	s = casePhone.ReplaceAllStringFunc(redact(s), func(v string) string { return m.Perm.MaskPhone(u, v) })
	if !m.Perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount") {
		s = caseCost.ReplaceAllString(s, "***")
		s = moneyText.ReplaceAllString(s, "***")
	}
	if restrictedReason(nil, u, s) != "" {
		return "内容已隐藏"
	}
	return s
}
func (m module) scopeTool(c *gin.Context, table, owner string) *gorm.DB {
	cols := shared.ScopeColumns{OwnerCol: owner, SalesCol: owner, PreSalesCol: owner, AfterSalesCol: owner, CollabArrayCol: owner}
	if table == "com_sales_contracts" || table == "sal_projects" {
		cols.CollabArrayCol = "collaborators"
	}
	if table == "sal_projects" {
		cols.PreSalesCol = "pre_sales_owner_id"
		cols.AfterSalesCol = "delivery_owner_id"
	}
	q := m.db(c).Table(table).Where(table+".tenant_id=?", shared.TenantOf(c))
	return m.Perm.ApplyDataScope(q, shared.CurrentUser(c), cols)
}

func (m module) toolAllowed(c *gin.Context, s toolSpec) bool {
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	return m.Features != nil && m.Perm != nil && m.Features.IsEnabled(ctx, s.feature) && m.Perm.HasAction(ctx, u, s.action, "view")
}

func (m module) runTool(c *gin.Context, channel, name string, a toolArgs, preview bool) (out toolReply, err error) {
	start := time.Now()
	var spec toolSpec
	for _, s := range aiTools {
		if s.name == name {
			spec = s
			break
		}
	}
	if spec.name == "" {
		spec.name = "unknown"
	}
	defer func() {
		id, e := m.auditTool(c, channel, spec.name, len(out.Items), start, err != nil, preview && err == nil)
		if e != nil {
			out = toolReply{}
			err = e
			return
		}
		out.AuditID = id
	}()
	if spec.name == "unknown" || len(a.Query) > 8192 || len(a.Model) > 128 || restrictedReason(m.db(c), shared.CurrentUser(c), a.Query+" "+a.Model) != "" {
		return out, errToolDenied
	}
	if name == "case_search" && caseKind(a.Scene) == ticketCase {
		a.Scene = "ticket"
	}
	if name == "case_search" && (a.Scene == "ticket" || strings.Contains(a.Query, "排障")) {
		spec.feature, spec.action = "consign.ticket400", "consign.ticket400"
		a.Scene = "ticket"
	}
	if _, live, e := aiSources(m.db(c), nil, nil); e != nil || !live {
		return out, errToolDenied
	}
	if !m.toolAllowed(c, spec) {
		return out, errToolDenied
	}
	u := shared.CurrentUser(c)
	safe := func(v string) string { return m.safeToolText(c, v) }
	mask := func(v float64) any { return m.Perm.MaskAmount(u, v) }
	id := shared.TenantOf(c)
	db := m.db(c)
	now := time.Now().In(quotaZone)
	today := now.Format(time.DateOnly)
	out.Items = []gin.H{}
	switch name {
	case "my_todos":
		reply, e := m.todoReply(c, u)
		if e != nil {
			return out, e
		}
		out.Widget = "todo_tasks_list"
		out.Items = reply["widget"].(gin.H)["items"].([]gin.H)
		out.Answer = reply["answer"].(string)
		for _, row := range out.Items {
			for _, k := range []string{"title", "templateName", "initiator"} {
				row[k] = safe(row[k].(string))
			}
		}
	case "overdue_receivables":
		sales := m.scopeTool(c, "com_sales_contracts", "owner_id").Select("id,customer_name,contract_no")
		var rows []struct {
			ID, CustomerName, ContractNo, StageName, Due string
			PlannedAmount, VerifiedAmount                float64
		}
		err = db.Table("com_contract_payment_milestones AS p").Joins("JOIN (?) AS s ON s.id=p.contract_id", sales).
			Select("p.id,s.customer_name,s.contract_no,p.stage_name,CAST(p.due_date AS text) AS due,p.planned_amount,p.verified_amount").
			Where("p.tenant_id=? AND p.due_date<? AND p.status<>'settled' AND p.planned_amount>p.verified_amount", id, today).Order("p.due_date,p.id").Limit(30).Find(&rows).Error
		for _, r := range rows {
			out.Items = append(out.Items, gin.H{"id": r.ID, "customerName": safe(r.CustomerName), "contractNo": safe(r.ContractNo), "stage": safe(r.StageName), "dueDate": r.Due, "outstanding": mask((math.Round(r.PlannedAmount*100) - math.Round(r.VerifiedAmount*100)) / 100)})
		}
	case "model_prices":
		if a.Model == "" {
			a.Model = modelCode.FindString(a.Query)
		}
		if a.Model == "" {
			out.Answer = "请提供要查询的产品型号。"
			return out, nil
		}
		contracts := m.scopeTool(c, "com_sales_contracts", "owner_id").Select("id").Where("sealed AND sealed_at>=? AND sealed_at<=?", now.AddDate(-1, 0, 0), now)
		var prices []float64
		err = db.Table("com_sales_contract_items").Where("tenant_id=? AND contract_id IN (?) AND lower(model)=lower(?) AND unit_price>0", id, contracts, a.Model).Order("unit_price").Pluck("unit_price", &prices).Error
		if n := len(prices); n > 0 {
			// 最近秩分位，保留实际成交单价。
			p := func(q int) any { return mask(prices[(n*q-1)/100]) }
			out.Items = append(out.Items, gin.H{"model": safe(a.Model), "samples": n, "p25": p(25), "p50": p(50), "p75": p(75)})
			out.Answer = fmt.Sprintf("%s 近一年有 %d 条成交记录，25%%、50%%、75%% 分位单价分别为 %v、%v、%v。", safe(a.Model), n, p(25), p(50), p(75))
		}
	case "stalled_projects":
		out.Widget = "project_alert_cards"
		var rows []struct {
			ID, Name, CustomerName, OwnerName, Stage string
			StageEnteredAt                           time.Time
			ExpectedAmount                           float64
		}
		q := m.scopeTool(c, "sal_projects", "owner_id").Where(activeProjects)
		q = q.Where(`stage_entered_at<=? OR expected_sign_date<? OR EXISTS (SELECT 1 FROM sal_project_weekly_snapshots w WHERE w.tenant_id=sal_projects.tenant_id AND w.project_id=sal_projects.id AND w.expected_sign_date<sal_projects.expected_sign_date)`, now.AddDate(0, 0, -21), today)
		err = q.Select("id,name,customer_name,owner_name,stage,stage_entered_at,expected_amount").Order("stage_entered_at,id").Limit(30).Find(&rows).Error
		for _, r := range rows {
			days := max(0, int(now.Sub(r.StageEnteredAt).Hours()/24))
			severity := "warn"
			if days >= 30 {
				severity = "high"
			}
			item := gin.H{"id": r.ID, "name": safe(r.Name), "customer": safe(r.CustomerName), "owner": safe(r.OwnerName), "stage": stageDisplayName(r.Stage), "stayDays": days, "severity": severity}
			if v, ok := mask(r.ExpectedAmount / 10000).(float64); ok {
				item["amountWan"] = v
			}
			out.Items = append(out.Items, item)
		}
	case "expiring_assets":
		out.Widget = "asset_warranty_cards"
		var rows []struct{ ID, CustomerName, ProductName, VendorBrand, ContractNo, EndDate string }
		err = m.scopeTool(c, "crm_customer_assets", "owner_id").Select("id,customer_name,product_name,vendor_brand,contract_no,CAST(service_end AS text) AS end_date").
			Where("service_start<=? AND service_end BETWEEN ? AND ?", today, today, now.AddDate(0, 0, 90).Format(time.DateOnly)).Order("service_end,id").Limit(30).Find(&rows).Error
		for _, r := range rows {
			out.Items = append(out.Items, gin.H{"id": r.ID, "customerName": safe(r.CustomerName), "productName": safe(r.ProductName), "brand": safe(r.VendorBrand), "contractCode": safe(r.ContractNo), "serviceEnd": r.EndDate, "status": "即将到期"})
		}
	case "vendor_cert_gaps":
		staff := m.scopeTool(c, "hr_employee_archives", "id").Where("status='active'").Select("id")
		var rows []struct {
			DisplayName     string
			Required, Valid int
		}
		err = db.Table("sys_upstream_vendors AS v").Select("v.display_name,v.required_certs_count AS required,count(DISTINCT cert.employee_id) AS valid").
			Joins(`LEFT JOIN hr_employee_certificates cert ON cert.tenant_id=? AND cert.employee_id IN (?) AND cert.category='原厂认证' AND (cert.vendor_brand IN (v.display_name,v.vendor_code) OR jsonb_exists(v.aliases_json,cert.vendor_brand)) AND `+validCert, id, staff).
			Where("v.enabled").Group("v.vendor_code,v.display_name,v.required_certs_count,v.sort_order").Order("v.sort_order,v.vendor_code").Limit(20).Find(&rows).Error
		for _, r := range rows {
			out.Items = append(out.Items, gin.H{"brand": safe(r.DisplayName), "required": r.Required, "valid": r.Valid, "gap": max(0, r.Required-r.Valid)})
		}
	case "team_reports":
		var rows []struct {
			Name                 string
			OnsiteDays, Reported int
		}
		staff := m.scopeTool(c, "sys_users", "id").Select("id,name").Where("status='active'")
		err = db.Table("(?) AS s", staff).Select(`s.name,count(DISTINCT CASE WHEN r.status='已闭环' AND r.work_mode='现场上门' THEN r.report_date END) AS onsite_days,count(CASE WHEN r.report_date=? THEN 1 END) AS reported`, today).
			Joins("LEFT JOIN syn_daily_reports r ON r.owner_id=s.id AND r.tenant_id=? AND r.report_month=?", id, today[:7]).Group("s.id,s.name").Order("reported,s.id").Find(&rows).Error
		missing, days := 0, 0
		for _, r := range rows {
			if r.Reported == 0 {
				missing++
			}
			days += r.OnsiteDays
			out.Items = append(out.Items, gin.H{"name": safe(r.Name), "reported": r.Reported > 0, "onsiteDays": r.OnsiteDays})
		}
		out.Answer = fmt.Sprintf("本月外勤共 %d 人天，今天还有 %d 人未填日报。", days, missing)
	case "case_search":
		kind := caseKind(a.Scene)
		if kind == "" {
			return out, errInvalid
		}
		words := strings.Fields(sanitizeCase(a.Query, ""))
		if len(words) == 0 {
			out.Answer = "请提供行业、品牌或故障关键词。"
			return out, nil
		}
		words = words[:min(len(words), 16)]
		vector := ""
		if hasVector(db) {
			vector = m.caseEmbedding(c.Request.Context(), strings.Join(words, " "))
		}
		in := caseQuery{Limit: 5}
		rows, e := m.findCases(c, in, kind, words, vector)
		if e != nil && vector != "" {
			rows, e = m.findCases(c, in, kind, words, "")
		}
		if e != nil {
			return out, e
		}
		for _, r := range rows {
			var bom []caseItem
			raw, _ := json.Marshal(r["referenceItems"])
			_ = json.Unmarshal(raw, &bom)
			out.Items = append(out.Items, gin.H{"id": r["id"], "title": safe(fmt.Sprint(r["title"])), "summary": safe(fmt.Sprint(r["summary"])), "referenceItems": caseBOM(bom, "")})
		}
	}
	if err != nil {
		return toolReply{}, err
	}
	if out.Answer == "" {
		out.Answer = fmt.Sprintf("%s，查到 %d 条。", spec.title, len(out.Items))
		shown := 0
		for _, item := range out.Items {
			if shown >= 5 {
				break
			}
			if name == "vendor_cert_gaps" && item["gap"].(int) == 0 {
				continue
			}
			shown++
			switch name {
			case "overdue_receivables":
				out.Answer += fmt.Sprintf("\n%v · %v，%v 到期，未收 %v。", item["customerName"], item["stage"], item["dueDate"], item["outstanding"])
			case "vendor_cert_gaps":
				out.Answer += fmt.Sprintf("\n%v 还差 %v 人。", item["brand"], item["gap"])
			case "case_search":
				out.Answer += fmt.Sprintf("\n%v · %v", item["title"], item["summary"])
			}
		}
	}
	return out, nil
}
