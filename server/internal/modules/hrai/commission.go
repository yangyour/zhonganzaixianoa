package hrai

import (
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func financeUser(u *shared.AuthUser) bool {
	return u != nil && (u.IsAdmin || hasRole(u, "finance", "财务主管", "财务职员"))
}
func validMonth(s string) bool { d, e := time.Parse("2006-01", s); return e == nil && d.Year() > 0 }

func commissionRows(q *gorm.DB) ([]gin.H, error) {
	rows, err := records(q)
	for _, r := range rows {
		r["evidence"] = r["evidenceJson"]
		delete(r, "evidenceJson")
	}
	return rows, err
}
func (m module) commissions(c *gin.Context) {
	month := c.Query("month")
	if !validMonth(month) {
		result(c, nil, errInvalid)
		return
	}
	q := m.db(c).Table("fin_commission_statements AS t").Where("period_month=?", month)
	u := shared.CurrentUser(c)
	if !financeUser(u) {
		q = q.Where("employee_id=?", u.ID)
	}
	rows, err := commissionRows(q)
	if !financeUser(u) && (m.Perm == nil || !m.Perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount")) {
		for _, r := range rows {
			r["evidence"] = []gin.H{}
		}
	}
	result(c, rows, err)
}

// 同项目多份合同时按合同总额分摊报销，再按每笔实收比例确认成本。
// 已开票部分剔除实际税额，未开票部分不推测税率。金额运算全部使用 numeric。
const generateSQL = `WITH invoice_tax AS (
 SELECT contract_id,purchase_order_id,sum(amount*tax_rate/(100+tax_rate)) tax
 FROM fin_invoices GROUP BY contract_id,purchase_order_id
), purchases AS (
 SELECT p.contract_id,sum(p.total_amount-coalesce(i.tax,0)) cost,
 jsonb_agg(p.id ORDER BY p.id) ids FROM com_purchase_orders p
 LEFT JOIN invoice_tax i ON i.purchase_order_id=p.id AND i.contract_id=p.contract_id
 WHERE p.status NOT IN ('待审批','审批中','未通过','已驳回','已撤回','已取消','已作废','作废') GROUP BY p.contract_id
), expenses AS (
 SELECT project_id,sum(amount) amount,jsonb_agg(id ORDER BY id) ids FROM syn_expense_accounts
 WHERE project_id<>'' AND status IN ('已审批','已打款','已报销','审批通过','已通过') GROUP BY project_id
), contracts AS (
 SELECT c.*,sum(total_amount) OVER (PARTITION BY project_id) project_amount
 FROM com_sales_contracts c WHERE status NOT IN ('已作废','作废','已驳回','已取消','待审批','审批中')
), receipts AS (
 SELECT v.id,v.amount,c.owner_id,c.owner_name,c.id contract_id,c.contract_no,c.customer_name,
 coalesce(a.track,'销售序列') track,coalesce(b.bank_flow_no,f.flow_no,v.id) flow_no,
 coalesce(b.trade_date,f.trade_date,(v.created_at AT TIME ZONE 'Asia/Shanghai')::date) paid,c.due_date,
 round(v.amount*(c.total_amount-coalesce(i.tax,0))/c.total_amount,2) revenue,
 round(v.amount*coalesce(p.cost,0)/c.total_amount,2) cost,
 round(v.amount*coalesce(e.amount,0)/c.project_amount,2) expense,
 coalesce(p.ids,'[]') purchase_ids,coalesce(e.ids,'[]') expense_ids
 FROM fin_receipt_verifications v JOIN contracts c ON c.id=v.contract_id
 LEFT JOIN fin_cash_flows f ON f.id=v.flow_id
 LEFT JOIN fin_bank_receipt_pool b ON b.id=v.bank_pool_id
 LEFT JOIN hr_employee_archives a ON a.id=c.owner_id
 LEFT JOIN purchases p ON p.contract_id=c.id LEFT JOIN expenses e ON e.project_id=c.project_id
 LEFT JOIN invoice_tax i ON i.contract_id=c.id AND i.purchase_order_id IS NULL
 WHERE (v.flow_id IS NULL OR f.direction='收款') AND c.owner_id<>''
), basis AS (
 SELECT *,CASE WHEN paid-due_date>90 THEN 0.7 WHEN paid-due_date>30 THEN 0.9 ELSE 1 END factor
 FROM receipts WHERE paid>=?::date AND paid<?::date+interval '1 month'
), profit AS (
 SELECT *,round((revenue-cost-expense)*factor,2) net FROM basis
), lines AS (
 SELECT *,round(net*?::numeric,2) bonus FROM profit
)
INSERT INTO fin_commission_statements AS st
 (id,period_month,employee_id,employee_name,role_track,collected_amount,realized_net_profit,commission_rate,commission_amount,status,evidence_json)
 SELECT gen_random_uuid()::text,?,owner_id,max(owner_name),max(track),sum(amount),sum(net),?,greatest(sum(bonus),0),'draft',
 jsonb_agg(jsonb_build_object('verificationId',id,'receiptFlowNo',flow_no,'contractId',contract_id,'contractNo',contract_no,
 'customerName',customer_name,'collectedDate',paid,'collectedAmount',amount,'revenueExclTax',revenue,
 'purchaseOrderIds',purchase_ids,'expenseIds',expense_ids,'purchaseCost',cost,'expenseDeduction',expense,
 'agingFactor',factor,'agingLabel',CASE factor WHEN 0.7 THEN '逾期超过90天' WHEN 0.9 THEN '逾期超过30天' ELSE '正常' END,
 'netProfit',net,'commissionAmount',bonus) ORDER BY paid,id)
 FROM lines GROUP BY owner_id
 ON CONFLICT(period_month,employee_id) DO UPDATE SET employee_name=excluded.employee_name,role_track=excluded.role_track,
 collected_amount=excluded.collected_amount,realized_net_profit=excluded.realized_net_profit,
 commission_rate=excluded.commission_rate,commission_amount=excluded.commission_amount,evidence_json=excluded.evidence_json
 WHERE st.status='draft' AND st.locked_at IS NULL`

func (m module) generateCommissions(c *gin.Context) {
	var in struct{ Month string }
	if c.ShouldBindJSON(&in) != nil || !validMonth(in.Month) {
		result(c, nil, errInvalid)
		return
	}
	var rows []gin.H
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", "zhonganoa:commission:"+in.Month).Error; e != nil {
			return e
		}
		// 与财务工作台的缺省比例一致。
		const rate = "0.12"
		first := in.Month + "-01"
		if e := tx.Exec(generateSQL, first, first, rate, in.Month, rate).Error; e != nil {
			return e
		}
		var e error
		rows, e = commissionRows(tx.Table("fin_commission_statements AS t").Where("period_month=?", in.Month))
		return e
	})
	result(c, rows, err)
}
func (m module) syncPayroll(c *gin.Context) {
	id := c.Param("id")
	var out gin.H
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var st struct {
			Status   string
			LockedAt *time.Time
		}
		if e := tx.Table("fin_commission_statements").Select("status,locked_at").Where("id=?", id).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&st).Error; e != nil {
			return e
		}
		if st.Status != "draft" || st.LockedAt != nil {
			return errConflict
		}
		r := tx.Exec(`UPDATE hr_payroll_slips p SET perf_bonus=coalesce(p.perf_bonus,0)+s.commission_amount,net_pay=NULL
 FROM fin_commission_statements s WHERE s.id=? AND s.employee_id=p.employee_id
 AND p.month=(s.period_month||'-01')::date AND NOT p.published`, id)
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected != 1 {
			return errConflict
		}
		if e := changed(tx.Exec("UPDATE fin_commission_statements SET status='synced',locked_by=?,locked_at=now() WHERE id=? AND status='draft'", shared.CurrentUser(c).ID, id)); e != nil {
			return e
		}
		rows, e := commissionRows(tx.Table("fin_commission_statements AS t").Where("id=?", id))
		if e != nil {
			return e
		}
		if len(rows) != 1 {
			return errConflict
		}
		out = rows[0]
		return nil
	})
	if err == errConflict {
		response.Fail(c, 409, 40901, "请检查提成锁定状态及当月未发放的工资条")
		return
	}
	result(c, out, err)
}
