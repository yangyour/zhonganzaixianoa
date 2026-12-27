package analytics

import (
	"os"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"

	"zhonganoa-server/internal/shared"
)

func TestCalendarReplaceYear(t *testing.T) {
	db, e := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if e != nil {
		t.Fatal(e)
	}
	if e = db.Exec(`CREATE TABLE sys_work_calendar_days(work_date text PRIMARY KEY,year int,day_type text,label text);
 INSERT INTO sys_work_calendar_days VALUES ('2025-10-01',2025,'HOLIDAY','国庆'),('2026-01-01',2026,'HOLIDAY','元旦');
 CREATE TABLE sys_business_rule_sets(rule_key text PRIMARY KEY,rule_name text,payload text,version int DEFAULT 1,updated_by text,updated_at timestamp)`).Error; e != nil {
		t.Fatal(e)
	}
	d := &shared.Deps{DB: db}
	admin := router(d, &shared.AuthUser{ID: "a", IsAdmin: true})
	user := router(d, &shared.AuthUser{ID: "u"})
	const path = "/admin/rules/calendar"
	const body = `{"year":2026,"days":[{"date":"2026-01-04","dayType":"WORKDAY","label":"调休"}],"dailyReportDeadline":"19:30","dailyReportBackfillDays":0,"autoRemindMissingReport":true}`
	request(t, user, "PUT", path, body, 403)
	request(t, admin, "PUT", path, body, 200)
	request(t, admin, "PUT", path, `{"year":2026,"dailyReportDeadline":"19:30","days":[{"date":"2025-01-01","dayType":"HOLIDAY"}]}`, 400)
	request(t, admin, "PUT", path, `{"year":2026,"dailyReportDeadline":"19:30","days":[{"date":"2026-01-01","dayType":"HOLIDAY"},{"date":"2026-01-01","dayType":"WORKDAY"}]}`, 400)
	for _, year := range []string{"2025", "2026"} {
		p := decode[calendarPayload](t, request(t, user, "GET", "/rules/public/calendar?year="+year, "", 200))
		if len(p.Days) != 1 || p.DailyReportDeadline != "19:30" || p.DailyReportBackfillDays != 0 || !p.AutoRemindMissingReport || year == "2026" && p.Days[0].DayType != "WORKDAY" {
			t.Fatal(p)
		}
	}
}

func TestCalendarMigrations(t *testing.T) {
	db := postgresDB(t)
	for _, name := range []string{"055_delivery_sla_crm_rules", "056_calendar_kpi_hr_ai_config"} {
		raw, e := os.ReadFile("../../../migrations/" + name + ".sql")
		if e != nil {
			t.Fatal(e)
		}
		for i := 0; i < 2; i++ {
			if e = db.Exec(string(raw)).Error; e != nil {
				t.Fatal(e)
			}
		}
	}
	r := router(&shared.Deps{DB: db}, &shared.AuthUser{ID: "admin", IsAdmin: true})
	p := decode[calendarPayload](t, request(t, r, "GET", "/rules/public/calendar?year=2026", "", 200))
	if len(p.Days) != 39 || p.Days[0].Date != "2026-01-01" {
		t.Fatal(p)
	}
	request(t, r, "PUT", "/admin/rules/calendar", `{"year":2026,"days":[],"dailyReportDeadline":"21:00","dailyReportBackfillDays":1}`, 200)
	raw, e := os.ReadFile("../../../migrations/056_calendar_kpi_hr_ai_config.sql")
	if e != nil {
		t.Fatal(e)
	}
	if e = db.Exec(string(raw)).Error; e != nil {
		t.Fatal(e)
	}
	p = decode[calendarPayload](t, request(t, r, "GET", "/rules/public/calendar?year=2026", "", 200))
	if len(p.Days) != 0 || p.DailyReportDeadline != "21:00" {
		t.Fatal(p)
	}
}

func TestKPIRuleLimits(t *testing.T) {
	floor := 9.0
	r := evaluation{Weight: 30, Target: 10, Baseline: &floor}
	rules := kpiRules{true, 115}
	if rules.score(&r, 8) != 0 || rules.score(&r, 20) != 34.5 {
		t.Fatal("floor or cap")
	}
	rules.EnforceBaselineFloor = false
	r.Capped = true
	if rules.score(&r, 8) != 24 || rules.score(&r, 20) != 30 {
		t.Fatal("capped metric")
	}
}

func TestNumberTransaction(t *testing.T) {
	db, e := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if e != nil {
		t.Fatal(e)
	}
	now := time.Date(2026, 12, 31, 18, 0, 0, 0, time.UTC)
	if e = db.Exec(`CREATE TABLE sys_numbering_rules(biz_type text,prefix text,date_format text,separator text,seq_digits int);
 CREATE TABLE sys_numbering_counters(stem text PRIMARY KEY,last_value bigint);
 INSERT INTO sys_numbering_rules VALUES('delivery_order','项目','YYYYMMDD','_',4),('test_order','CS','YYYYMM','',5),('employee_no','A','NONE','-',4)`).Error; e != nil {
		t.Fatal(e)
	}
	for _, tc := range []struct{ kind, want string }{{"delivery_order", "项目_20270101_0001"}, {"test_order", "CS20270100001"}, {"employee_no", "A-0001"}, {"employee_no", "A-0002"}, {"ticket_400", "legacy"}} {
		if e = db.Transaction(func(tx *gorm.DB) error {
			n, err := NextBusinessNumber(tx, tc.kind, "legacy", now)
			if n != tc.want {
				t.Errorf("got %s, want %s", n, tc.want)
			}
			return err
		}); e != nil {
			t.Fatal(e)
		}
	}
}
