package methodology

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/shared"
)

// Use only the pre-existing OA bucket. The metadata lives in the caller's
// rollback-only schema. Cleanup is limited to the UUID from this request.
func checkRealAttachment(t *testing.T, cfg *config.Config, deps *shared.Deps, router http.Handler) {
	t.Helper()
	const bucket = "zhonganoa-files"
	if cfg.MinioEndpoint != "127.0.0.1:19000" || cfg.MinioBucket != bucket || cfg.MinioAccessKey == "" || cfg.MinioSecretKey == "" {
		t.Fatal("unexpected OA storage configuration")
	}
	transport, err := minio.DefaultTransport(cfg.MinioUseSSL)
	if err != nil {
		t.Fatal("MinIO transport unavailable")
	}
	transport.Proxy = nil
	defer transport.CloseIdleConnections()
	var key string
	wire := attachmentTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != cfg.MinioEndpoint || !strings.HasPrefix(r.URL.Path, "/"+bucket+"/") {
			t.Fatal("unexpected object destination")
		}
		if r.Method == http.MethodPut {
			candidate := strings.TrimPrefix(r.URL.Path, "/"+bucket+"/")
			id, err := uuid.Parse(strings.TrimPrefix(candidate, "sales/attachments/"))
			if err != nil || candidate != "sales/attachments/"+id.String() || key != "" && key != candidate {
				t.Fatal("unexpected attachment key")
			}
			key = candidate
		}
		return transport.RoundTrip(r)
	})
	client, err := minio.New(cfg.MinioEndpoint, &minio.Options{
		Creds: credentials.NewStaticV4(cfg.MinioAccessKey, cfg.MinioSecretKey, ""), Secure: cfg.MinioUseSSL,
		BucketLookup: minio.BucketLookupPath, Transport: wire,
	})
	if err != nil {
		t.Fatal("MinIO client unavailable")
	}
	defer func() {
		if key == "" {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()
		if err := client.RemoveObject(ctx, bucket, key, minio.RemoveObjectOptions{}); err != nil {
			t.Fatalf("remove test attachment failed: %s", key)
		}
		_, err := client.StatObject(ctx, bucket, key, minio.StatObjectOptions{})
		if err == nil || minio.ToErrorResponse(err).Code != "NoSuchKey" {
			t.Fatalf("test attachment cleanup not verified: %s", key)
		}
		t.Log("OA attachment removed; StatObject returned NoSuchKey")
	}()
	prevClient, prevConfig := deps.MinIO, deps.Cfg
	deps.MinIO, deps.Cfg = client, cfg
	defer func() { deps.MinIO, deps.Cfg = prevClient, prevConfig }()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	data := "attachment-check-" + uuid.NewString()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	file, err := form.CreateFormFile("file", data+".txt")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(file, data); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/v1/sales/projects/p/attachments", &body).WithContext(ctx)
	req.Header.Set("Content-Type", form.FormDataContentType())
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	var out struct{ Data struct{ ID string } }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || key != "sales/attachments/"+out.Data.ID {
		t.Fatalf("OA upload failed, status %d", w.Code)
	}
	for path, status := range map[string]int{"/p/attachments": 200, "/p/attachments/" + out.Data.ID: 200, "/x/attachments/" + out.Data.ID: 404, "/other/attachments/" + out.Data.ID: 404} {
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/sales/projects"+path, nil).WithContext(ctx))
		if w.Code != status || status == 200 && (path == "/p/attachments" && !strings.Contains(w.Body.String(), out.Data.ID) || path != "/p/attachments" && w.Body.String() != data) {
			t.Fatalf("attachment route %s: %d", path, w.Code)
		}
	}
	var count int64
	if err := deps.DB.Table("sal_project_attachments").Where("id=? AND project_id='p' AND uploaded_by='owner' AND object_key=? AND size_bytes=?", out.Data.ID, key, len(data)).Count(&count).Error; err != nil || count != 1 {
		t.Fatal("attachment metadata mismatch")
	}
	object, err := client.GetObject(ctx, bucket, key, minio.GetObjectOptions{})
	if err != nil {
		t.Fatal("read test attachment failed")
	}
	defer object.Close()
	got, err := io.ReadAll(io.LimitReader(object, int64(len(data)+1)))
	if err != nil || string(got) != data {
		t.Fatal("attachment verification failed")
	}
	t.Log("OA upload, isolated metadata and exact object contents verified")
}
