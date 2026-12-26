package hrai

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/synergy"
	"zhonganoa-server/internal/shared"
)

// 假勤列表、员工档案和人事首页只对可见的考勤记录核对外勤，不用日报推算出勤或缺勤。
func (m module) hrRecords(c *gin.Context, table string, q *gorm.DB) ([]gin.H, error) {
	if table != "hr_attendance_monthly" {
		return records(q)
	}
	u := shared.CurrentUser(c)
	if !isHR(u) || m.Perm == nil && !u.IsAdmin {
		q = q.Where("t.employee_id=?", u.ID)
	}
	if m.Perm != nil {
		const owner = "t.employee_id"
		q = m.Perm.ApplyDataScope(q, u, shared.ScopeColumns{
			OwnerCol: owner, SalesCol: owner, PreSalesCol: owner, AfterSalesCol: owner, CollabArrayCol: owner,
		})
	}
	if !m.Features.IsEnabled(c.Request.Context(), "synergy.dailyReport") {
		return records(q)
	}
	// 保留精确的员工和月份组合。先限制日报的汇总范围，再左连接保留零外勤的考勤行。
	const month = "substr(CAST(t.month AS text),1,7)"
	visible := q.Session(&gorm.Session{}).Select("t.employee_id," + month)
	visits := synergy.OnsiteDaysByMonth(m.db(c)).Where("(owner_id,report_month) IN (?)", visible)
	joined := q.Joins("LEFT JOIN (?) AS v ON v.owner_id=t.employee_id AND v.report_month="+month, visits).
		Select("t.*,COALESCE(v.onsite_days,0) AS onsite_days")
	return records(m.db(c).Table("(?) AS t", joined))
}
