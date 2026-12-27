package sales

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func tenderDoc(t *testing.T, path string) []byte {
	t.Helper()
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	part, err := z.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fmt.Fprint(part, `<w:document xmlns:w="word"><w:body>
 <w:p><w:r><w:t>★3.2 项目经理须具有 CI</w:t></w:r><w:r><w:t>SP、HCIE，否则废标</w:t></w:r></w:p>
 <w:p><w:r><w:t>须提供深信服原厂授权函</w:t></w:r></w:p>
 <w:p><w:r><w:t>4.1 防火墙 AF-2000-FH2130B 吞吐量≥20Gbps</w:t></w:r></w:p>
 </w:body></w:document>`)
	if err != nil {
		t.Fatal(err)
	}
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}
func TestNextgenExtract(t *testing.T) {
	for _, path := range []string{"word/document.xml", `word\document.xml`} {
		data := tenderDoc(t, path)
		text, err := extractRFP(bytes.NewReader(data), int64(len(data)), "招标.DOCX")
		if err != nil || !strings.Contains(text, "CISP、HCIE，否则废标\n") || !criticalWords.MatchString(text) || !slices.Equal(certKeys(text), []string{"CISP", "HCIE"}) {
			t.Fatal(text, err)
		}
	}
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n<< /Filter /FlateDecode >>\nstream\n")
	w := zlib.NewWriter(&buf)
	fmt.Fprint(w, "BT [(原厂) (授权函)] TJ T* <FEFF5E9F6807> Tj ET")
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	buf.WriteString("\nendstream\nendobj\n<<>>\nstream\nBT (PMP) Tj ET\nendstream\n")
	text, err := extractRFP(bytes.NewReader(buf.Bytes()), int64(buf.Len()), "x.pdf")
	if err != nil || !strings.Contains(text, "原厂授权函\n废标") || !strings.Contains(text, "PMP") {
		t.Fatal(text, err)
	}
	if _, err := extractRFP(bytes.NewReader(nil), maxRFPFile+1, "x.txt"); err != rfpTooLarge {
		t.Fatal(err)
	}
	if txt, err := extractRFP(strings.NewReader("无效标"), 9, "x.txt"); err != nil || txt != "无效标" {
		t.Fatal(txt, err)
	}
}

func TestNextgenArchive(t *testing.T) {
	if os.Getenv("SALES_TEST_MINIO") != "1" {
		t.Skip("set SALES_TEST_MINIO=1 for MinIO")
	}
	cfg := config.Load()
	if cfg.MinioBucket != "zhonganoa-files" || cfg.MinioEndpoint != "127.0.0.1:19000" {
		t.Fatal("unexpected MinIO configuration")
	}
	client, err := infra.ConnectMinIO(cfg)
	if err != nil {
		t.Fatal(err)
	}
	s := service{&shared.Deps{MinIO: client}}
	ctx := context.Background()
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/", nil)
	data := tenderDoc(t, "word/document.xml")
	f, err := os.CreateTemp(t.TempDir(), "docx-*")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err = f.Write(data); err != nil {
		t.Fatal(err)
	}
	src := rfpSource{name: "招标.docx", file: f, size: int64(len(data))}
	r := rfpReview{ID: uuid.NewString(), ProjectID: "sales-test-" + uuid.NewString()}
	if err := s.archiveRFP(c, &src, &r); err != nil {
		t.Fatal(err)
	}
	key := "sales/rfp/" + r.ProjectID + "/" + r.ID + ".docx"
	defer func() {
		if err := client.RemoveObject(ctx, cfg.MinioBucket, key, minio.RemoveObjectOptions{}); err != nil {
			t.Error(err)
		}
	}()
	if r.FileKey != key {
		t.Fatal(r.FileKey)
	}
	obj, err := client.GetObject(ctx, cfg.MinioBucket, key, minio.GetObjectOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer obj.Close()
	got, err := io.ReadAll(io.LimitReader(obj, int64(len(data)+1)))
	if err != nil || !bytes.Equal(got, data) {
		t.Fatal("归档原件有误", err)
	}
}

func TestNextgenTruthThresholds(t *testing.T) {
	e := dealEvidence{ProjectID: "test", Large: true, Commit: true, Contacts: 1, SlipCount: 2}
	a := e.audit()
	if len(a.Signals) != 3 || len(a.CoachActions) != 3 || a.TruthScore != 0 {
		t.Fatal(a)
	}
	for i, code := range []string{"SINGLE_THREAD", "FAKE_COMMIT", "CHRONIC_SLIP"} {
		if a.Signals[i].Code != code {
			t.Fatal(a)
		}
	}
	for _, active := range []dealEvidence{{Visits: 1}, {Quotes: 1}, {Tests: 1}, {Reviews: 1}} {
		active.Commit, active.Large, active.Contacts, active.SlipCount = true, true, 2, 1
		if got := active.audit(); len(got.Signals) != 0 || got.TruthScore != 100 || len(got.CoachActions) != 3 {
			t.Fatal(got)
		}
	}
}

type nextFeatures struct {
	shared.FeatureChecker
	noHR, noPMP bool
}

func (f *nextFeatures) IsEnabled(ctx context.Context, key string) bool {
	if key == "hr.core" && f.noHR || key == "consign.pmpDelivery" && f.noPMP {
		return false
	}
	return f.FeatureChecker.IsEnabled(ctx, key)
}

func TestNextgenHRBypass(t *testing.T) {
	s := service{&shared.Deps{Features: &nextFeatures{noHR: true}}}
	matches, err := s.matchCertificates(&gorm.DB{Statement: &gorm.Statement{Context: context.Background()}}, "default", []string{"CISP"})
	if err != nil || matches == nil || len(matches) != 0 {
		t.Fatal(matches, err)
	}
}

func TestNextgenPostgres(t *testing.T) {
	db := salesDB(t)
	run := func(q string, args ...any) {
		t.Helper()
		if err := db.Exec(q, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, file := range []string{"005_synergy_portal_reports", "007_assets_channels_master", "011_consign_pmp_delivery", "024_customer_profile", "053_runtime_config_bridge", "058_pricing_anchor_expense_bidding", "063_bidding_rfp_ai_reviews", "067_deal_truthfulness_signals"} {
		sql, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(sql))
		if strings.HasPrefix(file, "06") {
			run(string(sql))
		}
	}
	run(`ALTER TABLE sal_projects ADD COLUMN tenant_id text DEFAULT 'default';
 ALTER TABLE sys_notifications ADD COLUMN tenant_id text NOT NULL DEFAULT 'default';
 CREATE TABLE hr_employee_archives (id text primary key,name text,status text,offboard_date date,tenant_id text);
 CREATE TABLE hr_employee_certificates (id text primary key,employee_id text,name text,expire_date date,issue_date date);
 INSERT INTO hr_employee_archives VALUES ('u1','张工','active',null,'default'),('u2','前员工','resigned',null,'default'),('u3','他司','active',null,'other');
 INSERT INTO hr_employee_certificates VALUES ('1','u1','CISP',current_date,null),('2','u1','HCIE',current_date-1,null),
 ('3','u2','HCIE',null,null),('4','u3','HCIE',null,null),('5','u1','CISP-PTE',null,null);
 ALTER TABLE hr_employee_certificates ADD COLUMN vendor_brand text DEFAULT '';
 INSERT INTO crm_customers(id,code,name,normalized_name,credit_code,owner_id) VALUES('nb2','nb2','验真客户','验真客户','914401XXXXXNB2XXXX','user:wanghy');
 INSERT INTO crm_customer_contacts(id,customer_id,name,status) VALUES ('c1','nb2','甲','在职'),('c2','nb2','乙','已离职');
 UPDATE sal_projects SET expected_amount=500000,win_status='必签',customer_id='nb2',expected_sign_date='2027-01-01' WHERE id='sal-p-1';
 UPDATE sal_projects SET tenant_id='other' WHERE id='sal-p-6';
 UPDATE bas_products SET spec='吞吐量 25Gbps' WHERE model='AF-2000-FH2130B';
 INSERT INTO syn_daily_reports(id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,plan_content,status,source_project_id)
 VALUES('old',current_date-25,to_char(current_date-25,'YYYY-MM'),'user:wanghy','王','d','销售','拜访','现场上门','沟通','跟进中','sal-p-1')`)
	deps := &shared.Deps{DB: db}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}
	features := &nextFeatures{FeatureChecker: deps.Features}
	deps.Features = features
	owner := &shared.AuthUser{ID: "user:wanghy", Name: "王", RoleIDs: []string{"role:sales"}}
	peer := &shared.AuthUser{ID: "user:fangm", Name: "方", RoleIDs: []string{"role:sales"}}
	admin := &shared.AuthUser{ID: "manager", IsAdmin: true}
	actor := owner
	router := gin.New()
	RegisterRoutes(router.Group("/api/v1", func(c *gin.Context) {
		c.Set(shared.ContextUserKey, actor)
		c.Next()
		if len(c.Errors) > 0 {
			t.Log(c.Errors)
		}
	}), deps)
	call := func(method, path, body, ct string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/sales/projects/"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", first(ct, "application/json"))
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	const audit = "truthfulness-audit?winStatus=必签&onlyRisky=true"
	const coach = "sal-p-1/coach-review"
	const reviews = "sal-p-3/rfp-reviews/"
	const analyze = "sal-p-3/rfp-analyze"
	for _, date := range []string{"2027-01-04", "2027-01-08", "2027-01-12", "2027-01-12"} {
		call("PATCH", "sal-p-1", `{"expectedSignDate":"`+date+`"}`, "", 200)
	}
	var count int64
	if err := db.Raw(`SELECT count(*) FROM sal_project_tracks t JOIN sal_projects p ON t.project_id=p.id
 WHERE p.id='sal-p-1' AND p.last_sign_date_prev='2027-01-08' AND action='预签日推迟'`).Scan(&count).Error; err != nil || count != 2 {
		t.Fatal(count, err)
	}
	body := call("GET", audit, "", "", 200)
	for _, want := range []string{"SINGLE_THREAD", "FAKE_COMMIT", "CHRONIC_SLIP", `"slipCount":2`} {
		if !strings.Contains(body, want) {
			t.Fatal(body)
		}
	}
	if strings.Contains(body, "sal-p-6") || strings.Contains(body, "sal-p-5") {
		t.Fatal(body)
	}
	call("POST", coach, `{"dismissSignalCode":"FAKE_COMMIT","managerNote":"已核实"}`, "", 403)
	call("PATCH", "sal-p-6", `{"expectedSignDate":"2028-01-01"}`, "", 404)
	actor = peer
	call("POST", analyze, "bad", "", 404)
	call("GET", reviews+"latest", "", "", 404)
	call("POST", coach, `{"actionTitle":"越权"}`, "", 404)
	actor = admin
	call("POST", coach, `{"dismissSignalCode":"CHRONIC_SLIP","managerNote":"已核实","actionTitle":"确认预算","dueDate":"2027-02-01"}`, "", 200)
	if err := db.Raw(`SELECT count(*) FROM syn_work_plans p JOIN sys_notifications n ON n.user_id=p.owner_id WHERE p.title='确认预算' AND p.date='2027-02-01' AND n.biz_id='sal-p-1' AND p.owner_id='user:wanghy'`).Scan(&count).Error; err != nil || count != 1 {
		t.Fatal(count, err)
	}
	actor = owner
	if body = call("GET", audit, "", "", 200); strings.Contains(body, "CHRONIC_SLIP") {
		t.Fatal(body)
	}
	run("UPDATE del_pmp_orders SET project_id='sal-p-1',created_at=now() WHERE order_type='POC_TEST'")
	if body = call("GET", audit, "", "", 200); strings.Contains(body, "FAKE_COMMIT") {
		t.Fatal(body)
	}
	features.noPMP = true
	if body = call("GET", audit, "", "", 200); !strings.Contains(body, "FAKE_COMMIT") {
		t.Fatal(body)
	}
	run("UPDATE syn_daily_reports SET report_date=current_date, report_month=to_char(current_date,'YYYY-MM') WHERE id='old'")
	if body = call("GET", audit, "", "", 200); strings.Contains(body, "FAKE_COMMIT") {
		t.Fatal(body)
	}
	run("UPDATE syn_daily_reports SET work_mode='远程电话' WHERE id='old'")
	run(`INSERT INTO sal_quote_versions(id,project_id,version_no,version_label,total_sales_amount,total_cost_amount,gross_margin_pct,items_json,created_by)
 VALUES ('q1','sal-p-1',1,'报价',500000,300000,40,'[]','user:wanghy')`)
	if body = call("GET", audit, "", "", 200); strings.Contains(body, "FAKE_COMMIT") {
		t.Fatal(body)
	}
	run("UPDATE sal_quote_versions SET created_at=now()-interval '22 days' WHERE id='q1'")
	run("UPDATE sal_projects SET expected_amount=300000, win_rate=75, win_status='可控' WHERE id='sal-p-1'")
	if body = call("GET", "truthfulness-audit?winStatus=可控", "", "", 200); !strings.Contains(body, "FAKE_COMMIT") || !strings.Contains(body, "SINGLE_THREAD") {
		t.Fatal(body)
	}
	run("UPDATE sal_projects SET expected_amount=299999.99, win_rate=74 WHERE id='sal-p-1'")
	if body = call("GET", "truthfulness-audit?winStatus=可控&onlyRisky=true", "", "", 200); strings.Contains(body, "sal-p-1") {
		t.Fatal(body)
	}
	if body = call("GET", reviews+"latest", "", "", 200); !strings.Contains(body, `"data":null`) {
		t.Fatal(body)
	}
	var buf bytes.Buffer
	form := multipart.NewWriter(&buf)
	file, err := form.CreateFormFile("file", "招标.docx")
	if err != nil {
		t.Fatal(err)
	}
	file.Write(tenderDoc(t, `word\document.xml`))
	form.Close()
	body = call("POST", analyze, buf.String(), form.FormDataContentType(), 200)
	var res struct{ Data rfpReview }
	if err = json.Unmarshal([]byte(body), &res); err != nil {
		t.Fatal(err)
	}
	r := res.Data
	if len(r.DisqualifyRisks) != 2 || r.DisqualifyRisks[0].Status != "gap" || len(r.CertMatches) != 2 || r.CertMatches[0].InStockCount != 1 || r.CertMatches[1].InStockCount != 0 || r.TendencyBrand != "深信服" || !strings.Contains(body, "张工") || !strings.Contains(body, "吞吐量 25Gbps") || !strings.Contains(body, "正偏离") {
		t.Fatal(body)
	}
	path := reviews + r.ID
	actor = peer
	call("GET", path+"/export", "", "", 404)
	call("PUT", path, "{}", "", 404)
	actor = owner
	for range 2 {
		body = call("PUT", path, `{"deviationRows":[{"tenderSpec":"<script>","deviation":"正偏离"}],"confirm":true,"syncToAuthLetters":true}`, "", 200)
		if !strings.Contains(body, `"confirmedBy":"user:wanghy"`) {
			t.Fatal(body)
		}
	}
	if body = call("GET", "sal-p-3/bidding", "", "", 200); strings.Count(body, "未申请") != 1 {
		t.Fatal(body)
	}
	if body = call("GET", path+"/export", "", "", 200); !strings.Contains(body, "&lt;script&gt;") || strings.Contains(body, "<script>") {
		t.Fatal(body)
	}
	// 原厂已签发且仍有效时不再误报，过期函不能当作已满足。
	run(`UPDATE sal_project_biddings SET auth_letters_json='[{"brand":"深信服","authType":"唯一授权函","status":"已签发"},{"brand":"华为","authType":"唯一授权函","status":"已签发","validUntil":"2000-01-01"}]' WHERE project_id='sal-p-3'`)
	body = call("POST", analyze, `{"rawText":"深信服、华为原厂授权函。★技术要求：项目预算500000元，联系13812345678"}`, "", 200)
	if !strings.Contains(body, "已过期") || !strings.Contains(body, "已签发") || strings.Contains(body, "500000") || strings.Contains(body, "13812345678") {
		t.Fatal(body)
	}
	if err := json.Unmarshal([]byte(body), &res); err != nil {
		t.Fatal(err)
	}
	payload, err := json.Marshal(res.Data)
	if err != nil {
		t.Fatal(err)
	}
	call("PUT", reviews+res.Data.ID, string(payload), "", 200)
	actor = admin
	if body = call("GET", reviews+"latest", "", "", 200); !strings.Contains(body, "500000元") || !strings.Contains(body, "13812345678") {
		t.Fatal(body)
	}
	actor = owner
	features.noHR = true
	run("DROP TABLE hr_employee_certificates")
	if body = call("GET", reviews+"latest", "", "", 200); strings.Contains(body, "张工") || !strings.Contains(body, `"certMatches":[]`) {
		t.Fatal(body)
	}
	if body = call("POST", analyze, `{"rawText":"★须提供PMP证书和社保，否则无效标"}`, "", 200); !strings.Contains(body, `"certMatches":[]`) || !strings.Contains(body, "无效标") {
		t.Fatal(body)
	}
}
