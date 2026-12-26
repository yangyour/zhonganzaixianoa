package methodology

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/shared"
)

type voucherPermissions struct {
	*testPerm
	download bool
}

func (p *voucherPermissions) HasAction(ctx context.Context, u *shared.AuthUser, r, a string) bool {
	if r == "data" && a == "download" {
		return p.download
	}
	return p.testPerm.HasAction(ctx, u, r, a)
}

func checkPriceVoucher(t *testing.T, cfg *config.Config, deps *shared.Deps, router http.Handler, u *shared.AuthUser, perm *testPerm, flags *features, pending, rejected Approval) {
	prior, priorUser, priorPerm, priorFlags := *deps, *u, *perm, *flags
	defer func() { *deps, *u, *perm, *flags = prior, priorUser, priorPerm, priorFlags }()
	perms := &voucherPermissions{perm, true}
	deps.Perm, deps.Cfg, deps.MinIO = perms, cfg, nil
	const base = "/api/v1/sales/price-approvals"
	url := func(a string, p int64) string {
		return base + "/" + a + "/payments/" + strconv.FormatInt(p, 10) + "/voucher"
	}
	if len(pending.Payments) != 1 || pending.Payments[0].ID <= 0 || !pending.Payments[0].CanUploadVoucher {
		t.Fatal("missing persistent payment ID or upload permission")
	}
	id := pending.Payments[0].ID
	path := url(pending.ID, id)
	run := func(req *http.Request, status int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: %d want %d", req.Method, req.URL.Path, w.Code, status)
		}
		return w
	}
	get := func(path string, status int) *httptest.ResponseRecorder {
		t.Helper()
		return run(httptest.NewRequest("GET", path, nil), status)
	}
	upload := func(path, field, quote string, payload []byte, status int) *httptest.ResponseRecorder {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		if quote != "" {
			if err := form.WriteField("quote", quote); err != nil {
				t.Fatal(err)
			}
		}
		f, err := form.CreateFormFile(field, "原厂批文.png")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.Write(payload); err != nil {
			t.Fatal(err)
		}
		if err = form.Close(); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", path, &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		return run(req, status)
	}
	var pngData bytes.Buffer
	if err := png.Encode(&pngData, image.NewRGBA(image.Rect(0, 0, 3, 3))); err != nil {
		t.Fatal(err)
	}
	data := pngData.Bytes()
	const quote = `{"projectId":"p","items":[{"quantity":1,"salesUnitPrice":100,"purchaseUnitPrice":90}],"payments":[{"supplierName":"甲","purchaseAmount":40,"objectKey":"sales/attachments/forged","canUploadVoucher":true,"voucher":{"name":"bad"}},{"supplierName":"乙","purchaseAmount":50,"vendorApprovalNo":"V-2"}]}`
	get(path, 404)
	upload(path, "file", "", []byte("not an image"), 400)
	upload(path, "file", "", data, 500)
	perm.canSubmit = false
	upload(path, "file", "", data, 403)
	perm.canSubmit = true
	if got := upload(base, "voucher-1", quote, data, 500); !strings.Contains(got.Body.String(), errVoucherStorage.Error()) {
		t.Fatal("missing storage not reported")
	}
	upload(base, "voucher-2", quote, data, 400)
	upload(url(rejected.ID, rejected.Payments[0].ID), "file", "", data, 400)
	upload(url(pending.ID, rejected.Payments[0].ID), "file", "", data, 404)
	perm.unmask = false
	get(path, 403)
	upload(path, "file", "", data, 403)
	upload(base, "voucher-1", quote, data, 403)
	perm.unmask = true
	flags.price = false
	upload(path, "file", "", data, 403)
	get(path, 403)
	flags.price = true
	var count int64
	if err := deps.DB.Table("sal_price_approvals").Where("project_id='p'").Count(&count).Error; err != nil || count != 1 {
		t.Fatal("failed upload created an approval", count, err)
	}
	if os.Getenv("METHODOLOGY_TEST_VOUCHER_MINIO") != "1" {
		t.Log("Real voucher objects not requested")
		return
	}
	if cfg.MinioEndpoint != "127.0.0.1:19000" || cfg.MinioBucket != voucherBucket || cfg.MinioAccessKey == "" || cfg.MinioSecretKey == "" {
		t.Fatal("unexpected OA storage configuration")
	}
	tr, err := minio.DefaultTransport(cfg.MinioUseSSL)
	if err != nil {
		t.Fatal("MinIO transport unavailable")
	}
	tr.Proxy = nil
	defer tr.CloseIdleConnections()
	keys := map[string]bool{}
	wire := attachmentTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != cfg.MinioEndpoint || !strings.HasPrefix(r.URL.Path, "/"+voucherBucket+"/") {
			t.Fatal("unexpected object destination")
		}
		if r.Method == http.MethodPut {
			k := strings.TrimPrefix(r.URL.Path, "/"+voucherBucket+"/")
			v, err := uuid.Parse(strings.TrimPrefix(k, voucherPrefix))
			if err != nil || k != voucherPrefix+v.String() {
				t.Fatal("unexpected voucher key")
			}
			keys[k] = true
		}
		return tr.RoundTrip(r)
	})
	client, err := minio.New(cfg.MinioEndpoint, &minio.Options{Creds: credentials.NewStaticV4(cfg.MinioAccessKey, cfg.MinioSecretKey, ""), Secure: cfg.MinioUseSSL, BucketLookup: minio.BucketLookupPath, Transport: wire})
	if err != nil {
		t.Fatal("MinIO client unavailable")
	}
	deps.MinIO = client
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		for k := range keys {
			if err := client.RemoveObject(ctx, voucherBucket, k, minio.RemoveObjectOptions{}); err != nil {
				t.Error("voucher cleanup failed")
			}
			if _, err := client.StatObject(ctx, voucherBucket, k, minio.StatObjectOptions{}); minio.ToErrorResponse(err).Code != "NoSuchKey" {
				t.Error("voucher cleanup not verified")
			}
		}
		if !t.Failed() {
			t.Logf("MinIO voucher cleanup verified for %d isolated objects", len(keys))
		}
	}()
	reply := upload(path, "file", "", data, 200)
	if !strings.Contains(reply.Body.String(), "原厂批文.png") || strings.Contains(reply.Body.String(), voucherPrefix) {
		t.Fatal("invalid upload receipt")
	}
	upload(path, "file", "", data, 400)
	checkFile := func(uri string) {
		t.Helper()
		w := get(uri, 200)
		if !bytes.Equal(w.Body.Bytes(), data) || w.Header().Get("Content-Type") != "image/png" || !strings.HasPrefix(w.Header().Get("Content-Disposition"), "attachment;") || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
			t.Fatal("unexpected voucher bytes or headers")
		}
	}
	checkFile(path)
	checkFile(strings.Replace(path, "sales/price-approvals", "pricing/approvals", 1))
	checkHidden := func() {
		t.Helper()
		got := get(base+"/"+pending.ID, 200).Body.String()
		if strings.Contains(got, "原厂批文") || strings.Contains(got, "purchaseUnitPrice") || strings.Contains(got, "payments") {
			t.Fatal("masked approval exposed voucher or cost")
		}
	}
	perm.unmask = false
	checkHidden()
	get(path, 403)
	perm.unmask = true
	perms.download = false
	get(path, 403)
	if strings.Contains(get(base+"/"+pending.ID, 200).Body.String(), "原厂批文") {
		t.Fatal("download denied but metadata exposed")
	}
	perms.download = true
	u.ID, u.DataScope = "tech", shared.ScopeBusinessRelated
	checkHidden()
	get(path, 403)
	u.DataScope = shared.ScopeSelfOnly
	get(path, 404)
	var reviewer string
	if err := deps.DB.Table("wf_tasks").Select("assignee_id").Where("instance_id=? AND task_type='APPROVE'", pending.WorkflowID).Limit(1).Row().Scan(&reviewer); err != nil {
		t.Fatal(err)
	}
	u.ID, u.DataScope = reviewer, shared.ScopeAll
	checkFile(path)
	upload(path, "file", "", data, 403)
	u.ID, u.DataScope = "owner", shared.ScopeSelfOnly
	result := upload(base, "voucher-1", quote, data, 200).Body.String()
	var out struct{ Data Approval }
	if err := json.Unmarshal([]byte(result), &out); err != nil || len(out.Data.Payments) != 2 || strings.Contains(result, "objectKey") || strings.Contains(result, voucherPrefix) || out.Data.Payments[0].Voucher != nil || out.Data.Payments[1].Voucher == nil {
		t.Fatal("quote attachment binding failed")
	}
	second := out.Data.Payments[1].ID
	get(url(out.Data.ID, out.Data.Payments[0].ID), 404)
	get(url(pending.ID, second), 404)
	get(url(out.Data.ID, id), 404)
	checkFile(url(out.Data.ID, second))
	var saved []Payment
	if err := deps.DB.Table("sal_price_purchase_payments").Where("approval_id=?", out.Data.ID).Order("id").Find(&saved).Error; err != nil || len(saved) != 2 || saved[0].ObjectKey != "" || !keys[saved[1].ObjectKey] || saved[1].VoucherUploadedBy != "owner" || saved[1].VoucherUploadedAt == nil {
		t.Fatal("invalid metadata or object key injection")
	}
	if detail := get(base+"/"+out.Data.ID, 200).Body.String(); !strings.Contains(detail, "原厂批文.png") || strings.Contains(detail, voucherPrefix) {
		t.Fatal("voucher detail missing or exposed storage key")
	}
	upload(base, "voucher-1", strings.Replace(quote, `"quantity":1`, `"quantity":0`, 1), data, 400)
	var removed int
	for k := range keys {
		if _, err := client.StatObject(context.Background(), voucherBucket, k, minio.StatObjectOptions{}); minio.ToErrorResponse(err).Code == "NoSuchKey" {
			removed++
		}
	}
	if len(keys) != 3 || removed != 1 {
		t.Fatal("failed quote left orphaned object")
	}
	if err := deps.DB.Table("sal_price_purchase_payments").Where("id=?", second).Update("object_key", "sales/attachments/"+uuid.NewString()).Error; err != nil {
		t.Fatal(err)
	}
	get(url(out.Data.ID, second), 404)
	deps.MinIO = nil
	get(path, 500)
	t.Log("Real MinIO quote and supplemental upload, exact bytes, row binding, ACL, failed quote compensation verified")
}
