package hrai

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/shared"
)

type employeeMetrics struct {
	ID               string  `json:"-"`
	ClientCount      int64   `json:"clientCount"`
	ChannelCount     int64   `json:"channelCount"`
	ProjectCount     int64   `json:"projectCount"`
	SignedWan        float64 `json:"signedWan"`
	PresalesProjects int64   `json:"presalesProjects"`
	DeliveryCount    int64   `json:"deliveryCount"`
	TicketCount      int64   `json:"ticketCount"`
	OnsiteDays       int64   `json:"onsiteDays"`
}

// 各维度先按员工聚合，避免客户、合同、工单之间的多对多连接放大实绩。
func (m module) oaMetrics(c *gin.Context) {
	u := shared.CurrentUser(c)
	db := m.db(c)
	staff := db.Table("hr_employee_archives").Select("id")
	if !isHR(u) {
		staff = staff.Where("id=?", u.ID)
	}
	if m.Perm != nil {
		staff = m.Perm.ApplyDataScope(staff, u, shared.ScopeColumns{OwnerCol: "id", SalesCol: "id", PreSalesCol: "id", AfterSalesCol: "id", CollabArrayCol: "id", DeptCol: "dept_id"})
	} else if !u.IsAdmin {
		staff = staff.Where("id=?", u.ID)
	}
	show := u.IsAdmin || m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount")
	rows := []employeeMetrics{}
	err := db.Raw(`WITH employees AS (?)
 SELECT e.id,coalesce(c.n,0) client_count,coalesce(ch.n,0) channel_count,coalesce(p.n,0) project_count,
 CASE WHEN ? THEN coalesce(s.signed,0)/10000 ELSE 0 END signed_wan,coalesce(ps.n,0) presales_projects,
 coalesce(d.n,0) delivery_count,coalesce(t.n,0)+coalesce(msp.n,0) ticket_count,coalesce(v.n,0) onsite_days
 FROM employees e
 LEFT JOIN (SELECT person AS owner_id,count(DISTINCT id) n FROM crm_customers CROSS JOIN LATERAL unnest(ARRAY[owner_id,pre_sales_owner_id,delivery_owner_id]) person GROUP BY person)c ON c.owner_id=e.id
 LEFT JOIN (SELECT owner_id,count(*) n FROM chn_partners GROUP BY owner_id)ch ON ch.owner_id=e.id
 LEFT JOIN (SELECT person AS owner_id,count(DISTINCT id) n FROM sal_projects CROSS JOIN LATERAL unnest(ARRAY[owner_id,pre_sales_owner_id,delivery_owner_id]) person GROUP BY person)p ON p.owner_id=e.id
 LEFT JOIN (SELECT pre_sales_owner_id,count(*) n FROM sal_projects GROUP BY pre_sales_owner_id)ps ON ps.pre_sales_owner_id=e.id
 LEFT JOIN (SELECT owner_id,sum(total_amount) signed FROM com_sales_contracts WHERE status IN ('已签约','已生效','履约中','已完成') GROUP BY owner_id)s ON s.owner_id=e.id
 LEFT JOIN (SELECT person AS tech_lead_id,count(DISTINCT id) n FROM del_pmp_orders CROSS JOIN LATERAL unnest(ARRAY[owner_id,tech_lead_id]) person WHERE order_type='DELIVERY' GROUP BY person)d ON d.tech_lead_id=e.id
 LEFT JOIN (SELECT assignee_id,count(*) n FROM srv_tickets_400 GROUP BY assignee_id)t ON t.assignee_id=e.id
 LEFT JOIN (SELECT min(a.id) employee_id,count(DISTINCT t.id) n FROM srv_msp_synced_tickets t JOIN hr_employee_archives a ON a.name=t.engineer_name GROUP BY a.name HAVING count(DISTINCT a.id)=1)msp ON msp.employee_id=e.id
 LEFT JOIN (SELECT owner_id,count(DISTINCT report_date) n FROM syn_daily_reports WHERE work_mode='现场上门' AND status='已闭环' AND report_month=to_char(now() AT TIME ZONE 'Asia/Shanghai','YYYY-MM') GROUP BY owner_id)v ON v.owner_id=e.id`, staff, show).Scan(&rows).Error
	data := make(map[string]employeeMetrics, len(rows))
	for _, r := range rows {
		data[r.ID] = r
	}
	result(c, data, err)
}
