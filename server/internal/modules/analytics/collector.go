package analytics

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"

	"gorm.io/gorm"
)

// 每个来源输出原始单据、分子和分母。只拼接本包的固定 SQL，人员和起止日期作为参数批量传入。
type source struct {
	code, feature, relations, table, fields, join string
}

const contractJoin = `com_sales_contracts c ON c.owner_id=e.uid AND ` + signed + `
 AND coalesce(sealed_at,c.created_at)>=e.lo AND coalesce(sealed_at,c.created_at)<e.hi`
const contractFields = `c.id,c.contract_no,coalesce(sealed_at,c.created_at)::date,total_amount,0`
const reportJoin = `syn_daily_reports r ON r.owner_id=e.uid AND r.report_date BETWEEN e.first_day AND e.last_day`

// 日报按工作日计。缺报日保留在分母，穿透只返回真实单据，每天取最早提交的一条。
const weekdayFilter = "extract(isodow FROM d.day)<=5"
const calendarFilter = `coalesce((SELECT day_type='WORKDAY' FROM sys_work_calendar_days WHERE work_date=d.day::date),` + weekdayFilter + `)`
const workdayJoin = `LATERAL generate_series(e.first_day::timestamp,
 least(e.last_day,current_date)::timestamp,interval '1 day') d(day) ON ` + weekdayFilter + `
 LEFT JOIN LATERAL (
   SELECT id,plan_content,report_date,created_at FROM syn_daily_reports
   WHERE owner_id=e.uid AND report_date=d.day::date ORDER BY created_at,id LIMIT 1
 ) r ON true`

// 同一项目多次报价、分批签约时，只在首次签约周期计一次此前最近核准的项目毛利。
const marginJoin = `(SELECT DISTINCT ON (owner_id,project_id) owner_id,project_id,
 coalesce(sealed_at,created_at) signed_at FROM com_sales_contracts
 WHERE ` + signed + ` AND project_id<>'' ORDER BY owner_id,project_id,coalesce(sealed_at,created_at),id) c
 ON c.owner_id=e.uid AND c.signed_at>=e.lo AND c.signed_at<e.hi
 JOIN LATERAL (SELECT id,approval_no,net_margin FROM sal_price_approvals
 WHERE project_id=c.project_id AND owner_id=e.uid AND status='approved' AND created_at<=c.signed_at
 ORDER BY created_at DESC,id DESC LIMIT 1) a ON true`

const kaJoin = `crm_customers c ON c.owner_id=e.uid AND c.is_iron_triangle
 LEFT JOIN tgt_ka_client_targets t ON t.customer_id=c.id AND t.year=extract(year FROM e.first_day)
 CROSS JOIN LATERAL (SELECT CASE WHEN extract(year FROM e.first_day)=extract(year FROM current_date)
 THEN c.annual_target ELSE t.annual_target END AS goal) g
 LEFT JOIN com_sales_contracts s ON s.customer_id=c.id AND s.owner_id=e.uid AND (s.sealed OR s.status IN ('已签约','已生效','履约中','已完成'))
 AND coalesce(s.sealed_at,s.created_at)>=e.lo AND coalesce(s.sealed_at,s.created_at)<e.hi
 WHERE g.goal>0`

var customSources = map[string]string{
	"dailyReports": "dailyReportCount", "projects": "KPI_NEW_PROJECTS", "salesContracts": "KPI_CONTRACT_SIGNED", "serviceManage": "KPI_TICKET_CLOSED", "projectDelivery": "KPI_PMP_ONTIME", "renewProject": "KPI_RENEWAL_RATE", "genericData": "KPI_TRAINING_SESSIONS",
}

var sources = []source{
	{"KPI_CONTRACT_SIGNED", "commerce.salesContract", "com_sales_contracts", "com_sales_contracts", contractFields, contractJoin},
	{"KPI_STRATEGIC_SIGNED", "target.management", "com_sales_contracts tgt_sales_targets tgt_sales_product_lines", "com_sales_contracts", contractFields,
		contractJoin + ` AND EXISTS(SELECT 1 FROM tgt_sales_targets t
 JOIN tgt_sales_product_lines l ON l.target_id=t.id WHERE t.owner_id=c.owner_id AND l.brand=c.brand
 AND l.is_strategic AND t.year=extract(year FROM coalesce(c.sealed_at,c.created_at) AT TIME ZONE 'Asia/Shanghai'))`},
	{"KPI_RECEIPT_VERIFIED", "commerce.finance", "fin_receipt_verifications com_sales_contracts", "fin_receipt_verifications",
		`v.id,c.contract_no,v.created_at::date,v.amount/10000,0`,
		`com_sales_contracts c ON c.owner_id=e.uid JOIN fin_receipt_verifications v ON v.contract_id=c.id AND v.created_at>=e.lo AND v.created_at<e.hi`},
	{"KPI_NET_MARGIN", "sales.priceApproval", "sal_price_approvals com_sales_contracts", "sal_price_approvals",
		`a.id,a.approval_no,c.signed_at::date,a.net_margin,0`, marginJoin},
	{"dailyReportCount", "synergy.dailyReport", "syn_daily_reports", "syn_daily_reports", `r.id,r.plan_content,r.report_date,1,0`, reportJoin},
	{"KPI_ONSITE_VISITS", "synergy.dailyReport", "syn_daily_reports", "syn_daily_reports",
		`r.id,r.plan_content,r.report_date,1,0`,
		`LATERAL (SELECT DISTINCT ON (report_date) id,plan_content,report_date FROM syn_daily_reports
 WHERE owner_id=e.uid AND report_date BETWEEN e.first_day AND e.last_day AND work_mode='现场上门' AND status='已闭环'
 ORDER BY report_date,created_at,id) r ON true`},
	{"KPI_PROJECT_FOLLOWS", "sales.projects", "sal_project_follow_logs", "sal_project_follow_logs",
		`f.id::text,f.content,f.created_at::date,1,0`,
		`sal_project_follow_logs f ON f.actor_id=e.uid AND f.created_at>=e.lo AND f.created_at<e.hi
 AND f.action IN ('advance','follow','跟进') AND btrim(f.content)<>''`},
	{"KPI_NEW_PROJECTS", "sales.projects", "sal_projects", "sal_projects",
		`p.id,p.name,p.created_at::date,1,0`,
		`sal_projects p ON p.owner_id=e.uid AND p.created_at>=e.lo AND p.created_at<e.hi AND p.stage IN ('2-1','2-2','3-1','3-2','3-3','4-1')`},
	{"KPI_REPORT_ONTIME", "synergy.dailyReport", "syn_daily_reports", "syn_daily_reports",
		`r.id,r.plan_content,r.report_date,CASE WHEN (r.created_at AT TIME ZONE 'Asia/Shanghai')::date<=r.report_date THEN 100 ELSE 0 END,1`, workdayJoin},
	{"KPI_PRESALES_WIN", "sales.projects", "sal_projects sal_project_analyses", "sal_projects",
		`p.id,p.name,p.created_at::date,100*coalesce(k.elements_json @> '{"an-tech":{"achieved":true}}',false)::int,1`,
		`sal_projects p ON p.pre_sales_owner_id=e.uid AND p.created_at>=e.lo AND p.created_at<e.hi
 LEFT JOIN sal_project_analyses k ON k.project_id=p.id`},
	{"KPI_PRESALES_WIN_AMT", "sales.projects", "sal_projects com_sales_contracts", "com_sales_contracts",
		`c.id,c.contract_no,coalesce(c.sealed_at,c.created_at)::date,c.total_amount/10000,0`,
		`sal_projects p ON p.pre_sales_owner_id=e.uid
 JOIN com_sales_contracts c ON c.project_id=p.id AND ` + signed + `
 AND coalesce(c.sealed_at,c.created_at)>=e.lo AND coalesce(c.sealed_at,c.created_at)<e.hi`},
	{"KPI_PROPOSAL_ARCHIVED", "sales.projects", "sal_project_attachments", "sal_project_attachments",
		`a.id,a.file_name,a.uploaded_at::date,1,0`,
		`LATERAL (SELECT DISTINCT ON (project_id) id,file_name,uploaded_at FROM sal_project_attachments
 WHERE uploaded_by=e.uid AND uploaded_at>=e.lo AND uploaded_at<e.hi AND file_name ~* '(方案|proposal|配置清单)'
 ORDER BY project_id,uploaded_at,id) a ON true`},
	{"KPI_TRAINING_SESSIONS", "synergy.expense", "syn_business_trainings", "syn_business_trainings",
		`t.id,t.topic,t.date,1,0`,
		`(SELECT name,min(id) id FROM sys_users GROUP BY name HAVING count(*)=1) u ON u.id=e.uid
 JOIN syn_business_trainings t ON btrim(t.lecturer)=u.name AND t.date BETWEEN e.first_day AND least(e.last_day,current_date)`},
	// 无计划交付日的单据不计入按期率，不能借用合同回款到期日。
	{"KPI_PMP_ONTIME", "consign.pmpDelivery", "del_pmp_orders", "del_pmp_orders",
		`p.id,p.order_no,CASE WHEN p.pmp_stage='完成' THEN p.updated_at::date ELSE (p.handover_summary_json->>'dueDate')::date END,
 100*(p.pmp_stage='完成' AND to_char(p.updated_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD')<=p.handover_summary_json->>'dueDate')::int,1`,
		`del_pmp_orders p ON coalesce(nullif(p.tech_lead_id,''),p.owner_id)=e.uid AND p.order_type='DELIVERY'
 AND p.handover_summary_json->>'dueDate' BETWEEN e.first_day::text AND e.last_day::text
 AND (p.pmp_stage='完成' OR p.handover_summary_json->>'dueDate'<current_date::text)
 AND pg_input_is_valid(p.handover_summary_json->>'dueDate','date') AND p.handover_summary_json->>'dueDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`},
	{"KPI_TICKET_CLOSED", "consign.ticket400", "srv_tickets_400", "srv_tickets_400",
		`t.id,t.ticket_no,t.closed_at::date,1,0`,
		`srv_tickets_400 t ON t.assignee_id=e.uid AND t.status='已关闭' AND t.closed_at>=e.lo AND t.closed_at<e.hi`},
	{"KPI_TICKET_CLOSED", "integration.msp", "srv_msp_synced_tickets", "srv_msp_synced_tickets",
		`t.id,t.external_ticket_id,t.synced_at::date,1,0`,
		`(SELECT name,min(id) id FROM sys_users GROUP BY name HAVING count(*)=1) u ON u.id=e.uid
 JOIN srv_msp_synced_tickets t ON t.engineer_name=u.name AND t.status IN ('已关闭','已闭环','closed','CLOSED')
 AND t.synced_at>=e.lo AND t.synced_at<e.hi`},
	{"KPI_CLIENT_CSAT", "consign.pmpDelivery", "del_customer_reviews del_pmp_orders", "del_customer_reviews",
		`r.id,p.order_no,r.created_at::date,r.avg_score,1`,
		`del_pmp_orders p ON coalesce(nullif(p.tech_lead_id,''),p.owner_id)=e.uid
 JOIN del_customer_reviews r ON r.order_id=p.id AND r.created_at>=e.lo AND r.created_at<e.hi`},
	{"KPI_RENEWAL_RATE", "operation.renewal", "op_renewal_projects", "op_renewal_projects",
		`p.id,p.renewal_no,p.service_end,100*p.estimated_amount*(p.stage IN ('已签约','已续签','续签成功','签约','成交','已成交','已续费'))::int,p.estimated_amount`,
		`op_renewal_projects p ON p.owner_id=e.uid AND p.estimated_amount>0 AND p.service_end BETWEEN e.first_day AND e.last_day`},
	{"KPI_KA_ATTAINMENT", "target.management", "crm_customers tgt_ka_client_targets com_sales_contracts", "KA产值",
		`coalesce(s.id,c.id),coalesce(s.contract_no,c.name),coalesce(s.sealed_at::date,s.created_at::date,e.first_day),
 100*coalesce(s.total_amount,0),CASE WHEN row_number() OVER (PARTITION BY e.id,c.id ORDER BY s.id)=1 THEN g.goal ELSE 0 END`, kaJoin},
}

func (m module) collect(db *gorm.DB, rows []evaluation, detail bool) error {
	if len(rows) == 0 {
		return nil
	}
	available, err := tables(db)
	if err != nil {
		return err
	}
	type request struct {
		ID    string `json:"id"`
		User  string `json:"uid"`
		Code  string `json:"code"`
		Start string `json:"first_day"`
		End   string `json:"last_day"`
	}
	inputs := make([]request, len(rows))
	byID := map[string]*evaluation{}
	wanted := map[string]bool{}
	for i := range rows {
		row := &rows[i]
		inputs[i] = request{row.ID, row.UserID, row.MetricCode, row.PeriodStart, row.PeriodEnd}
		byID[row.ID] = row
		wanted[row.MetricCode] = true
		row.EvidenceRecords = []evidence{}
	}
	// 自定义指标仅使用预先定义的取数规则，不能将配置中的表名拼入 SQL。
	var custom []metric
	codes := make([]string, 0, len(wanted))
	for code := range wanted {
		codes = append(codes, code)
	}
	if err := db.Table("kpi_metric_definitions").Where("NOT builtin AND code IN ?", codes).Find(&custom).Error; err != nil {
		return err
	}
	for _, def := range custom {
		code := customSources[def.BehaviorSourceTable]
		if code == "" {
			continue
		}
		for i := range inputs {
			if inputs[i].Code == def.Code {
				inputs[i].Code = code
			}
		}
		wanted[code] = true
	}
	flags := map[string]bool{}
	enabled := func(k string) bool {
		if v, ok := flags[k]; ok {
			return v
		}
		flags[k] = m.enabled(db.Statement.Context, k)
		return flags[k]
	}
	var parts []string
	allowed := map[string]bool{}
	active := map[string]bool{}
	for _, s := range sources {
		if !wanted[s.code] || !enabled(s.feature) {
			continue
		}
		ready := true
		for _, rel := range strings.Fields(s.relations) {
			if !available[rel] || rel == "com_sales_contracts" && !enabled("commerce.salesContract") {
				ready = false
				break
			}
		}
		if !ready {
			continue
		}
		if s.code == "KPI_REPORT_ONTIME" && available["sys_work_calendar_days"] {
			s.join = strings.Replace(workdayJoin, weekdayFilter, calendarFilter, 1)
		}
		allowed[s.table] = true
		active[s.code] = true
		parts = append(parts, fmt.Sprintf("SELECT e.id,'%s',%s FROM (SELECT * FROM periods WHERE code='%s') e JOIN %s", s.table, s.fields, s.code, s.join))
	}
	// 快照保留派发当时的取数。关闭的业务不能通过历史原单穿透访问。
	for i, input := range inputs {
		if !active[input.Code] {
			rows[i].SystemActualValue = 0
			rows[i].Snapshot = "[]"
		}
	}
	if detail {
		for i := range rows {
			if rows[i].Snapshot == "" {
				continue
			}
			var snapshot []evidence
			if err := json.Unmarshal([]byte(rows[i].Snapshot), &snapshot); err != nil {
				return err
			}
			visible := []evidence{}
			for _, record := range snapshot {
				if allowed[record.Source] {
					visible = append(visible, record)
				}
			}
			raw, err := json.Marshal(visible)
			if err != nil {
				return err
			}
			rows[i].Snapshot = string(raw)
		}
	}
	if len(parts) == 0 {
		return nil
	}
	data, err := json.Marshal(inputs)
	if err != nil {
		return err
	}
	records := "'[]'"
	if detail {
		records = `coalesce(json_agg(json_build_object('id',doc,'source',src,'title',title,'date',day,'value',val,'denominator',den) ORDER BY day,src,doc) FILTER (WHERE doc IS NOT NULL),'[]')::text`
	}
	query := `WITH periods AS (
 SELECT *,first_day::timestamp AT TIME ZONE 'Asia/Shanghai' lo,(last_day+1)::timestamp AT TIME ZONE 'Asia/Shanghai' hi
 FROM jsonb_to_recordset(?::jsonb) AS x(id text,uid text,code text,first_day date,last_day date)),
 facts(eid,src,doc,title,day,val,den) AS (` + strings.Join(parts, " UNION ALL ") + `)
 SELECT eid AS id,sum(den) denominator,sum(val)::numeric/coalesce(nullif(sum(den),0),1) AS actual,` + records + ` AS records
 FROM facts GROUP BY eid`
	var result []struct {
		ID          string
		Actual      float64
		Denominator float64
		Records     string
	}
	if err = db.Raw(query, string(data)).Scan(&result).Error; err != nil {
		return err
	}
	rules := kpiRules{MaxUncappedRatePct: 130}
	if err := LoadBusinessRule(db, "kpi", &rules); err != nil {
		return err
	}
	for _, v := range result {
		r := byID[v.ID]
		r.ActualValue = v.Actual
		actual := v.Actual
		// 合同原始单据和历史快照保留元，销售模板按万元设定目标。
		if r.MetricCode == "KPI_CONTRACT_SIGNED" || r.MetricCode == "KPI_STRATEGIC_SIGNED" {
			actual /= 10000
		}
		r.Score = rules.score(r, actual)
		if detail {
			if err := json.Unmarshal([]byte(v.Records), &r.EvidenceRecords); err != nil {
				return err
			}
			// 金额加权指标的分子已乘 100，明细显示原单金额而非将分子直接标成百分比。
			for j := range r.EvidenceRecords {
				doc := &r.EvidenceRecords[j]
				if r.MetricCode == "KPI_REPORT_ONTIME" {
					status := "按时"
					if doc.Value == 0 {
						status = "补填"
					}
					doc.MetricValue = fmt.Sprintf("%s · 应填 %.0f 天", status, v.Denominator)
				}
				switch doc.Source {
				case "op_renewal_projects":
					doc.MetricValue = fmt.Sprintf("已续 %.2f / 应续 %.2f 元", doc.Value/100, doc.Denominator)
				case "KA产值":
					doc.MetricValue = fmt.Sprintf("产值 %.2f 元", doc.Value/100)
					if doc.Denominator > 0 {
						doc.MetricValue += fmt.Sprintf(" · 目标 %.2f 元", doc.Denominator)
					}
				}
			}
		}
	}
	return nil
}

type kpiRules struct {
	EnforceBaselineFloor bool
	MaxUncappedRatePct   float64
}

func (rules kpiRules) score(r *evaluation, actual float64) float64 {
	if (rules.EnforceBaselineFloor || r.MetricCode == "KPI_NET_MARGIN") && r.Baseline != nil && actual < *r.Baseline {
		return 0
	}
	rate := math.Max(0, divide(actual, r.Target))
	limit := rules.MaxUncappedRatePct / 100
	if limit <= 0 {
		limit = 1.3
	}
	if r.Capped {
		limit = 1
	}
	return math.Round(math.Min(limit, rate)*float64(r.Weight)*100) / 100
}
