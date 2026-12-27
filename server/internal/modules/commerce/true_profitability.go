package commerce

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"math/big"
	"strings"
	"zhonganoa-server/internal/shared"
)

// ScaledYuan 使用整数分，乘法先扩位，再四舍五入到分。分母为零时比率为零。
func ScaledYuan(value Yuan, multiplier, divisor int64) Yuan {
	if divisor <= 0 {
		return 0
	}
	n := new(big.Int).Mul(big.NewInt(int64(value)), big.NewInt(multiplier))
	n.Add(n, big.NewInt(int64(n.Sign())*(divisor/2)))
	return Yuan(n.Quo(n, big.NewInt(divisor)).Int64())
}

type profitInput struct {
	Revenue, Purchase, Expense          money
	Presales, Delivery, Tickets, Budget int64 // 单位为 0.01 小时，1 人天 = 800
	Labor                               money
	Estimated                           bool
}

func (p profitInput) result(id string, show bool) gin.H {
	total := p.Presales + p.Delivery + p.Tickets
	summary := gin.H{"presalesDays": float64(p.Presales) / 800, "deliveryDays": float64(p.Delivery) / 800,
		"afterSalesTicketDays": float64(p.Tickets) / 800, "totalManDays": float64(total) / 800, "budgetManDays": float64(p.Budget) / 800,
		"manDayOverrunWarning": p.Budget > 0 && total > p.Budget, "totalLaborCost": nil, "deliveryEstimated": p.Estimated}
	out := gin.H{"targetId": id, "masked": !show, "laborSummary": summary, "revenueExclTax": nil, "purchaseCostExclTax": nil,
		"grossProfit": nil, "grossMarginPct": nil, "reimbursedExpense": nil, "afterExpenseProfit": nil, "afterExpenseMarginPct": nil,
		"trueOperatingProfit": nil, "trueOperatingMarginPct": nil}
	if show {
		gross := p.Revenue - p.Purchase
		after := gross - p.Expense
		net := after - p.Labor
		pct := func(n money) money { return ScaledYuan(n, 10000, int64(p.Revenue)) }
		summary["totalLaborCost"] = p.Labor
		out["revenueExclTax"], out["purchaseCostExclTax"], out["reimbursedExpense"] = p.Revenue, p.Purchase, p.Expense
		out["grossProfit"], out["grossMarginPct"] = gross, pct(gross)
		out["afterExpenseProfit"], out["afterExpenseMarginPct"] = after, pct(after)
		out["trueOperatingProfit"], out["trueOperatingMarginPct"] = net, pct(net)
	}
	return out
}

func (m module) profitability(project bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		db, u, id := m.db(c), shared.CurrentUser(c), c.Param("id")
		tenant := TenantID(u)
		sales := m.scoped(db, u).Where("coalesce(to_jsonb(c)->>'tenant_id','default')=?", tenant)
		var ref struct{ ProjectID string }
		var err error
		if project {
			cols := shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"}
			err = m.deps.Perm.ApplyDataScope(db.Table("sal_projects"), u, cols).Select("id AS project_id").
				Where("id=? AND coalesce(to_jsonb(sal_projects)->>'tenant_id','default')=?", id, tenant).Take(&ref).Error
			sales = sales.Where("c.project_id=? AND c.status IN ('已签约','已审批','已生效','履约中','已完成')", id)
		} else {
			sales = sales.Where("c.id=?", id)
			err = sales.Session(&gorm.Session{}).Select("c.project_id").Take(&ref).Error
		}
		if err != nil {
			reply(c, nil, err)
			return
		}
		enabled := func(k string) bool { return m.deps.Features.IsEnabled(c.Request.Context(), k) }
		show := m.unmasked(c)
		opt := profitOptions{purchase: show && enabled("commerce.purchase"), delivery: enabled("consign.pmpDelivery"), tickets: enabled("consign.ticket400"), hr: show && enabled("hr.core"), show: show}
		p, err := opt.load(db, sales, ref.ProjectID, tenant)
		reply(c, p.result(id, show), err)
	}
}

type profitOptions struct{ purchase, delivery, tickets, hr, show bool }

func (o profitOptions) load(db, sales *gorm.DB, project, tenant string) (profitInput, error) {
	var p profitInput
	// 只按关联单据取数。日报和项目报销在多合同项目内只汇总一次。
	parts := []string{`SELECT 'pre' kind,d.owner_id person,800::bigint units,0::bigint budget,false estimated
 FROM syn_daily_reports d,ref WHERE ref.project<>'' AND d.source_project_id=ref.project AND d.work_mode='现场上门'
 AND coalesce(to_jsonb(d)->>'tenant_id','default')=ref.tenant`}
	if o.delivery {
		parts = append(parts, `SELECT 'delivery',d.tech_lead_id,
   CASE WHEN d.actual_man_days>0 THEN (d.actual_man_days*800)::bigint
   ELSE coalesce(array_position(ARRAY['启动','执行','收尾','复核','推送','评价','完成'],d.pmp_stage)-1,0)*800 END,
   (d.budget_man_days*800)::bigint,d.actual_man_days=0 AND d.pmp_stage<>'启动'
   FROM del_pmp_orders d,ref WHERE coalesce(to_jsonb(d)->>'tenant_id','default')=ref.tenant AND
   (d.contract_id IN (SELECT id FROM sales) OR (d.contract_id='' AND ref.project<>'' AND d.project_id=ref.project))`)
	}
	if o.tickets {
		parts = append(parts, `SELECT 'ticket',t.assignee_id,(t.work_hours*100)::bigint,0,false FROM srv_tickets_400 t,ref
   WHERE t.work_hours>0 AND coalesce(to_jsonb(t)->>'tenant_id','default')=ref.tenant AND EXISTS(
   SELECT 1 FROM sales s WHERE s.customer_id=t.customer_id AND
   CASE WHEN coalesce(to_jsonb(t)->>'contract_id','')<>'' THEN to_jsonb(t)->>'contract_id'=s.id
   ELSE t.created_at>=coalesce(s.sealed_at,s.created_at) AND (s.due_date IS NULL OR (t.created_at AT TIME ZONE 'Asia/Shanghai')::date<=s.due_date) END)`)
	}
	revenue, expense, purchase := "0", "0", "0"
	if o.show {
		revenue = `(SELECT coalesce(sum(s.total_amount-coalesce(
   (SELECT sum(i.quantity*i.unit_price*i.tax_rate/(100+i.tax_rate)) FROM com_sales_contract_items i WHERE i.contract_id=s.id HAVING max(i.tax_rate)>0),
   (SELECT sum(f.amount*f.tax_rate/(100+f.tax_rate)) FROM fin_invoices f WHERE f.contract_id=s.id AND f.purchase_order_id IS NULL AND coalesce(to_jsonb(f)->>'tenant_id','default')=ref.tenant),0)),0)
   FROM sales s,ref)`
		expense = `(SELECT coalesce(sum(e.amount),0) FROM syn_expense_accounts e,ref WHERE ref.project<>'' AND e.project_id=ref.project
   AND coalesce(to_jsonb(e)->>'tenant_id','default')=ref.tenant AND e.status IN ('已审批','已打款','已报销','审批通过','已通过'))`
	}
	if o.purchase {
		purchase = `(SELECT coalesce(sum(p.total_amount-coalesce((SELECT sum(f.amount*f.tax_rate/(100+f.tax_rate)) FROM fin_invoices f
   WHERE f.purchase_order_id=p.id AND f.contract_id=p.contract_id AND coalesce(to_jsonb(f)->>'tenant_id','default')=ref.tenant),0)),0)
   FROM com_purchase_orders p,ref WHERE p.contract_id IN (SELECT id FROM sales) AND coalesce(to_jsonb(p)->>'tenant_id','default')=ref.tenant
   AND ` + activeOrder + ` AND p.status IN ('待入库','部分入库','已入库','待出库','已出库','已完成'))`
	}
	track, grade, join := "'交付序列'::text", "'标准'::text", ""
	if o.hr {
		join = " LEFT JOIN hr_employee_archives h ON h.id=w.person AND coalesce(to_jsonb(h)->>'tenant_id','default')=ref.tenant"
		track = `CASE WHEN h.track IN ('售前序列','交付序列','销售序列','售后序列') THEN h.track
   WHEN w.kind='pre' THEN '售前序列' WHEN w.kind='ticket' THEN '售后序列' ELSE '交付序列' END`
		grade = `CASE WHEN h.title ~ '高级|专家|首席' THEN '专家/高级' WHEN h.title ~ '中级|骨干' THEN '中级/骨干' ELSE '标准' END`
	}
	rate := "0::numeric"
	if o.show {
		rate = `coalesce((SELECT daily_cost_yuan FROM sys_labor_cost_rates r WHERE r.tenant_id=ref.tenant AND r.role_track=w.track
    AND r.grade_level IN (w.grade,'标准') ORDER BY r.grade_level=w.grade DESC LIMIT 1),
    CASE w.track WHEN '售前序列' THEN 1200 WHEN '售后序列' THEN 800 ELSE 1000 END)`
	}
	query := `WITH ref AS(SELECT ?::text AS project,?::text AS tenant),sales AS (?), work AS (` + strings.Join(parts, " UNION ALL ") + `),
 classified AS (SELECT w.*,` + track + ` AS track,` + grade + ` AS grade FROM work w CROSS JOIN ref` + join + `),
 grouped AS (SELECT kind,track,grade,sum(units)::bigint AS units,sum(budget)::bigint AS budget,bool_or(estimated) AS estimated
 FROM classified GROUP BY kind,track,grade),
 totals AS (SELECT round(` + revenue + `,2) revenue,round(` + expense + `,2) expense,round(` + purchase + `,2) purchase)
 SELECT totals.*,w.kind,w.units,w.budget,w.estimated,` + rate + ` AS daily FROM totals CROSS JOIN ref LEFT JOIN grouped w ON true`
	var rows []struct {
		Revenue, Expense, Purchase, Daily money
		Kind                              string
		Units, Budget                     int64
		Estimated                         bool
	}
	if err := db.Raw(query, project, tenant, sales).Scan(&rows).Error; err != nil {
		return p, err
	}
	for _, r := range rows {
		p.Revenue, p.Expense, p.Purchase = r.Revenue, r.Expense, r.Purchase
		p.Budget += r.Budget
		p.Estimated = p.Estimated || r.Estimated
		switch r.Kind {
		case "delivery":
			p.Delivery += r.Units
		case "pre":
			p.Presales += r.Units
		case "ticket":
			p.Tickets += r.Units
		}
		p.Labor += ScaledYuan(r.Daily, r.Units, 800)
	}
	return p, nil
}
