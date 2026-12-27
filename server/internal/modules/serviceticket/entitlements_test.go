package serviceticket

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"zhonganoa-server/internal/shared"
)

func ledgerFixture(t *testing.T) (*shared.Deps, http.Handler) {
	t.Helper()
	d := fixture(t)
	for _, query := range []string{
		"ALTER TABLE crm_customers ADD COLUMN dept_id text DEFAULT 'sales'",
		"ALTER TABLE crm_customers ADD COLUMN owner_name text DEFAULT '销售'",
		"CREATE TABLE sys_notifications(id text primary key,tenant_id text,user_id text,category text,title text,content text,biz_type text,biz_id text)",
		"CREATE TABLE sal_leads(id text primary key,tenant_id text,lead_no text unique,title text,customer_id text,customer_name text,source text,status text,owner_id text,owner_name text,dept_id text)",
	} {
		must(t, d.DB.Exec(query).Error)
	}
	return d, router(d)
}

func issuePackage(t *testing.T, r http.Handler, kind string, total int) entitlement {
	t.Helper()
	body := fmt.Sprintf(`{"customerId":"crm:002082","customerName":"伪造","packageName":"托管服务","itemType":%q,"totalQuota":%d,"serviceStart":"2020-01-01","serviceEnd":"2099-12-31"}`, kind, total)
	return result[entitlement](t, request(r, "POST", "/entitlements", body, ""))
}

func TestEntitlementInspectionAndUpsell(t *testing.T) {
	d, r := ledgerFixture(t)
	e := issuePackage(t, r, "inspection_visits", 4)
	if e.CustomerName != "思乐数据" || e.OwnerID != "u" {
		t.Fatal(e)
	}
	for i := 0; i < 4; i++ {
		visit := result[inspection](t, request(r, "POST", "/inspections", `{"customerId":"crm:002082","scheduledDate":"2026-12-27","title":"定期巡检"}`, ""))
		for j := 0; j < 2; j++ {
			result[inspection](t, request(r, "PUT", "/inspections/"+visit.ID, `{"status":"已完成"}`, ""))
		}
	}
	rows := result[[]entitlement](t, request(r, "GET", "/entitlements?customerId=crm:002082&status=exhausted", "", ""))
	if len(rows) != 1 || len(rows[0].Usages) != 4 || rows[0].UsedQuota != 4 || rows[0].RemainingQuota != 0 {
		t.Fatal(rows)
	}
	path := "/entitlements/" + e.ID + "/convert-upsell"
	a := result[ServiceLead](t, request(r, "POST", path, "", ""))
	b := result[ServiceLead](t, request(r, "POST", path, "", ""))
	if a != b || a.LeadID == "" || a.LeadNo == "" {
		t.Fatal(a, b)
	}
	var count int64
	must(t, d.DB.Table("sal_leads").Where("owner_id='u' AND status='跟进中' AND customer_id='crm:002082'").Count(&count).Error)
	if count != 1 {
		t.Fatal(count)
	}
	must(t, d.DB.Table("sys_notifications").Where("user_id='u' AND biz_id=?", e.ID).Count(&count).Error)
	if count != 1 {
		t.Fatal(count)
	}
}

func TestEntitlementCloseReplayAndScope(t *testing.T) {
	d, r := ledgerFixture(t)
	e := issuePackage(t, r, "onsite_mandays", 10)
	ticket := result[Ticket](t, request(r, "POST", "/400", `{"customerId":"crm:002082","title":"现场支持"}`, ""))
	for _, status := range []string{"处理中", "待客户确认", "已关闭"} {
		result[Ticket](t, request(r, "PUT", "/400/"+ticket.ID, fmt.Sprintf(`{"status":%q,"workHours":4}`, status), ""))
	}
	path := "/entitlements/" + e.ID + "/consume"
	replay := fmt.Sprintf(`{"sourceType":"ticket_400","sourceBizId":%q,"deductQty":0.5}`, ticket.ID)
	got := result[entitlement](t, request(r, "POST", path, replay, ""))
	if got.UsedQuota != 0.5 || len(got.Usages) != 1 {
		t.Fatal(got)
	}
	for _, tc := range []struct {
		id, status string
		qty, used  float64
	}{{"a", "low_balance", 8, 8.5}, {"b", "exhausted", 2, 10.5}} {
		body := fmt.Sprintf(`{"sourceType":"manual_adjust","sourceBizId":%q,"deductQty":%v}`, tc.id, tc.qty)
		for j := 0; j < 2; j++ {
			got = result[entitlement](t, request(r, "POST", path, body, ""))
			if got.UsedQuota != tc.used || got.Status != tc.status {
				t.Fatal(got)
			}
		}
	}
	var n int64
	must(t, d.DB.Table("sys_notifications").Count(&n).Error)
	if n != 2 {
		t.Fatal(n)
	}
	must(t, d.DB.Exec("UPDATE crm_customers SET owner_id='v'").Error)
	if request(r, "POST", path, replay, "").Code != 404 || request(r, "POST", "/entitlements/"+e.ID+"/convert-upsell", "", "").Code != 404 {
		t.Fatal("peer mutation")
	}
	if len(result[[]entitlement](t, request(r, "GET", "/entitlements", "", ""))) != 0 {
		t.Fatal("peer read")
	}
}

func TestConcurrentConsumeAndConvert(t *testing.T) {
	d, r := ledgerFixture(t)
	e := issuePackage(t, r, "support_hours", 1)
	path := "/entitlements/" + e.ID
	for _, action := range []string{"/consume", "/convert-upsell"} {
		ch := make(chan *httptest.ResponseRecorder, 8)
		for i := 0; i < 8; i++ {
			go func() {
				ch <- request(r, "POST", path+action, `{"sourceType":"manual_adjust","sourceBizId":"adj","deductQty":1}`, "")
			}()
		}
		for i := 0; i < 8; i++ {
			if w := <-ch; w.Code != 200 {
				t.Fatal(w.Code, w.Body.String())
			}
		}
	}
	for _, table := range []string{"srv_entitlement_usages", "sal_leads", "sys_notifications"} {
		var n int64
		must(t, d.DB.Table(table).Count(&n).Error)
		if n != 1 {
			t.Fatal(table, n)
		}
	}
}
