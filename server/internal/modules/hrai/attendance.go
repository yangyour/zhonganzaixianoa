package hrai

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/synergy"
	"zhonganoa-server/internal/shared"
)

// 假勤列表、员工档案和人事首页只对可见的考勤记录核对外勤，不用日报推算出勤或缺勤。
func (m module) hrRecords(c *gin.Context, table string, q *gorm.DB) ([]gin.H, error) {
	if table == "hr_competency_assessments" {
		rows, err := records(q)
		if err != nil || len(rows) == 0 {
			return rows, err
		}
		rules, err := loadHR(m.db(c))
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			if scores, e := fiveScores(r["dimensions"]); e == nil {
				r["compositeScore"] = rules.composite(scores)
			}
		}
		return rows, nil
	}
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
	// 应出勤按自然月计算，手工记录的实际出勤保持原值。
	fields := "t.*"
	if q.Dialector.Name() == "postgres" {
		fields += `,(SELECT count(*) FROM generate_series(date_trunc('month',t.month::timestamp),
 date_trunc('month',t.month::timestamp)+interval '1 month - 1 day',interval '1 day') d(day)
 LEFT JOIN sys_work_calendar_days w ON w.work_date=d.day::date
 WHERE coalesce(w.day_type='WORKDAY',extract(isodow FROM d.day)<=5)) AS should_days`
	} else {
		filter := "CAST(strftime('%w',day) AS int) BETWEEN 1 AND 5"
		if m.db(c).Migrator().HasTable("sys_work_calendar_days") {
			filter = "coalesce((SELECT day_type='WORKDAY' FROM sys_work_calendar_days WHERE work_date=day)," + filter + ")"
		}
		fields += `,(WITH RECURSIVE dates(day) AS (SELECT date(t.month,'start of month') UNION ALL
 SELECT date(day,'+1 day') FROM dates WHERE day<date(t.month,'start of month','+1 month','-1 day'))
 SELECT count(*) FROM dates WHERE ` + filter + `) AS should_days`
	}
	if m.Features.IsEnabled(c.Request.Context(), "synergy.dailyReport") {
		const month = "substr(CAST(t.month AS text),1,7)"
		visible := q.Session(&gorm.Session{}).Select("t.employee_id," + month)
		visits := synergy.OnsiteDaysByMonth(m.db(c)).Where("(owner_id,report_month) IN (?)", visible)
		q = q.Joins("LEFT JOIN (?) AS v ON v.owner_id=t.employee_id AND v.report_month="+month, visits)
		fields += ",COALESCE(v.onsite_days,0) AS onsite_days"
	}
	return records(m.db(c).Table("(?) AS t", q.Select(fields)))
}
