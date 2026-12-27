package serviceticket

import (
	"testing"
	"time"
)

func TestSLAPhases(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	response, resolve := start.Add(15*time.Minute), start.Add(4*time.Hour)
	row := Ticket{Status: "待受理", CreatedAt: start, ResponseDeadlineAt: &response, ResolveDeadlineAt: &resolve}
	check := func(minute int, status string, remaining int) {
		t.Helper()
		row.updateSLA(start.Add(time.Duration(minute) * time.Minute))
		if row.SLAStatus != status || row.SLARemainingMinutes != remaining {
			t.Fatal(minute, row.SLAStatus, row.SLARemainingMinutes)
		}
	}
	check(1, "NORMAL", 14)
	check(12, "WARNING", 3)
	check(16, "OVERDUE", -1)
	row.FirstRespondedAt = &response
	check(16, "NORMAL", 224)
	check(241, "OVERDUE", -1)
	row.ClosedAt = &resolve
	check(300, "MET", 0)
	late := response.Add(time.Second)
	row.FirstRespondedAt = &late
	check(300, "OVERDUE", 0)
	if ticketLimit("高危", nil).ResolveHours != 8 || ticketLimit("常规", nil).ResponseMinutes != 120 {
		t.Fatal("priority mapping")
	}
}

func TestSLAConfiguredCreation(t *testing.T) {
	d := fixture(t)
	db := d.DB
	must(t, db.Exec(`CREATE TABLE IF NOT EXISTS sys_business_rule_sets(rule_key text PRIMARY KEY,payload text);
 CREATE TABLE sys_numbering_rules(biz_type text,prefix text,date_format text,separator text,seq_digits int);
 CREATE TABLE sys_numbering_counters(stem text PRIMARY KEY,last_value bigint);
 INSERT INTO sys_numbering_rules VALUES ('ticket_400','TX','NONE','_',4);
 INSERT INTO sys_business_rule_sets(rule_key,payload) VALUES ('serviceticket','{"slaByPriority":[{"priority":"紧急","responseMinutes":9,"resolveHours":2}]}')
 ON CONFLICT(rule_key) DO UPDATE SET payload=excluded.payload`).Error)
	r := router(d)
	row := result[Ticket](t, request(r, "POST", "/400", `{"title":"网络异常","customerId":"crm:002082","priority":"紧急"}`, ""))
	if row.TicketNo != "TX_0001" || row.ResponseDeadlineAt == nil || row.ResolveDeadlineAt == nil || row.ResponseDeadlineAt.Sub(row.CreatedAt) != 9*time.Minute || row.ResolveDeadlineAt.Sub(row.CreatedAt) != 2*time.Hour || row.FirstRespondedAt != nil {
		t.Fatal(row)
	}
	path := "/400/" + row.ID
	accepted := result[Ticket](t, request(r, "PUT", path, `{"status":"处理中"}`, ""))
	got := result[Ticket](t, request(r, "GET", path, "", ""))
	if accepted.FirstRespondedAt == nil || got.FirstRespondedAt == nil || got.FirstRespondedAt.Sub(*accepted.FirstRespondedAt).Abs() > time.Microsecond || got.SLAStatus != "NORMAL" || got.SLARemainingMinutes != 120 {
		t.Fatal(got)
	}
}
