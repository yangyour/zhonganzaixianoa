package serviceticket

import (
	"github.com/google/uuid"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAlertStormConcurrent(t *testing.T) {
	d := fixture(t)
	for _, query := range []string{
		"ALTER TABLE crm_customer_assets ADD COLUMN gateway_id text DEFAULT 'g1'",
		"ALTER TABLE crm_customers ADD COLUMN delivery_owner_id text DEFAULT 'eng'",
		`INSERT INTO crm_customer_assets(sn_code,customer_id,vendor_brand,service_end) VALUES('SN-A','crm:002082','华为','2099-12-31'),('SN-B','other','华为','2099-12-31')`,
		`UPDATE crm_customer_assets SET gateway_id='g2' WHERE sn_code='SN-B'`,
		`CREATE TABLE ai_knowledge_chunks(id text,tenant_id text,source_type text,visibility_scope text,source_biz_id text,title text,sanitized_summary text,vendor_brand text)`,
		`INSERT INTO ai_knowledge_chunks VALUES ('safe','default','ticket_troubleshooting','source','old','E01','查供电；查链路；复测','华为'),('hidden','default','ticket_troubleshooting','source','private','E01','其他客户','华为')`,
	} {
		must(t, d.DB.Exec(query).Error)
	}
	for id, customer := range map[string]string{"old": "crm:002082", "private": "other"} {
		now := time.Now()
		row := Ticket{ID: id, TicketNo: id, TicketInput: TicketInput{Customer: Customer{CustomerID: customer}, Source: "400热线", Title: "故障"}, Status: "已关闭", ClosedAt: &now, AIRunbookJSON: []runbook{}}
		must(t, d.DB.Create(&row).Error)
	}
	r := router(d)
	key := uuid.NewString()
	t.Setenv("ALERT_WEBHOOK_SECRET", key)
	const body = `{"snCode":"SN-A","severity":"P1","alertCode":"E01","title":"链路中断","status":"firing"}`
	if request(r, "POST", "/alerts/webhook", body, "invalid").Code != 401 {
		t.Fatal("unsigned callback accepted")
	}
	if request(r, "POST", "/alerts/simulate", strings.Replace(body, "SN-A", "SN-B", 1), "").Code != 404 {
		t.Fatal("peer asset")
	}
	early := result[alertResult](t, request(r, "POST", "/alerts/webhook", strings.Replace(body, "firing", "resolved", 1), key))
	if early.Action != "ignored_resolved" || early.TicketID != "" {
		t.Fatal(early)
	}
	start := make(chan struct{})
	results := make(chan *httptest.ResponseRecorder, 20)
	for i := 0; i < 20; i++ {
		go func() { <-start; results <- request(r, "POST", "/alerts/webhook", body, key) }()
	}
	close(start)
	created := 0
	ids := map[string]bool{}
	counts := map[int]bool{}
	for i := 0; i < 20; i++ {
		out := result[alertResult](t, <-results)
		if out.Action == "created" {
			created++
		} else if out.Action != "merged" {
			t.Fatal(out)
		}
		ids[out.TicketID] = true
		counts[out.MergedAlertCount] = true
	}
	if created != 1 || len(ids) != 1 || len(counts) != 20 || !counts[20] {
		t.Fatal(created, ids, counts)
	}
	rows := result[[]Ticket](t, request(r, "GET", "/400?customerId=crm:002082", "", ""))
	var ticket Ticket
	n := 0
	for _, row := range rows {
		if row.Source == "监控告警" {
			n++
			ticket = row
		}
	}
	if n != 1 || ticket.MergedAlertCount != 20 || ticket.LastAlertAt == nil || ticket.AutoRecovered || ticket.AssigneeID != "eng" || ticket.ResponseDeadlineAt == nil || ticket.ResponseDeadlineAt.Sub(ticket.CreatedAt) != 15*time.Minute || len(ticket.AIRunbookJSON) != 1 || len(ticket.AIRunbookJSON[0].Steps) != 3 {
		t.Fatal(ticket)
	}
	resolved := strings.Replace(strings.Replace(body, "firing", "resolved", 1), `"snCode":"SN-A"`, `"gatewayId":"g1"`, 1)
	out := result[alertResult](t, request(r, "POST", "/alerts/simulate", resolved, ""))
	if out.Action != "auto_recovered" || out.MergedAlertCount != 20 || out.TicketID != ticket.ID {
		t.Fatal(out)
	}
	got := result[Ticket](t, request(r, "GET", "/400/"+ticket.ID, "", ""))
	if !got.AutoRecovered || got.Status != "待受理" {
		t.Fatal(got)
	}
	must(t, d.DB.Model(&ticket).Update("created_at", time.Now().Add(-30*time.Minute)).Error)
	sliding := result[alertResult](t, request(r, "POST", "/alerts/simulate", body, ""))
	if sliding.Action != "merged" || sliding.MergedAlertCount != 21 {
		t.Fatal(sliding)
	}
	must(t, d.DB.Model(&ticket).Update("last_alert_at", time.Now().Add(-16*time.Minute)).Error)
	next := result[alertResult](t, request(r, "POST", "/alerts/simulate", body, ""))
	if next.Action != "created" || next.TicketID == ticket.ID {
		t.Fatal(next)
	}
}
