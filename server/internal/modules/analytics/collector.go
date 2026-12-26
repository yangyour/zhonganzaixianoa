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
const kaJoin = `crm_customers c ON c.owner_id=e.uid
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
	{"KPI_STRATEGIC_SIGNED", "commerce.salesContract", "com_sales_contracts", "com_sales_contracts", contractFields,
		contractJoin + ` AND coalesce((SELECT l.is_strategic FROM tgt_sales_targets t
 JOIN tgt_sales_product_lines l ON l.target_id=t.id WHERE t.owner_id=c.owner_id AND l.brand=c.brand
 AND t.year=extract(year FROM coalesce(c.sealed_at,c.created_at) AT TIME ZONE 'Asia/Shanghai')),
 c.brand IN ('华为','深信服','IP-guard','IPG'))`},
	{"KPI_RECEIPT_VERIFIED", "commerce.finance", "fin_receipt_verifications com_sales_contracts", "fin_receipt_verifications",
		`v.id,c.contract_no,v.created_at::date,v.amount/10000,0`,
		`com_sales_contracts c ON c.owner_id=e.uid JOIN fin_receipt_verifications v ON v.contract_id=c.id AND v.created_at>=e.lo AND v.created_at<e.hi`},
	{"KPI_NET_MARGIN", "sales.priceApproval", "sal_price_approvals", "sal_price_approvals",
		`a.id,a.approval_no,a.created_at::date,a.net_margin,0`,
		`sal_price_approvals a ON a.owner_id=e.uid AND a.status='approved' AND a.created_at>=e.lo AND a.created_at<e.hi`},
	{"dailyReportCount", "synergy.dailyReport", "syn_daily_reports", "syn_daily_reports", `r.id,r.plan_content,r.report_date,1,0`, reportJoin},
	{"KPI_ONSITE_VISITS", "synergy.dailyReport", "syn_daily_reports", "syn_daily_reports",
		`r.id,r.plan_content,r.report_date,(row_number() OVER (PARTITION BY e.id,r.report_date ORDER BY r.created_at,r.id)=1)::int,0`, reportJoin + ` AND r.work_mode='现场上门' AND r.status='已闭环'`},
	{"KPI_PROJECT_FOLLOWS", "sales.projects", "sal_project_follow_logs", "sal_project_follow_logs",
		`f.id::text,f.content,f.created_at::date,1,0`,
		`sal_project_follow_logs f ON f.actor_id=e.uid AND f.created_at>=e.lo AND f.created_at<e.hi
 AND f.action IN ('advance','follow','跟进') AND btrim(f.content)<>''`},
	{"KPI_NEW_PROJECTS", "sales.projects", "sal_projects", "sal_projects",
		`p.id,p.name,p.created_at::date,1,0`,
		`sal_projects p ON p.owner_id=e.uid AND p.created_at>=e.lo AND p.created_at<e.hi`},
	{"KPI_REPORT_ONTIME", "synergy.dailyReport", "syn_daily_reports", "syn_daily_reports",
		`r.id,r.plan_content,r.report_date,100*((r.created_at AT TIME ZONE 'Asia/Shanghai')::date<=r.report_date)::int,1`, reportJoin},
	{"KPI_PRESALES_WIN", "sales.projects", "sal_projects sal_project_analyses", "sal_projects",
		`p.id,p.name,p.created_at::date,100*coalesce(k.elements_json @> '{"an-tech":{"achieved":true}}',false)::int,1`,
		`sal_projects p ON p.pre_sales_owner_id=e.uid AND p.created_at>=e.lo AND p.created_at<e.hi
 LEFT JOIN sal_project_analyses k ON k.project_id=p.id`},
	{"KPI_PRESALES_WIN_AMT", "sales.projects", "sal_projects", "sal_projects",
		`p.id,p.project_no,p.stage_entered_at::date,p.expected_amount/10000,0`,
		`sal_projects p ON p.pre_sales_owner_id=e.uid AND p.stage='4-1' AND p.stage_entered_at>=e.lo AND p.stage_entered_at<e.hi`},
	{"KPI_PROPOSAL_ARCHIVED", "sales.projects", "sal_project_attachments", "sal_project_attachments",
		`a.id,a.file_name,a.uploaded_at::date,1,0`,
		`sal_project_attachments a ON a.uploaded_by=e.uid AND a.uploaded_at>=e.lo AND a.uploaded_at<e.hi
 AND a.file_name ~* '(方案|proposal)'`},
	{"KPI_TRAINING_SESSIONS", "synergy.expense", "syn_business_trainings", "syn_business_trainings",
		`t.id,t.topic,t.date,1,0`,
		`syn_business_trainings t ON t.owner_id=e.uid AND t.date BETWEEN e.first_day AND e.last_day`},
	// 无计划交付日的单据不计入按期率，不能借用合同回款到期日。
	{"KPI_PMP_ONTIME", "consign.pmpDelivery", "del_pmp_orders", "del_pmp_orders",
		`p.id,p.order_no,p.updated_at::date,100*(to_char(p.updated_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD')<=p.handover_summary_json->>'dueDate')::int,1`,
		`del_pmp_orders p ON coalesce(nullif(p.tech_lead_id,''),p.owner_id)=e.uid AND p.order_type='DELIVERY'
 AND p.pmp_stage='完成' AND p.updated_at>=e.lo AND p.updated_at<e.hi
 AND p.handover_summary_json->>'dueDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`},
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
		`p.id,p.renewal_no,p.service_end,100*(p.stage IN ('已签约','已续签','续签成功','签约','成交','已成交','已续费'))::int,1`,
		`op_renewal_projects p ON p.owner_id=e.uid AND p.service_end BETWEEN e.first_day AND e.last_day`},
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
		records = `json_agg(json_build_object('id',doc,'source',src,'title',title,'date',day,'value',val,'denominator',den) ORDER BY day,src,doc)::text`
	}
	query := `WITH periods AS (
 SELECT *,first_day::timestamp AT TIME ZONE 'Asia/Shanghai' lo,(last_day+1)::timestamp AT TIME ZONE 'Asia/Shanghai' hi
 FROM jsonb_to_recordset(?::jsonb) AS x(id text,uid text,code text,first_day date,last_day date)),
 facts(eid,src,doc,title,day,val,den) AS (` + strings.Join(parts, " UNION ALL ") + `)
 SELECT eid AS id,sum(val)::numeric/coalesce(nullif(sum(den),0),1) AS actual,` + records + ` AS records
 FROM facts GROUP BY eid`
	var result []struct {
		ID      string
		Actual  float64
		Records string
	}
	if err = db.Raw(query, string(data)).Scan(&result).Error; err != nil {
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
		rate := math.Max(0, divide(actual, r.Target))
		if r.Capped {
			rate = math.Min(1, rate)
		}
		r.Score = math.Round(rate*float64(r.Weight)*100) / 100
		if detail {
			if err := json.Unmarshal([]byte(v.Records), &r.EvidenceRecords); err != nil {
				return err
			}
		}
	}
	return nil
}
