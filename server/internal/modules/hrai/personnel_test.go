package hrai

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"
	"zhonganoa-server/internal/shared"
)

func testPersonnel(t *testing.T, d *shared.Deps, call func(string, string, string, int) string) {
	t.Helper()
	if err := d.DB.Exec("INSERT INTO sys_depts(id,ancestors_path,name,code) VALUES ('dept:test','/test/','测试部','test')").Error; err != nil {
		t.Fatal(err)
	}
	key := func(body string) string {
		t.Helper()
		var v struct{ Data struct{ ID string } }
		if json.Unmarshal([]byte(body), &v) != nil || v.Data.ID == "" {
			t.Fatal(body)
		}
		return v.Data.ID
	}
	const scores = `{"d1":80,"d2":82,"d3":84,"d4":86,"d5":88}`
	id := key(call("POST", "/hr/employees", `{"name":"周测试","dept":"测试部","track":"售前方案","title":"售前","baseMonthlySalary":5000,"education":"硕士","phone":"13000000001","vendorCerts":["华为"],"competencyScores":`+scores+`}`, 200))
	emp := "/hr/employees/" + id
	user := testAPI(t, d, &shared.AuthUser{ID: id, Name: "周测试", DataScope: shared.ScopeAll})
	call("PUT", emp, `{"phone":"13000000001","title":"售前工程师"}`, 200)
	user("POST", emp+"/lifecycle", `{}`, 403)
	call("POST", emp+"/lifecycle", `{"action":"试用转正","detail":"按期转正"}`, 200)
	call("POST", emp+"/lifecycle", `{"action":"晋升调级","nextTitle":"高级售前","detail":"季度晋升"}`, 200)
	cert := key(call("POST", emp+"/certificates", `{"name":"HCIE","vendor":"华为","issueDate":"2026-01-01","expireDate":"2027-01-01","certNo":"cert-101"}`, 200))
	call("PUT", "/hr/employees/user:fangm/certificates/"+cert+"/renew", `{"expireDate":"2029-01-01"}`, 404)
	call("PUT", emp+"/certificates/"+cert+"/renew", `{"expireDate":"2029-01-01"}`, 200)
	cand := key(call("POST", "/hr/candidates", `{"name":"张测试","dept":"测试部","track":"销售序列","applyTitle":"销售代表","resumeSummary":"政企项目经验","major":"电子信息","phone":"13000000002","vendorCerts":["华为"],"school":"学校","candScores":`+scores+`}`, 200))
	path := "/hr/candidates/" + cand
	call("POST", path+"/advance", `{"stage":"Offer待入职"}`, 409)
	call("PUT", path, `{"status":"offer"}`, 400)
	call("PUT", path+"/interview", `{"advanceStage":true,"interviewer":"张经理","interviewNote":"完成初筛","candScores":`+scores+`}`, 200)
	for _, stage := range []string{"业务一面", "业务二面", "Offer待入职"} {
		call("POST", path+"/advance", fmt.Sprintf(`{"stage":%q}`, stage), 200)
	}
	if raw := call("GET", path, "", 200); !strings.Contains(raw, "完成初筛") || !strings.Contains(raw, "Offer待入职") {
		t.Fatal(raw)
	}
	if raw := call("POST", path+"/onboard", `{"employee":{"username":"candidate001","baseMonthlySalary":6200}}`, 200); !strings.Contains(raw, "学校") || !strings.Contains(raw, "candidate001") {
		t.Fatal(raw)
	}
	call("PUT", path+"/interview", `{"interviewNote":"修改"}`, 409)
	var hired string
	if err := d.DB.Raw("SELECT employee_id FROM hr_candidates WHERE id=?", cand).Row().Scan(&hired); err != nil {
		t.Fatal(err)
	}
	fullHire := testAPI(t, d, &shared.AuthUser{ID: hired})("GET", "/hr/employees/"+hired+"/360", "", 200)
	if strings.Contains(fullHire, "完成初筛") {
		t.Fatal("private interview notes in employee archive")
	}
	for _, want := range []string{`"resumeSummary":"政企项目经验"`, `"major":"电子信息"`, `"phone":"13000000002"`, `"vendorBrand":"华为"`, `"school":"学校"`, `"days":0`} {
		if !strings.Contains(fullHire, want) {
			t.Fatalf("onboarding missed %s", want)
		}
	}
	lv := key(user("POST", "/hr/leaves", `{"empName":"周测试","type":"年假","days":1,"startDate":"2026-12-27","endDate":"2026-12-27","reason":"休假"}`, 200))
	user("POST", "/hr/leaves/"+lv+"/decision", `{"decision":"已通过"}`, 403)
	call("POST", "/hr/leaves/"+lv+"/decision", `{"decision":"已通过"}`, 200)
	call("POST", "/hr/leaves/"+lv+"/decision", `{"decision":"驳回"}`, 409)
	user("PUT", "/hr/leaves/"+lv, `{"reason":"重写"}`, 404)
	call("POST", "/hr/performance/"+id+"/calibrate", `{"grade":"A","score":91,"note":"年度校准"}`, 200)
	call("PUT", "/hr/competency/"+id, `{"scores":`+scores+`,"note":"客户沟通","developmentAction":"核心激励保留"}`, 200)
	call("PUT", "/hr/competency/"+id, `{"scores":{"d1":100}}`, 400)
	call("POST", "/hr/contributions/"+id, `{"dimension":"项目","title":"试点支撑","metricText":"验收","points":5}`, 200)
	for range 2 {
		call("PUT", emp+"/idp", `{"mentorName":"陈志远","focusDimensions":["交付"],"milestones":{"day30":"熟悉项目","day60":"独立交付","day90":"复盘"}}`, 200)
	}
	mold := "/hr/portrait-molds/" + url.PathEscape("售前方案")
	call("PUT", mold, `{"benchmarkScores":`+scores+`,"hiringTraits":["方案","沟通"],"coreVendors":["华为"]}`, 200)
	call("POST", mold+"/sync-recruitment", "", 200)
	if raw := call("GET", mold, "", 200); !strings.Contains(raw, "recruitmentSnapshot") || !strings.Contains(raw, "方案、沟通") {
		t.Fatal(raw)
	}
	call("POST", "/hr/performance/archive", fmt.Sprintf(`{"year":%d}`, time.Now().Year()), 200)
	call("POST", "/hr/performance/"+id+"/calibrate", `{"grade":"B","score":72}`, 409)
	full := user("GET", emp+"/360", "", 200)
	for _, fragment := range []string{"2029-01-01", "高级售前", "试点支撑", "年度校准", "客户沟通", "独立交付", "13000000001"} {
		if !strings.Contains(full, fragment) {
			t.Fatalf("missing %s: %s", fragment, full)
		}
	}
	var slip string
	if e := d.DB.Raw("SELECT id FROM hr_payroll_slips WHERE employee_id=?", id).Row().Scan(&slip); e != nil {
		t.Fatal(e)
	}
	call("POST", "/hr/salary-honors", fmt.Sprintf(`{"empId":%q,"afterSalary":6000,"reason":"晋升","changeType":"晋升调薪","confirmed":true}`, id), 200)
	call("POST", "/hr/salary-honors", fmt.Sprintf(`{"empId":%q,"afterSalary":9000,"reason":"建议","changeType":"晋升调薪","confirmed":false}`, id), 400)
	call("POST", "/hr/salary-honors", fmt.Sprintf(`{"empId":%q,"afterSalary":9000,"reason":"建议"}`, id), 400)
	call("POST", "/hr/salary-honors", fmt.Sprintf(`{"empId":%q,"honorTitle":"年度优秀","changeType":"荣誉表彰","reason":"优秀","confirmed":true}`, id), 200)
	if raw := call("GET", emp+"/360", "", 200); !strings.Contains(raw, "年度优秀") || !strings.Contains(raw, "薪酬调整") || strings.Contains(raw, `"newSalary":9000`) {
		t.Fatal("360 salary and honor history")
	}
	if raw := user("GET", emp+"/360", "", 200); strings.Contains(raw, "salaryAdjustments") || strings.Contains(raw, "newSalary") {
		t.Fatal("unpublished adjustment exposed")
	}
	call("PUT", "/hr/payroll/"+slip, `{"perfBonus":500,"contributionBonus":300,"socialDeduction":400}`, 200)
	call("POST", "/hr/payroll/"+slip+"/release", "", 200)
	if raw := user("GET", "/hr/payroll", "", 200); !strings.Contains(raw, `"netPay":6400`) {
		t.Fatal(raw)
	}
	call("POST", "/hr/salary-honors", fmt.Sprintf(`{"empId":%q,"afterSalary":6500,"reason":"晋升","changeType":"晋升调薪","confirmed":true}`, id), 409)
	for _, kind := range []string{"retention-merit", "perf-calibration", "competency-anchor", "idp-draft"} {
		path := "/hr/ai/" + kind
		payload := fmt.Sprintf(`{"empId":%q,"draftGrade":"A","draftScore":91}`, id)
		user("POST", path, payload, 403)
		if body := call("POST", path, payload, 200); body == "" {
			t.Fatal(kind)
		}
	}
	call("POST", "/hr/ai/interview-copilot", fmt.Sprintf(`{"candidateId":%q}`, cand), 200)
	call("POST", "/hr/ai/discover-contributions", `{"dismissedKeys":[]}`, 200)
	if err := d.DB.Exec("UPDATE hr_employee_certificates SET issue_date=current_date-10,expire_date=current_date+1 WHERE id=?", cert).Error; err != nil {
		t.Fatal(err)
	}
	if err := d.DB.Exec("UPDATE hr_leave_requests SET end_date=current_date-1,start_date=current_date-1 WHERE id=?", lv).Error; err != nil {
		t.Fatal(err)
	}
	if raw := call("POST", "/hr/ai/tech-dispatch", `{"brand":"华为","isDelivery":false}`, 200); !strings.Contains(raw, id) || !strings.Contains(raw, "有效证书 2 张") {
		t.Fatal("dispatch cert match")
	}
	if raw := call("POST", "/hr/ai/iron-triangle", `{"brand":"华为"}`, 200); !strings.Contains(raw, id) || !strings.Contains(raw, `"hasBrandCert":true`) {
		t.Fatal("pre-sales match")
	}
	if err := d.DB.Exec("UPDATE hr_leave_requests SET end_date=current_date,start_date=current_date WHERE id=?", lv).Error; err != nil {
		t.Fatal(err)
	}
	if raw := call("POST", "/hr/ai/tech-dispatch", `{"brand":"华为","isDelivery":false}`, 200); strings.Contains(raw, id) {
		t.Fatal("leave ignored")
	}
	call("POST", "/hr/ai/handover-successor", `{"fromOwner":"方明"}`, 200)
	call("POST", "/hr/ai/leave-conflict", fmt.Sprintf(`{"leaveId":%q}`, lv), 200)
	call("POST", "/hr/ai/talent-roi", "", 200)
	call("GET", "/hr/ai/credential-audit", "", 200)
	if b := call("POST", "/hr/ai/resume-parse", `{"rawText":"姓名：何测试，工作年限：4年，应聘岗位：高级售前，证书：华为认证"}`, 200); !strings.Contains(b, `"workYears":4`) {
		t.Fatal(b)
	}
	if b := call("POST", "/hr/ai/portrait-mine", `{"track":"售前方案"}`, 200); !strings.Contains(b, "周测试") {
		t.Fatal(b)
	}
	if b := call("POST", "/hr/ai/vendor-cert-readiness", `{"vendorStats":[{"brand":"华为"}]}`, 200); !strings.Contains(b, "周测试") {
		t.Fatal(b)
	}
	call("POST", emp+"/lifecycle", `{"action":"离职归档","detail":"离职"}`, 200)
	call("PUT", emp+"/certificates/"+cert+"/renew", `{"expireDate":"2099-01-01"}`, 404)
	call("POST", "/hr/contributions/"+id, `{"title":"归档后追加","dimension":"项目","points":1}`, 404)
	call("POST", "/hr/salary-honors", fmt.Sprintf(`{"empId":%q,"honorTitle":"归档后表彰","changeType":"荣誉表彰","reason":"优秀","confirmed":true}`, id), 404)
	call("GET", "/hr/bootstrap", "", 200)
}

func testBusinessRecommendations(t *testing.T, d *shared.Deps, source string) {
	t.Helper()
	db := d.DB
	exec := func(query string, args ...any) {
		t.Helper()
		if err := db.Exec(query, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("SAVEPOINT recommendations")
	defer exec("ROLLBACK TO SAVEPOINT recommendations")
	copyDeps := *d
	copyDeps.Perm = adminAllOrSelfScope{}
	flags := d.Features.(featureFlags)
	defer func() { flags["hr.core"] = true; flags["hr.talent"] = true }()
	admin := testAPI(t, &copyDeps, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
	hr := testAPI(t, &copyDeps, &shared.AuthUser{ID: "user:admin", Role: "HR"})
	user := testAPI(t, &copyDeps, &shared.AuthUser{ID: source, IsDeptLead: true, DataScope: shared.ScopeAll})
	exec("UPDATE sal_projects SET customer_id='crm:002082',vendor_brands_json='[\"华为\"]' WHERE id='sal-p-1'")
	exec(`INSERT INTO hr_annual_growth_records(id,employee_id,grade,score) VALUES('perf','user:fangm','S',99);
    INSERT INTO hr_employee_certificates(id,employee_id,vendor_brand,name,issue_date,expire_date) VALUES
    ('valid','user:fangm','华为','a',current_date,NULL),('expired','user:fangm','华为','b',NULL,current_date-1),
    ('future','user:fangm','华为','c',current_date+1,NULL),
    ('soon','user:fangm','华为','d',NULL,current_date+120)`)
	body := fmt.Sprintf(`{"fromOwner":%q,"customerIds":["crm:002082"]}`, source)
	path := "/hr/ai/handover-successor"
	raw := admin("POST", path, body, 200)
	if !strings.Contains(raw, `"matchedVendors":["华为"]`) || !strings.Contains(raw, `"perfGrade":"S"`) || !strings.Contains(raw, "有效证书 2 张") || strings.Contains(raw, source) {
		t.Fatal("successor ranking or certificate validity")
	}
	if strings.Contains(hr("POST", path, body, 200), "匹配认证") {
		t.Fatal("hidden project brand exposed")
	}
	if strings.Contains(admin("POST", path, strings.ReplaceAll(body, "crm:002082", "unknown"), 200), "匹配认证") {
		t.Fatal("unknown customer contributed a match")
	}
	if raw := admin("POST", "/hr/ai/vendor-cert-readiness", `{"vendorStats":[{"brand":"华为"}]}`, 200); !strings.Contains(raw, `"certifiedCount":1`) || !strings.Contains(raw, `"expiringCount":1`) {
		t.Fatal("vendor readiness")
	}
	user("POST", path, body, 403)
	user("POST", "/hr/ai/talent-roi", "{}", 403)
	user("GET", "/hr/payroll/other", "", 403)
	user("GET", "/hr/payroll?employeeId=user:fangm", "", 403)
	if raw := admin("POST", "/hr/ai/talent-roi", "{}", 200); !strings.Contains(raw, `"annualCostWan":10.92`) || !strings.Contains(raw, `"quadrant"`) {
		t.Fatal("annualized ROI")
	}
	flags["hr.talent"] = false
	admin("POST", "/hr/ai/talent-roi", "{}", 403)
	if raw := admin("POST", path, body, 200); strings.Contains(raw, `"perfGrade":"S"`) {
		t.Fatal("talent disabled")
	}
	flags["hr.core"] = false
	for _, kind := range []string{"iron-triangle", "tech-dispatch", "vendor-cert-readiness", "handover-successor", "talent-roi"} {
		admin("POST", "/hr/ai/"+kind, "{}", 403)
	}
}

// 在 TestPostgres 的事务内验证业务来源、九宫格、招聘快照及回读，结束时回滚自己的样本。
func testGrowthEvidence(t *testing.T, d *shared.Deps) {
	t.Helper()
	run := func(sql string, args ...any) {
		t.Helper()
		if err := d.DB.Exec(sql, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	run("SAVEPOINT growth")
	defer run("ROLLBACK TO SAVEPOINT growth")
	isolated := *d
	isolated.Perm = adminAllOrSelfScope{}
	flags := featureFlags{"hr.core": true, "hr.talent": true, "basics.customer": true, "sales.projects": true, "basics.channel": true, "synergy.dailyReport": true}
	isolated.Features = flags
	admin := testAPI(t, &isolated, &shared.AuthUser{ID: "user:admin", IsAdmin: true, Name: "测试主管"})
	limited := testAPI(t, &isolated, &shared.AuthUser{ID: "user:admin", Role: "HR"})
	run(`INSERT INTO crm_customers(id,name,code,normalized_name,owner_id) VALUES('new-c','客户甲','new-c','new-c','user:fangm');
    INSERT INTO chn_partners(id,code,name,level,region,owner_id,dept_id) VALUES('new-ch','new-ch','渠道甲','认证伙伴','广东','user:fangm','dept:sales-1');
    UPDATE sal_projects SET owner_id='user:fangm',created_at=now() WHERE id='sal-p-1';
    UPDATE sal_project_tracks SET actor_id='user:fangm',action='线索转立项' WHERE project_id='sal-p-1';
    INSERT INTO hr_employee_archives(id,name,dept_id,track) VALUES('user:chenzy','陈志远','dept:dev','技术开发');
    INSERT INTO syn_daily_reports(id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,plan_content,result_content,status,review_status,reviewer_id,reviewed_at)
    VALUES('dev',current_date,to_char(current_date,'YYYY-MM'),'user:chenzy','陈志远','dev','开发','产品研发','公司坐班','验收','产品方案上线','已闭环','已批复','user:admin',now())`)
	run("INSERT INTO sys_depts(id,ancestors_path,name,code) VALUES ('dept:sales-1','/sales/','销售一部','sales-1')")
	run("UPDATE sys_users SET dept_id='dept:sales-1',name='原账号',phone='1234' WHERE id='user:wanghy'")
	admin("POST", "/hr/employees", `{"employeeId":"user:wanghy","name":"原账号","deptId":"dept:sales-1","track":"销售序列","baseMonthlySalary":7000,"school":"大学甲","major":"专业乙","vendorCerts":["华为","华为"]}`, 200)
	var account struct {
		Data struct {
			Phone, School, Major     string
			Attendance, Certificates []map[string]any
		}
	}
	if err := json.Unmarshal([]byte(admin("GET", "/hr/employees/user:wanghy/360", "", 200)), &account); err != nil ||
		account.Data.Phone != "1234" || account.Data.School != "大学甲" || account.Data.Major != "专业乙" || len(account.Data.Certificates) != 1 || len(account.Data.Attendance) != 1 {
		t.Fatal("existing account archive", err)
	}
	const find = "/hr/ai/discover-contributions"
	raw := admin("POST", find, "{}", 200)
	for _, key := range []string{"customer:new-c", "channel:new-ch", "project:sal-p-1", "report:dev"} {
		if !strings.Contains(raw, key) || strings.Contains(limited("POST", find, "{}", 200), key) {
			t.Fatalf("scope for %s", key)
		}
	}
	flags["basics.channel"] = false
	if strings.Contains(admin("POST", find, "{}", 200), "channel:new-ch") {
		t.Fatal("channel disabled")
	}
	var items struct{ Data []map[string]any }
	if err := json.Unmarshal([]byte(raw), &items); err != nil {
		t.Fatal(err)
	}
	for _, row := range items.Data {
		if row["key"] != "customer:new-c" {
			continue
		}
		row["sourceKey"] = row["key"]
		path := "/hr/contributions/user:fangm"
		limited("POST", path, asJSON(row), 409)
		admin("POST", path, asJSON(row), 200)
		admin("POST", path, asJSON(row), 409)
		if strings.Contains(admin("POST", find, "{}", 200), "customer:new-c") {
			t.Fatal("duplicate suggestion")
		}
	}
	admin("POST", "/hr/performance/user:fangm/calibrate", `{"grade":"A","score":91}`, 200)
	admin("PUT", "/hr/competency/user:fangm", `{"scores":[88,88,88,88,88],"note":"方案"}`, 200)
	grid := func(want string) {
		t.Helper()
		body := admin("GET", "/hr/talent-grid", "", 200)
		if !strings.Contains(body, `"cellId":"`+want+`"`) {
			t.Fatal(body)
		}
	}
	grid("high-mid")
	const bias = "/hr/ai/perf-calibration"
	const query = `{"empId":"user:fangm","draftGrade":"A","draftScore":91}`
	if !strings.Contains(limited("POST", bias, query, 200), "在途项目 0 个") || strings.Contains(admin("POST", bias, query, 200), "在途项目 0 个") {
		t.Fatal("assessment project scope")
	}
	admin("POST", "/hr/contributions/user:fangm", `{"dimension":"渠道","title":"重点渠道","points":4}`, 200)
	grid("high-high")
	for _, track := range []string{"销售序列", "售前方案", "交付售后", "技术开发"} {
		path := "/hr/portrait-molds/" + url.PathEscape(track)
		original, e := getMold(d.DB, track, true)
		if e != nil {
			t.Fatal(e)
		}
		admin("PUT", path, `{"benchmarkScores":[89,88,87,86,85],"educationReq":"本科","coreVendors":["华为"]}`, 200)
		before, e := getMold(d.DB, track, true)
		if e != nil || before.BenchmarkScores[1] != original.BenchmarkScores[1] {
			t.Fatal("unpublished draft in recruitment", track)
		}
		admin("POST", path+"/sync-recruitment", "", 200)
		admin("PUT", path, `{"benchmarkScores":[65,65,65,65,65]}`, 200)
		draft, err := getMold(d.DB, track, false)
		if err != nil || draft.BenchmarkScores[0] != 65 {
			t.Fatal("draft", track, err)
		}
		published, err := getMold(d.DB, track, true)
		if err != nil || published.BenchmarkScores[0] != 89 || len(published.CoreVendors) != 1 {
			t.Fatal("recruiting snapshot", track, err)
		}
	}
}
