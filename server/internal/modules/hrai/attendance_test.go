package hrai

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func TestAttendanceViews(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	for _, q := range []string{
		`INSERT INTO hr_employee_archives(id,name,dept_id,track) VALUES('user:wanghy','甲','sales','销售'),('user:fangm','乙','sales','销售')`,
		`INSERT INTO hr_attendance_monthly(id,employee_id,days) VALUES ('a','user:wanghy',18.5),('b','user:fangm',21)`,
		`INSERT INTO hr_payroll_slips(id,employee_id,base_salary,net_pay,published) VALUES('p','user:wanghy',8000,7500,1)`,
		`CREATE TABLE syn_daily_reports(owner_id text,report_month text,report_date text,work_mode text,status text)`,
		`INSERT INTO syn_daily_reports VALUES ('user:wanghy','2026-12','2026-12-01','现场上门','已闭环'),('user:fangm','2026-12','2026-12-02','现场上门','跟进中')`,
	} {
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	flags := featureFlags{"hr.core": true, "synergy.dailyReport": true}
	deps := &shared.Deps{DB: db, Features: flags, Perm: adminAllOrSelfScope{}}
	u := &shared.AuthUser{ID: "user:wanghy", Role: "sales", DataScope: shared.ScopeAll, IsDeptLead: true}
	call := testAPI(t, deps, u)
	for _, path := range []string{"/hr/bootstrap", "/hr/employees/user:wanghy/360"} {
		var got struct {
			Data struct{ Attendance []map[string]any }
		}
		if err := json.Unmarshal([]byte(call("GET", path, "", 200)), &got); err != nil {
			t.Fatal(err)
		}
		rows := got.Data.Attendance
		if len(rows) != 1 || rows[0]["employeeId"] != u.ID || rows[0]["days"] != 18.5 || rows[0]["onsiteDays"] != 1.0 || rows[0]["leaveDays"] != nil || rows[0]["absentDays"] != nil {
			t.Fatal("unexpected attendance", path)
		}
	}
	call("GET", "/hr/attendance?employeeId=user:fangm", "", 403)
	call("GET", "/hr/attendance/b", "", 404)
	call("GET", "/hr/employees/user:fangm/360", "", 403)
	call("PUT", "/hr/attendance/a", `{"onsiteDays":9}`, 403)
	u.Role = "HR"
	call("GET", "/hr/attendance/b", "", 404)
	if strings.Contains(call("GET", "/hr/attendance", "", 200), "user:fangm") {
		t.Fatal("HR data scope ignored")
	}
	u.IsAdmin = true
	if !strings.Contains(call("GET", "/hr/attendance/b", "", 200), `"onsiteDays":0`) {
		t.Fatal("open report counted")
	}
	flags["synergy.dailyReport"] = false
	if err := db.Exec("DROP TABLE syn_daily_reports").Error; err != nil {
		t.Fatal(err)
	}
	if strings.Contains(call("GET", "/hr/attendance/a", "", 200), "onsiteDays") {
		t.Fatal("disabled daily reports")
	}
	var n int64
	if err := db.Table("hr_payroll_slips").Where("id='p' AND base_salary=8000 AND net_pay=7500 AND published=1").Count(&n).Error; err != nil || n != 1 {
		t.Fatal("payroll changed")
	}
}

func TestAttendancePostgres(t *testing.T) {
	if os.Getenv("HRAI_TEST_PG") != "1" {
		t.Skip("set HRAI_TEST_PG=1 for PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGUser != "zhonganoa_app" || cfg.PGDatabase != "zhonganoa" {
		t.Fatal("unexpected test target")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("database unavailable")
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	defer tx.Rollback()
	run := func(q string) {
		t.Helper()
		if err := tx.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := "attendance_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	run("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema)
	migration, err := os.ReadFile("../../../migrations/005_synergy_portal_reports.sql")
	if err != nil {
		t.Fatal(err)
	}
	run(string(migration))
	calendar, err := os.ReadFile("../../../migrations/056_calendar_kpi_hr_ai_config.sql")
	if err != nil {
		t.Fatal(err)
	}
	run(string(calendar))
	run(`CREATE TABLE hr_attendance_monthly(id text PRIMARY KEY,employee_id text,month date,days numeric(4,1));
    INSERT INTO hr_attendance_monthly VALUES ('a','onsite-a','2028-02-01',19.5),('b','onsite-b','2028-02-01',22);
    INSERT INTO syn_daily_reports(id,owner_id,owner_name,dept_id,dept_name,report_date,report_month,work_type,work_mode,status,plan_content)
    SELECT id,owner,'甲','sales','销售',day::date,left(day,7),'拜访',mode,status,'测试' FROM (VALUES
        ('a1','onsite-a','2028-02-01','现场上门','已闭环'),('a2','onsite-a','2028-02-01','现场上门','已闭环'),
        ('a3','onsite-a','2028-02-29','现场上门','已闭环'),('a4','onsite-a','2028-02-02','现场上门','跟进中'),
        ('a5','onsite-a','2028-02-03','远程电话','已闭环'),('a6','onsite-a','2028-03-01','现场上门','已闭环'),
        ('b1','onsite-b','2028-02-04','现场上门','已闭环')) v(id,owner,day,mode,status);`)
	d := &shared.Deps{DB: tx, Features: featureFlags{"hr.core": true, "synergy.dailyReport": true}, Perm: adminAllOrSelfScope{}}
	call := testAPI(t, d, &shared.AuthUser{ID: "onsite-a"})
	var got struct{ Data []map[string]any }
	if err := json.Unmarshal([]byte(call("GET", "/hr/attendance?month=2028-02", "", 200)), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Data) != 1 || got.Data[0]["onsiteDays"] != 2.0 || got.Data[0]["days"] != 19.5 {
		t.Fatal("incorrect days or scope")
	}
	if err := json.Unmarshal([]byte(call("GET", "/hr/attendance?month=2028-03", "", 200)), &got); err != nil || len(got.Data) != 0 {
		t.Fatal("invented attendance")
	}
	run("UPDATE syn_daily_reports SET status='已闭环' WHERE id='a4'")
	if !strings.Contains(call("GET", "/hr/attendance/a", "", 200), `"onsiteDays":3`) {
		t.Fatal("closure not reflected")
	}
	var n int64
	if err := tx.Table("hr_attendance_monthly").Where("employee_id='onsite-a' AND days=19.5").Count(&n).Error; err != nil || n != 1 {
		t.Fatal("manual attendance changed")
	}
	// 额外员工只在三月有考勤。二月和三月的日报不能跨人或跨月混入。
	run(`INSERT INTO hr_attendance_monthly
        SELECT 'extra-'||n,'extra-'||n,date '2028-03-01',20 FROM generate_series(1,100) n;
        INSERT INTO syn_daily_reports(id,owner_id,owner_name,dept_id,dept_name,report_date,report_month,work_type,work_mode,status,plan_content)
        SELECT 'extra-'||n||'-'||m,'extra-'||n,'员工','sales','销售',make_date(2028,m,m),'2028-0'||m,'拜访','现场上门','已闭环','走访'
        FROM generate_series(1,100) n CROSS JOIN generate_series(2,3) m;`)
	var queries int
	countQuery := func(q *gorm.DB) {
		if !q.DryRun {
			queries++
		}
	}
	if err := tx.Callback().Query().After("gorm:query").Register("test:attendance_query", countQuery); err != nil {
		t.Fatal(err)
	}
	if err := tx.Callback().Row().After("gorm:row").Register("test:attendance_row", countQuery); err != nil {
		t.Fatal(err)
	}
	admin := testAPI(t, d, &shared.AuthUser{ID: "admin", IsAdmin: true})
	for _, tc := range []struct {
		path string
		size int
	}{{"/hr/attendance?employeeId=onsite-a", 1}, {"/hr/attendance?month=2028-03", 100}, {"/hr/attendance", 102}} {
		queries = 0
		if err := json.Unmarshal([]byte(admin("GET", tc.path, "", 200)), &got); err != nil {
			t.Fatal(err)
		}
		if queries != 1 || len(got.Data) != tc.size {
			t.Fatalf("rows=%d want=%d queries=%d", len(got.Data), tc.size, queries)
		}
		for _, row := range got.Data {
			want := 1.0
			if row["employeeId"] == "onsite-a" {
				want = 3
			}
			if row["onsiteDays"] != want {
				t.Fatal("cross-employee or cross-month count")
			}
		}
		t.Logf("attendance rows=%d SQL=%d", tc.size, queries)
	}
	queries = 0
	if err := json.Unmarshal([]byte(call("GET", "/hr/attendance", "", 200)), &got); err != nil || queries != 1 || len(got.Data) != 1 || got.Data[0]["employeeId"] != "onsite-a" {
		t.Fatal("batch widened scope", queries, err)
	}

}
