package analytics

import (
	"context"
	"fmt"
	"math"
	"testing"

	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

// 跨表取数使用同一员工、同一季度，核对每条原始证据及其归属。
func TestKPIBehaviorDocuments(t *testing.T) {
	db := postgresDB(t)
	flags := switches{}
	deps := &shared.Deps{DB: db, Features: flags}
	admin := router(deps, &shared.AuthUser{ID: "admin", IsAdmin: true})
	self := router(deps, &shared.AuthUser{ID: "user:wanghy"})
	if err := db.Exec(`
INSERT INTO crm_customers(id,code,name,normalized_name,owner_id,is_iron_triangle)
VALUES ('ka','ka','甲','ka','user:wanghy',true),('normal','normal','乙','normal','user:wanghy',false);
INSERT INTO tgt_ka_client_targets(year,customer_id,annual_target) VALUES (2024,'ka',100000),(2024,'normal',200000);
INSERT INTO tgt_sales_targets VALUES ('y24',2024,'user:wanghy',1,2,7);
INSERT INTO tgt_sales_product_lines VALUES ('y24','战略原厂',7,true);
INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,contract_mode,total_amount,sealed,sealed_at,brand)
SELECT id,id,id,CASE WHEN id='c4' THEN 'other-sales' ELSE 'proj' END,'ka','甲',uid,uid,'d','自产',amount,true,stamp::timestamptz,brand FROM (VALUES
('c1','user:wanghy',30000,'2023-12-31 16:00:00+00','战略原厂'),
('c2','user:wanghy',10000,'2024-03-31 15:59:59+00','华为'),
('c3','user:wanghy',5000,'2024-03-31 16:00:00+00','战略原厂'),
('c4','user:fangm',90000,'2024-02-01','战略原厂')) c(id,uid,amount,stamp,brand);
INSERT INTO fin_receipt_verifications(id,contract_id,amount,operator_id,created_at) VALUES ('receipt','c1',12345,'admin','2024-01-15');
INSERT INTO sal_price_approvals(id,approval_no,project_id,project_name,customer_name,owner_id,sales_total,purchase_cost,expense_estimate,net_margin,margin_rate,redline_rate,below_redline,strategic_amount,status,created_at)
SELECT id,id,p,p,'甲','user:wanghy',30000,0,0,amount,0.2,0.15,false,0,'approved',stamp::date FROM (VALUES
('old','proj',123,'2023-11-01'),('price','proj',6000,'2023-12-01'),('later','proj',8000,'2024-01-10'),('unsigned','other',2000,'2024-01-11')) a(id,p,amount,stamp);
INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,stage,pre_sales_owner_id,created_at,stage_entered_at,expected_sign_date,win_status)
SELECT id,id,id,'ka','甲','user:wanghy','销售','d','销售',amount,'常规',stage,'user:wanghy','2024-01-02','2024-01-02',sign_date::date,'必签'
FROM (VALUES ('early', '1-1',23000,'2025-01-01'),('proposal','2-1',30000,'2024-03-31'),('proj','4-1',87654,'2024-02-01')) p(id,stage,amount,sign_date);
INSERT INTO sal_project_analyses(project_id,elements_json) VALUES('proj','{"an-tech":{"achieved":true}}');
INSERT INTO sal_project_follow_logs(project_id,actor_id,action,content,created_at) VALUES ('proj','user:wanghy','advance','签约','2024-01-02'), ('proj','user:wanghy','follow','  ','2024-01-03');
INSERT INTO sal_project_attachments(id,project_id,object_key,file_name,size_bytes,uploaded_by,uploaded_at)
VALUES ('a','proj','a','方案.ppt',30,'user:wanghy','2024-02-01'),('b','proj','b','方案修订.ppt',30,'user:wanghy','2024-02-02'),
('c','proposal','c','配置清单.xlsx',30,'user:wanghy','2024-02-02');
INSERT INTO syn_business_trainings(id,owner_id,owner_name,dept_id,dept_name,date,type,topic,lecturer)
VALUES ('speaker','user:fangm','方明','d','销售','2024-02-01','技术','培训','王海洋'),('organizer','user:wanghy','王海洋','d','销售','2024-02-01','技术','培训','方明');
INSERT INTO syn_daily_reports(id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,plan_content,status,created_at)
SELECT id,d::date,'2024-01','user:wanghy','王海洋','d','销售','拜访','现场上门','走访','已闭环',ts::timestamptz FROM (VALUES
('first','2024-01-01','2024-01-01 10:00'),('dup','2024-01-01','2024-01-01 14:00'),
('late','2024-01-02','2024-01-03 00:01'),('weekend','2024-01-06','2024-01-06')) r(id,d,ts);
INSERT INTO op_renewal_projects(id,renewal_no,asset_id,target_year,customer_id,customer_name,vendor_brand,service_end,stage,estimated_amount,owner_id,dept_id)
VALUES ('won','won','a',2024,'ka','甲','原厂','2024-01-01','已签约',10000,'user:wanghy','d'),
('waiting','waiting','b',2024,'ka','甲','原厂','2024-01-02','待跟进',90000,'user:wanghy','d');
INSERT INTO del_pmp_orders(id,order_no,order_type,customer_id,customer_name,grade_level,pmp_stage,service_provider_type,tech_lead_id,owner_id,dept_id,checklist_json,handover_summary_json,updated_at)
SELECT id,id,'DELIVERY','ka','甲','标准',stage,'我司服务','user:wanghy','user:fangm','d','{}',jsonb_build_object('dueDate',due),ts::date
FROM (VALUES ('done','完成','2024-03-31','2024-03-31'),('overdue','完成','2024-03-31','2024-04-02'),('open','执行','2024-02-01','2024-02-01'),('bad','执行','2024-02-31','2024-02-01')) p(id,stage,due,ts);
INSERT INTO del_customer_reviews(id,order_id,timeliness,recommendation,problem_solving,expertise,attitude,avg_score,created_at)
VALUES('review','done',4,4,4,5,5,4.4,'2024-03-31');
INSERT INTO srv_tickets_400(id,ticket_no,customer_id,customer_name,source,title,assignee_id,status,closed_at)
VALUES('ticket','400','ka','甲','400热线','咨询','user:wanghy','已关闭','2024-03-01');
INSERT INTO srv_msp_synced_tickets(id,external_ticket_id,customer_id,customer_name,event_type,severity,status,engineer_name,direction,synced_at)
VALUES ('msp','msp','ka','甲','咨询','一般','closed','王海洋','inbound','2024-03-02');
`).Error; err != nil {
		t.Fatal(err)
	}
	check := func(code, period string, want float64, ids ...string) {
		t.Helper()
		path := "/kpi/evaluations/live/evidence?userId=user:wanghy&metricCode=" + code + "&period=" + period
		row := decode[evaluation](t, request(t, admin, "GET", path, "", 200))
		if math.Abs(row.ActualValue-want) > 1e-6 || len(row.EvidenceRecords) != len(ids) {
			t.Errorf("%s: want %v %v, got %+v", code, want, ids, row)
			return
		}
		for i, id := range ids {
			doc := row.EvidenceRecords[i]
			if doc.ID != id || doc.Date == "" || doc.Source == "" {
				t.Errorf("%s: want %s, got %+v", code, id, doc)
			}
			if (code == "KPI_RENEWAL_RATE" || code == "KPI_KA_OUTPUT") && doc.MetricValue == "" {
				t.Error("金额证据缺少原值", doc)
			}
		}
	}
	const q = "2024%20Q1"
	check("KPI_SALES_SIGN", q, 40000, "c1", "c2")
	check("KPI_STRATEGIC_SIGN", q, 30000, "c1")
	check("KPI_CASH_COLLECT", q, 1.2345, "receipt")
	check("KPI_GROSS_PROFIT", q, 6000, "price")
	check("KPI_VISIT_ONSITE", q, 3, "first", "late", "weekend")
	var follow string
	if err := db.Raw("SELECT id::text FROM sal_project_follow_logs WHERE project_id='proj' AND action='advance'").Row().Scan(&follow); err != nil {
		t.Fatal(err)
	}
	check("KPI_EFFECTIVE_FOLLOW", q, 1, follow)
	check("KPI_NEW_PROJECTS", q, 2, "proj", "proposal")
	check("KPI_REPORT_ONTIME", "2024-01", 100.0/23, "first", "late")
	if err := db.Exec(`CREATE TABLE sys_work_calendar_days(work_date date PRIMARY KEY,day_type text);
 INSERT INTO sys_work_calendar_days VALUES('2024-01-02','HOLIDAY'),('2024-01-06','WORKDAY')`).Error; err != nil {
		t.Fatal(err)
	}
	check("KPI_REPORT_ONTIME", "2024-01", 200.0/23, "first", "weekend")
	check("KPI_PRESALES_TECH_OK", q, 100.0/3, "early", "proj", "proposal")
	check("KPI_PRESALES_WIN_AMT", q, 4, "c1", "c2")
	check("KPI_PRESALES_DOC", q, 2, "a", "c")
	check("KPI_PRESALES_TRAIN", q, 1, "speaker")
	check("KPI_DELIVERY_ONTIME", q, 100.0/3, "open", "done", "overdue")
	check("KPI_TICKET_CLOSED", q, 2, "ticket", "msp")
	check("KPI_CLIENT_CSAT", q, 4.4, "review")
	check("KPI_RENEWAL_RATE", q, 10, "won", "waiting")
	check("KPI_KA_OUTPUT", q, 40, "c1", "c2")
	check("KPI_KA_OUTPUT", "2024%20全年", 45, "c1", "c2", "c3")
	request(t, admin, "POST", "/kpi/metrics", `{"code":"CUSTOM_RENEW","name":"续签金额占比","unit":"%","behaviorSourceTable":"renewProject"}`, 200)
	check("CUSTOM_RENEW", q, 10, "won", "waiting")
	tpl := decode[template](t, request(t, admin, "POST", "/kpi/templates", `{"name":"毛利基线","items":[{"metricCode":"KPI_NET_MARGIN","target":10000,"baseline":7000,"weight":100}]}`, 200))
	assigned := decode[[]evaluation](t, request(t, admin, "POST", "/kpi/templates/"+tpl.ID+"/dispatch", `{"userIds":["user:wanghy"],"period":"2024 Q1"}`, 200))
	if len(assigned) != 1 || assigned[0].Score != 0 || assigned[0].ActualValue != 6000 {
		t.Fatal(assigned)
	}
	if err := db.Exec("UPDATE sal_price_approvals SET net_margin=7500 WHERE id='price'").Error; err != nil {
		t.Fatal(err)
	}
	e := decode[evaluation](t, request(t, admin, "GET", "/kpi/evaluations/"+assigned[0].ID+"/evidence", "", 200))
	if e.ActualValue != 7500 || e.SystemActualValue != 6000 || e.Score != 75 || len(e.EvidenceRecords) != 1 || e.EvidenceRecords[0].ID != "price" {
		t.Fatal(e)
	}
	tickets := decode[[]evaluation](t, request(t, admin, "POST", "/kpi/templates/ktpl-delivery/dispatch", `{"userIds":["user:wanghy"],"period":"2024 Q1"}`, 200))
	flags["integration.msp"] = true
	check("KPI_TICKET_CLOSED", q, 1, "ticket")
	foundTicket := false
	for _, item := range tickets {
		if item.MetricCode != "KPI_TICKET_CLOSED" {
			continue
		}
		foundTicket = true
		evidence := decode[struct {
			SystemActualValue     float64
			SystemEvidenceRecords []evidence
		}](t, request(t, admin, "GET", "/kpi/evaluations/"+item.ID+"/evidence", "", 200))
		if item.SystemActualValue != 2 || evidence.SystemActualValue != 1 || len(evidence.SystemEvidenceRecords) != 1 || evidence.SystemEvidenceRecords[0].ID != "ticket" {
			t.Fatal(evidence)
		}
	}
	if !foundTicket {
		t.Fatal("missing ticket assessment")
	}
	flags["commerce.salesContract"] = true
	check("KPI_GROSS_PROFIT", q, 0)
	check("KPI_KA_OUTPUT", q, 0)
	flags["commerce.salesContract"] = false

	clients := decode[[]kaClient](t, request(t, self, "GET", "/targets/ka-clients?year=2024&onlyIron=true", "", 200))
	if len(clients) != 1 || clients[0].OutputAmount != 45000 || clients[0].PipelineWan != 3 || clients[0].MustWinWan != 3 || clients[0].AchievePct != 45 {
		t.Fatal(clients)
	}
	for _, tc := range []struct {
		period         string
		target, actual float64
	}{{"Q1", 2, 4}, {"Q2", 2.5, .5}, {"Q3", 2.5, 0}, {"Q4", 3, 0}, {"YEAR", 10, 4.5}} {
		url := "?year=2024&period=" + tc.period
		summary := decode[struct{ Summary progress }](t, request(t, self, "GET", "/targets/sales-sandbox"+url, "", 200)).Summary
		total := decode[struct{ Total node }](t, request(t, self, "GET", "/analytics/bi-matrix"+url, "", 200)).Total.Total
		if summary.TotalTargetWan != tc.target || summary.SignedWan != tc.actual || total.TargetWan != tc.target || total.SignedWan != tc.actual {
			t.Errorf("%s: %+v %+v", tc.period, summary, total)
		}
	}
}

type managerWithoutMargin struct{ shared.PermissionEnforcer }

func (managerWithoutMargin) HasAction(_ context.Context, _ *shared.AuthUser, resource, action string) bool {
	return resource == "kpi" && action == "manage"
}

func TestMarginDispatchAndCalibrationPermissions(t *testing.T) {
	db := postgresDB(t)
	deps := &shared.Deps{DB: db, Features: switches{}, Perm: managerWithoutMargin{&rbac.Module{}}}
	admin := router(deps, &shared.AuthUser{ID: "admin", IsAdmin: true})
	manager := router(deps, &shared.AuthUser{ID: "lead", DataScope: shared.ScopeAll})
	tpl := decode[template](t, request(t, admin, "POST", "/kpi/templates", `{"name":"毛利","items":[{"metricCode":"KPI_GROSS_PROFIT","target":100,"baseline":50,"weight":100}]}`, 200))
	url := fmt.Sprintf("/kpi/templates/%s/dispatch", tpl.ID)
	const body = `{"userIds":["user:wanghy"],"period":"2024 Q1"}`
	request(t, manager, "POST", url, body, 403)
	rows := decode[[]evaluation](t, request(t, admin, "POST", url, body, 200))
	if len(rows) != 1 {
		t.Fatal(rows)
	}
	path := "/kpi/evaluations/" + rows[0].ID
	request(t, manager, "GET", path+"/evidence", "", 404)
	request(t, manager, "POST", path+"/calibrate", `{"calibratedScore":85,"note":"核对"}`, 404)
}

func TestKPIInitialAssigneesAndScope(t *testing.T) {
	db := postgresDB(t)
	deps := &shared.Deps{DB: db, Features: switches{}, Perm: managerWithoutMargin{&rbac.Module{}}}
	lead := router(deps, &shared.AuthUser{ID: "user:chenzy", DeptID: "dept:sales-1", IsDeptLead: true, DataScope: shared.ScopeDeptAndSub})
	self := router(&shared.Deps{DB: db}, &shared.AuthUser{ID: "user:wanghy"})
	request(t, self, "GET", "/kpi/assignees", "", 403)
	if err := db.Exec("UPDATE sys_users SET status='disabled' WHERE id='user:fangm'").Error; err != nil {
		t.Fatal(err)
	}
	users := decode[[]struct{ ID, Name string }](t, request(t, lead, "GET", "/kpi/assignees", "", 200))
	found := false
	for _, u := range users {
		switch u.ID {
		case "user:wanghy":
			found = u.Name == "王海洋"
		case "user:admin", "user:fangm", "user:lijh":
			t.Fatalf("out of scope: %+v", u)
		}
	}
	if !found {
		t.Fatal(users)
	}
	for _, id := range []string{"user:fangm", "user:admin"} {
		request(t, lead, "POST", "/kpi/templates/ktpl-sales/dispatch", fmt.Sprintf(`{"userIds":["user:wanghy",%q],"period":"2024 全年"}`, id), 400)
	}
	request(t, lead, "PUT", "/targets/sales", `{"ownerId":"user:admin","year":2024,"productTargetWan":123}`, 404)
	request(t, lead, "POST", "/kpi/templates/ktpl-sales/dispatch", `{"userIds":["user:wanghy"],"period":"2024 全年"}`, 200)
}
