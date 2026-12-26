package hrai

import (
	"time"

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
	rows, err := records(q)
	if err != nil || len(rows) == 0 || !m.Features.IsEnabled(c.Request.Context(), "synergy.dailyReport") {
		return rows, err
	}
	reports := synergy.NewModule(&shared.Deps{DB: m.db(c)})
	for _, row := range rows {
		id, _ := row["employeeId"].(string)
		date, _ := row["month"].(string)
		month, err := time.Parse(time.DateOnly, date)
		if err != nil {
			return nil, err
		}
		days, err := reports.CountOnsiteDays(id, month.Format("2006-01"))
		if err != nil {
			return nil, err
		}
		row["onsiteDays"] = days
	}
	return rows, nil
}
