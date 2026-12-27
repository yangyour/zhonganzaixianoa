package analytics

import (
	"database/sql"
	"encoding/json"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type calendarRules struct {
	DailyReportDeadline     string `json:"dailyReportDeadline"`
	DailyReportBackfillDays int    `json:"dailyReportBackfillDays"`
	AutoRemindMissingReport bool   `json:"autoRemindMissingReport"`
}
type calendarDay struct {
	Date    string `json:"date" gorm:"column:work_date"`
	DayType string `json:"dayType"`
	Label   string `json:"label"`
	Year    int    `json:"-"`
}
type calendarPayload struct {
	calendarRules
	Year int           `json:"year"`
	Days []calendarDay `json:"days"`
}

func (p *calendarPayload) valid() bool {
	clock, err := time.Parse("15:04", p.DailyReportDeadline)
	if err != nil || clock.Format("15:04") != p.DailyReportDeadline || p.DailyReportBackfillDays < 0 || p.Year < 1 || p.Year > 9999 || p.Days == nil || len(p.Days) > 366 {
		return false
	}
	seen := map[string]bool{}
	for i, d := range p.Days {
		date, err := time.Parse(time.DateOnly, d.Date)
		if err != nil || date.Year() != p.Year || seen[d.Date] || d.DayType != "HOLIDAY" && d.DayType != "WORKDAY" {
			return false
		}
		seen[d.Date] = true
		p.Days[i].Year = p.Year
	}
	return true
}

func (m module) calendar(c *gin.Context) {
	u := shared.CurrentUser(c)
	if u == nil || u.ID == "" {
		response.Unauthorized(c, "请先登录")
		return
	}
	db := m.db(c)
	var p calendarPayload
	if c.Request.Method == "GET" {
		year, err := strconv.Atoi(c.DefaultQuery("year", strconv.Itoa(time.Now().In(shanghai).Year())))
		if err != nil || year < 1 || year > 9999 {
			response.BadRequest(c, "年份无效")
			return
		}
		p.Year, p.Days = year, []calendarDay{}
		p.calendarRules = calendarRules{"20:00", 7, true}
		err = db.Transaction(func(tx *gorm.DB) error {
			if e := LoadBusinessRule(tx, "calendar", &p.calendarRules); e != nil {
				return e
			}
			return tx.Table("sys_work_calendar_days").Select("CAST(work_date AS text) AS work_date,day_type,label").Where("year=?", year).Order("work_date").Find(&p.Days).Error
		}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
		if err != nil {
			response.ServerError(c, "读取工作日历失败")
			return
		}
	} else {
		if !u.IsAdmin {
			response.Forbidden(c, "仅管理员可修改工作日历")
			return
		}
		if c.ShouldBindJSON(&p) != nil || !p.valid() {
			response.BadRequest(c, "请检查年份、日期和日报设置")
			return
		}
		raw, _ := json.Marshal(p.calendarRules)
		err := db.Transaction(func(tx *gorm.DB) error {
			// 先锁定全局日报配置，再替换日期，避免两次并发保存混入彼此的日期。
			if e := tx.Exec(`INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload,updated_by,updated_at)
    VALUES ('calendar','工作日历',?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(rule_key) DO UPDATE SET payload=excluded.payload,version=sys_business_rule_sets.version+1,
    updated_by=excluded.updated_by,updated_at=excluded.updated_at`, string(raw), u.ID).Error; e != nil {
				return e
			}
			if e := tx.Exec("DELETE FROM sys_work_calendar_days WHERE year=?", p.Year).Error; e != nil {
				return e
			}
			if len(p.Days) == 0 {
				return nil
			}
			return tx.Table("sys_work_calendar_days").CreateInBatches(&p.Days, 150).Error
		})
		if err != nil {
			response.ServerError(c, "保存工作日历失败")
			return
		}
		if m.deps.Audit != nil {
			m.deps.Audit.Record(c.Request.Context(), u, "calendar", "update", strconv.Itoa(p.Year), gin.H{"days": len(p.Days), "rules": p.calendarRules}, c.ClientIP())
		}
	}
	response.OK(c, p)
}
