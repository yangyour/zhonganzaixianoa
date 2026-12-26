package hrai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"zhonganoa-server/internal/shared"
)

func TestOriginalFormats(t *testing.T) {
	for _, name := range []string{"../简历.pdf", "文件.html", "file.png", "a.docx", "a.pdf\r\n.txt"} {
		if validOriginal(name, []byte("%PDF-1.7\n")) {
			t.Fatal(name)
		}
	}
	if validOriginal("cv.pdf", nil) || !validOriginal("履历.PDF", []byte("%PDF-1.7\n")) {
		t.Fatal("format")
	}
}

// 只记录本用例实际写过的随机键，用于验证失败补偿和清理，不枚举桶。
type originalTestTransport struct{ keys []string }

func (tr *originalTestTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.Method == "PUT" {
		key := strings.TrimPrefix(r.URL.Path, "/"+originalBucket+"/")
		if !strings.HasPrefix(key, "hr/originals/") || uuid.Validate(strings.TrimPrefix(key, "hr/originals/")) != nil {
			return nil, fmt.Errorf("unexpected test object")
		}
		tr.keys = append(tr.keys, key)
	}
	return http.DefaultTransport.RoundTrip(r)
}

// HRAI_TEST_PG=1 HRAI_TEST_MINIO=1，在 TestPostgres 的随机 schema 内运行。
func testOriginals(t *testing.T, d *shared.Deps) {
	cfg := d.Cfg
	if cfg.MinioBucket != originalBucket || cfg.MinioEndpoint != "127.0.0.1:19000" {
		t.Fatal("unexpected storage")
	}
	tr := &originalTestTransport{}
	client, err := minio.New(cfg.MinioEndpoint, &minio.Options{
		Creds: credentials.NewStaticV4(cfg.MinioAccessKey, cfg.MinioSecretKey, ""), Secure: cfg.MinioUseSSL, Transport: tr,
	})
	if err != nil {
		t.Fatal("MinIO client")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	missing := func(key string) bool {
		_, err := client.StatObject(ctx, originalBucket, key, minio.StatObjectOptions{})
		return minio.ToErrorResponse(err).Code == "NoSuchKey"
	}
	defer func() {
		for _, key := range tr.keys {
			if err := client.RemoveObject(ctx, originalBucket, key, minio.RemoveObjectOptions{}); err != nil || !missing(key) {
				t.Error("test object cleanup")
			}
		}
		t.Logf("originals: %d writes checked for cleanup", len(tr.keys))
	}()
	exec := func(sql string) {
		t.Helper()
		if err := d.DB.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("SAVEPOINT originals")
	defer exec("ROLLBACK TO SAVEPOINT originals")
	exec(`INSERT INTO hr_candidates(id,name,dept_id,track,status,vendor_certs) VALUES('hr-file','合成样本','dept:sales-1','销售序列','offer','["华为"]')`)
	deps := *d
	flags := featureFlags{"hr.core": true}
	deps.Features = flags
	hr := &shared.AuthUser{ID: "user:admin", Role: "HR"}
	other := &shared.AuthUser{ID: "user:fangm", Role: "sales", IsDeptLead: true, DataScope: shared.ScopeAll}
	actor := hr
	router := gin.New()
	router.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	RegisterRoutes(router.Group(""), &deps)
	send := func(req *http.Request, code int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != code {
			t.Fatalf("%s %s: got %d want %d", req.Method, req.URL.Path, w.Code, code)
		}
		if strings.Contains(w.Body.String(), "hr/originals/") || strings.Contains(w.Body.String(), "digest") {
			t.Fatal("private metadata exposed")
		}
		return w
	}
	read := func(url string, code int) *httptest.ResponseRecorder {
		t.Helper()
		return send(httptest.NewRequest("GET", url, nil), code)
	}
	upload := func(url, name, body, vendor, cert string, code int) string {
		t.Helper()
		var buf bytes.Buffer
		form := multipart.NewWriter(&buf)
		f, e := form.CreateFormFile("file", name)
		if e != nil {
			t.Fatal(e)
		}
		_, _ = f.Write([]byte(body))
		_ = form.WriteField("vendor", vendor)
		_ = form.WriteField("certificateId", cert)
		_ = form.Close()
		req := httptest.NewRequest("POST", url, &buf)
		req.Header.Set("Content-Type", form.FormDataContentType())
		w := send(req, code)
		if code != 200 {
			return ""
		}
		var result struct{ Data originalFile }
		if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Data.ID == "" || result.Data.Name != name || result.Data.SizeBytes != int64(len(body)) {
			t.Fatal("upload metadata")
		}
		return result.Data.ID
	}
	const candidate = "/hr/candidates/hr-file/originals"
	const cv = "%PDF-1.4\n% synthetic-resume\n%%EOF"
	const cert = "%PDF-1.4\n% synthetic-certificate\n%%EOF"
	deps.MinIO = nil
	upload(candidate, "履历.pdf", cv, "", "", 500)
	if !strings.Contains(read(candidate, 200).Body.String(), `"data":[]`) {
		t.Fatal("failed upload persisted")
	}
	deps.MinIO = client
	upload(candidate, "履历.pdf", "invalid", "", "", 400)
	upload(candidate, "证书.pdf", cert, "未知厂商", "", 400)
	actor = other
	read(candidate, 403)
	upload(candidate, "履历.pdf", cv, "", "", 403)
	actor = hr
	exec("ALTER TABLE hr_original_files ADD CONSTRAINT reject_file CHECK (name<>'reject.pdf')")
	upload(candidate, "reject.pdf", cv, "", "", 400)
	if len(tr.keys) != 1 || !missing(tr.keys[0]) {
		t.Fatal("database rollback leaked object")
	}
	resume := upload(candidate, "履历.pdf", cv, "", "", 200)
	if retry := upload(candidate, "履历.pdf", cv, "", "", 200); retry != resume || !missing(tr.keys[len(tr.keys)-1]) {
		t.Fatal("non-idempotent upload")
	}
	vendorFile := upload(candidate, "原厂.pdf", cert, "华为", "", 200)
	if got := read(candidate+"/"+resume, 200); got.Body.String() != cv || !strings.Contains(got.Header().Get("Content-Disposition"), "attachment") {
		t.Fatal("resume download")
	}
	call := testAPI(t, &deps, hr)
	call("PUT", "/hr/candidates/hr-file", `{"resumeKey":"untrusted"}`, 400)
	raw := call("POST", "/hr/candidates/hr-file/onboard", `{"username":"hr-synthetic","baseSalary":100}`, 200)
	var hire struct{ Data struct{ EmployeeID string } }
	if json.Unmarshal([]byte(raw), &hire) != nil || hire.Data.EmployeeID == "" {
		t.Fatal("onboarding")
	}
	id := hire.Data.EmployeeID
	emp := "/hr/employees/" + id + "/originals"
	upload(candidate, "履历.pdf", cv, "", "", 409)
	var certID string
	if err := d.DB.Raw("SELECT id FROM hr_employee_certificates WHERE employee_id=? AND vendor_brand='华为'", id).Row().Scan(&certID); err != nil {
		t.Fatal(err)
	}
	upload("/hr/employees/user:fangm/originals", "证书.pdf", cert, "", certID, 404)
	add := upload(emp, "续证.pdf", cert+"\n", "", certID, 200)
	actor = other
	read(emp, 403)
	read(emp+"/"+resume, 403)
	read("/hr/employees/user:fangm/originals/"+resume, 404)
	actor = &shared.AuthUser{ID: id}
	read(candidate+"/"+resume, 403)
	upload(emp, "履历.pdf", cv, "", "", 403)
	list := read(emp, 200).Body.String()
	if strings.Count(list, certID) != 2 || !strings.Contains(list, resume) {
		t.Fatal("employee links")
	}
	for file, want := range map[string]string{resume: cv, vendorFile: cert, add: cert + "\n"} {
		got := read(emp+"/"+file, 200)
		if got.Body.String() != want || !strings.Contains(got.Header().Get("Cache-Control"), "no-store") {
			t.Fatal("archive mismatch")
		}
	}
	flags["hr.core"] = false
	read(emp+"/"+resume, 403)
	flags["hr.core"] = true
	actor = hr
	if err := client.RemoveObject(ctx, originalBucket, "hr/originals/"+add, minio.RemoveObjectOptions{}); err != nil {
		t.Fatal("test remove")
	}
	read(emp+"/"+add, 500)
	upload(emp, "续证.pdf", cert+"\n", "", certID, 500)
	call("POST", "/hr/employees/"+id+"/lifecycle", `{"action":"离职归档","detail":"隔离验证"}`, 200)
	upload(emp, "履历.pdf", cv, "", "", 404)
	read(emp+"/"+resume, 200)
	if err := client.RemoveObject(ctx, originalBucket, "hr/originals/"+resume, minio.RemoveObjectOptions{}); err != nil {
		t.Fatal("test remove")
	}
	read(emp+"/"+resume, 500)
	actor = &shared.AuthUser{ID: id}
	read(emp+"/"+vendorFile, 403)
}
