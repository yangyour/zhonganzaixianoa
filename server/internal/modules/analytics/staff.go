package analytics

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"strconv"
	"strings"
	"zhonganoa-server/internal/response"
)

type staffQuery struct{ title, columns, sql string }

var staffQueries = map[string]staffQuery{
	"presales": {"售前业绩统计", "projectCount 支撑项目数 count,wonAmount 赢单支撑额(万) wan,winRate 赢单率 pct", `
 SELECT u.name "staffName",u.dept_name "deptName",count(*) "projectCount",
 sum(CASE WHEN p.stage='4-1' THEN p.expected_amount ELSE 0 END)/10000 "wonAmount",
 100.0*count(*) FILTER(WHERE p.stage='4-1')/count(*) "winRate"
 FROM staff u JOIN sal_projects p ON p.pre_sales_owner_id=u.id,cfg WHERE p.created_at>=lo AND p.created_at<hi GROUP BY u.id,u.name,u.dept_name`},
	"aftersales": {"售后业绩统计", "deliveryCount 完成交付数 count,pocCount 测试数 count,ticketClosed 闭环工单数 count", `
 SELECT u.name "staffName",u.dept_name "deptName",
 (SELECT count(*) FROM del_pmp_orders WHERE tech_lead_id=u.id AND order_type='DELIVERY' AND pmp_stage='完成' AND updated_at>=lo AND updated_at<hi) "deliveryCount",
 (SELECT count(*) FROM del_pmp_orders WHERE tech_lead_id=u.id AND order_type='POC_TEST' AND created_at>=lo AND created_at<hi) "pocCount",
 (SELECT count(*) FROM srv_tickets_400 WHERE assignee_id=u.id AND closed_at>=lo AND closed_at<hi) "ticketClosed"
 FROM staff u,cfg WHERE EXISTS(SELECT 1 FROM del_pmp_orders WHERE tech_lead_id=u.id) OR EXISTS(SELECT 1 FROM srv_tickets_400 WHERE assignee_id=u.id)`},
	"commerce": {"商务业绩统计", "salesCount 经办销售单 count,abnormalHandled 异常单 count,collectionAmount 核销回款额(万) wan", `
 SELECT u.name "staffName",u.dept_name "deptName",
 (SELECT count(*) FROM com_sales_contracts WHERE commerce_handler_id=u.id AND created_at>=lo AND created_at<hi) "salesCount",
 (SELECT count(*) FROM com_sales_contracts WHERE commerce_handler_id=u.id AND is_abnormal AND created_at>=lo AND created_at<hi) "abnormalHandled",
 (SELECT coalesce(sum(amount),0)/10000 FROM fin_receipt_verifications WHERE operator_id=u.id AND created_at>=lo AND created_at<hi) "collectionAmount"
 FROM staff u,cfg WHERE EXISTS(SELECT 1 FROM com_sales_contracts WHERE commerce_handler_id=u.id) OR EXISTS(SELECT 1 FROM fin_receipt_verifications WHERE operator_id=u.id)`},
	"sales_perf": {"销售业绩报表", "targetAmount 目标(万) wan,signedAmount 签约(万) wan,receivedAmount 实收回款(万) wan,achievePct 达成率 pct", `
 SELECT name "staffName",dept_name "deptName",target "targetAmount",amount "signedAmount",received "receivedAmount",coalesce(amount*100/nullif(target,0),0) "achievePct" FROM sales`},
	"sales_profit": {"销售利润排名", "signedAmount 签约额(万) wan,costAmount 采购及资金成本(万) wan,netProfit 扣减后毛利(万) wan,profitRate 毛利率 pct", `
 SELECT u.name "staffName",u.dept_name "deptName",sum(s.total_amount)/10000 "signedAmount",
 sum(cost)/10000 "costAmount",sum(s.total_amount-cost)/10000 "netProfit",sum(s.total_amount-cost)*100/sum(s.total_amount) "profitRate"
 FROM staff u JOIN deals s ON s.owner_id=u.id CROSS JOIN LATERAL(SELECT s.funding_interest+s.training_fee+coalesce(sum(total_amount),0) cost FROM com_purchase_orders WHERE contract_id=s.id AND status NOT IN ('已作废','已取消')) c
 GROUP BY u.id,u.name,u.dept_name ORDER BY "netProfit" DESC`},
	"perf_yoy": {"业绩同比分析", "lastYearAmount 去年同期(万) wan,thisYearAmount 本年实绩(万) wan,deltaAmount 同比增量(万) wan,yoyPct 同比增长率 signed_pct", `
 SELECT dept_name "staffName",dept_name "deptName",sum(previous) "lastYearAmount",sum(amount) "thisYearAmount",sum(amount-previous) "deltaAmount",coalesce(sum(amount-previous)*100/nullif(sum(previous),0),0) "yoyPct" FROM sales GROUP BY dept_id,dept_name`},
	"opp_yoy": {"商机同比分析", "lastOppCount 去年商机数 count,thisOppCount 本年商机数 count,oppAmount 本年商机额(万) wan,yoyPct 商机额同比 signed_pct", `
 SELECT u.name "staffName",u.dept_name "deptName",old_count "lastOppCount",new_count "thisOppCount",cur/10000 "oppAmount",coalesce((cur-prev)*100/nullif(prev,0),0) "yoyPct" FROM staff u JOIN (
 SELECT owner_id,count(*) FILTER(WHERE created_at<lo) old_count,count(*) FILTER(WHERE created_at>=lo) new_count,
 coalesce(sum(expected_amount) FILTER(WHERE created_at>=lo),0) cur,coalesce(sum(expected_amount) FILTER(WHERE created_at<lo),0) prev
 FROM sal_projects,cfg WHERE (created_at>=lo AND created_at<hi) OR (created_at>=lo-interval '1 year' AND created_at<hi-interval '1 year') GROUP BY owner_id
 ) p ON p.owner_id=u.id`},
	"team_group": {"小组情况分析", "headcount 在岗人数 count,targetAmount 目标(万) wan,actualAmount 完成(万) wan,perCapita 人均产值(万) wan,achievePct 达成率 pct", `
 SELECT dept_name "staffName",dept_name "deptName",count(*) headcount,sum(target) "targetAmount",sum(amount) "actualAmount",avg(amount) "perCapita",coalesce(sum(amount)*100/nullif(sum(target),0),0) "achievePct" FROM sales GROUP BY dept_id,dept_name`},
	"product_line": {"产品线销售统计", "dealCount 成交单数 count,signedAmount 实际签约(万) wan", `
 SELECT coalesce(nullif(p.product_line,''),nullif(s.brand,''),'未分类') "staffName",s.brand "deptName",count(*) "dealCount",sum(s.total_amount)/10000 "signedAmount"
 FROM deals s JOIN staff u ON s.owner_id=u.id LEFT JOIN sal_projects p ON p.id=s.project_id GROUP BY 1,2`},
}

func (m module) staffReport(c *gin.Context) {
	kind := c.Query("reportType")
	q, ok := staffQueries[kind]
	if !ok {
		response.BadRequest(c, "请选择报表")
		return
	}
	b, ok := m.prepare(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	required := map[string][]string{"presales": {"sales.projects"}, "opp_yoy": {"sales.projects"}, "aftersales": {"consign.pmpDelivery", "consign.ticket400"}, "commerce": {"commerce.salesContract", "commerce.finance"}, "sales_profit": {"commerce.salesContract", "commerce.purchase"}, "product_line": {"commerce.salesContract", "sales.projects"}}
	features := required[kind]
	if features == nil {
		features = []string{"commerce.salesContract", "target.management"}
	}
	for _, f := range features {
		if !m.enabled(ctx, f) {
			response.Forbidden(c, "此功能未开通")
			return
		}
	}
	if kind == "sales_profit" && !m.canViewMargin(c) {
		fail(c, errMarginDenied)
		return
	}
	columns := []gin.H{{"key": "staffName", "label": "人员"}, {"key": "deptName", "label": "部门"}}
	if kind == "team_group" || kind == "perf_yoy" {
		columns = []gin.H{{"key": "deptName", "label": "部门"}}
	}
	if kind == "product_line" {
		columns = []gin.H{{"key": "staffName", "label": "产品线"}, {"key": "deptName", "label": "品牌"}}
	}
	for _, def := range strings.Split(q.columns, ",") {
		parts := strings.Fields(def)
		columns = append(columns, gin.H{"key": parts[0], "label": parts[1], "format": parts[2], "align": "right"})
	}
	var raw []struct{ Payload string }
	err := m.db(c).Raw(`WITH cfg AS (SELECT ?::timestamptz lo,?::timestamptz hi,?::int yr,?::numeric factor),
 staff AS (?), deals AS (SELECT s.* FROM com_sales_contracts s,cfg WHERE `+signed+` AND coalesce(sealed_at,created_at)>=lo AND coalesce(sealed_at,created_at)<hi),
 sales AS (SELECT u.*,coalesce(t.product_target_wan+t.renew_target_wan+t.strategic_target_wan,0)*factor target,
 coalesce(d.amount,0) amount,coalesce(d.received,0) received,
 (SELECT coalesce(sum(total_amount),0)/10000 FROM com_sales_contracts WHERE owner_id=u.id AND `+signed+` AND coalesce(sealed_at,created_at)>=lo-interval '1 year' AND coalesce(sealed_at,created_at)<hi-interval '1 year') previous
 FROM staff u CROSS JOIN cfg LEFT JOIN tgt_sales_targets t ON t.owner_id=u.id AND t.year=yr
 LEFT JOIN (SELECT owner_id,sum(total_amount)/10000 amount,sum(received_amount)/10000 received FROM deals GROUP BY owner_id)d ON d.owner_id=u.id)
 SELECT row_to_json(r)::text payload FROM (`+q.sql+`)r`, b.Start, b.End, b.Year, b.Factor, b.People.Where("u.status='active'")).Scan(&raw).Error
	if err != nil {
		fail(c, err)
		return
	}
	rows := []gin.H{}
	depts := []string{}
	staff := []string{}
	for _, v := range raw {
		var row gin.H
		if err = json.Unmarshal([]byte(v.Payload), &row); err != nil {
			fail(c, err)
			return
		}
		name, _ := row["staffName"].(string)
		dept, _ := row["deptName"].(string)
		staff = addOption(staff, name)
		depts = addOption(depts, dept)
		if matchesFilter(c.Query("deptId"), dept) && matchesFilter(c.Query("userId"), name) {
			rows = append(rows, row)
		}
	}
	response.OK(c, gin.H{"reportType": kind, "title": q.title, "columns": columns, "rows": rows, "departments": depts, "staffs": staff, "summary": []gin.H{{"label": "记录数", "value": strconv.Itoa(len(rows))}}})
}
