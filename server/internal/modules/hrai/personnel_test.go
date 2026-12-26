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
	cand := key(call("POST", "/hr/candidates", `{"name":"张测试","dept":"测试部","track":"销售序列","applyTitle":"销售代表","vendorCerts":["华为"],"school":"学校","candScores":`+scores+`}`, 200))
	path := "/hr/candidates/" + cand
	call("POST", path+"/advance", `{"stage":"Offer待入职"}`, 409)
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
