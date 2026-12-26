package org

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/shared"
)

func TestSettingsStorage(t *testing.T) {
	cfg := &config.Config{MinioBucket: "zhonganoa-files", MinioEndpoint: "127.0.0.1:19000"}
	calls, status := 0, 200
	transport := externalTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.Method != "HEAD" || req.URL.Host != cfg.MinioEndpoint || strings.Trim(req.URL.Path, "/") != cfg.MinioBucket {
			t.Fatal("unexpected storage request")
		}
		return &http.Response{StatusCode: status, Header: http.Header{"Location": []string{"http://127.0.0.1/"}}, Body: io.NopCloser(strings.NewReader("")), Request: req}, nil
	})
	client, err := minio.New(cfg.MinioEndpoint, &minio.Options{Transport: transport, Region: "us-east-1", Creds: credentials.NewStaticV4("", "", "")})
	if err != nil {
		t.Fatal(err)
	}
	m := NewModule(&shared.Deps{Cfg: cfg, MinIO: client})
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	saved := map[string]any{"protocol": "MinIO / S3", "endpoint": cfg.MinioEndpoint, "bucket": cfg.MinioBucket, "useSSL": false}
	for key, value := range map[string]any{"protocol": "SFTP", "endpoint": "127.0.0.1:18050", "bucket": "other", "useSSL": true} {
		original := saved[key]
		saved[key] = value
		if ok, _ := m.testSavedChannel(ctx, "storage", saved); ok || calls != 0 {
			t.Fatal("used mismatched storage", key)
		}
		saved[key] = original
	}
	for i, code := range []int{200, 302, 403, 404} {
		status = code
		ok, _ := m.testSavedChannel(ctx, "storage", saved)
		if ok != (code == 200) || calls != i+1 {
			t.Fatalf("storage status %d result %t calls %d", code, ok, calls)
		}
	}
}

func TestSettingsMail(t *testing.T) {
	for _, host := range []string{"localhost", "127.0.0.1", "[::1]", "10.1.2.3", "smtp.internal", "smtp.example.org:25", "user@smtp.example.org", "smtp.example.org/?token=x", "mail.example.org\r\n"} {
		if validMailServer(host, 465, true) {
			t.Fatal("invalid mail host accepted")
		}
	}
	for _, port := range []float64{0, 22, 443, 5673, 587.1, 18050, 65536} {
		if validMailServer("mail.example.org", port, true) || validMailServer("mail.example.org", port, false) {
			t.Fatal("invalid mail port")
		}
	}
	if !validMailServer("mail.example.org", 465, true) || !validMailServer("mail.example.org", 587, false) || validMailServer("mail.example.org", 465, false) {
		t.Fatal("mail TLS mode")
	}
	for _, s := range []string{"220 ready\r\n", "220-example.org\r\n220 ready\r\n"} {
		if !smtpGreeting(strings.NewReader(s)) {
			t.Fatal("missing SMTP greeting")
		}
	}
	for _, s := range []string{"HTTP/1.1 200 OK\r\n", "421 unavailable\r\n", "220-incomplete\r\n", "220 no terminator", "220 " + strings.Repeat("x", 600) + "\r\n"} {
		if smtpGreeting(strings.NewReader(s)) {
			t.Fatal("invalid SMTP greeting")
		}
	}
}

func TestSettingsResolution(t *testing.T) {
	public := netip.MustParseAddr("8.8.8.8")
	addresses := []netip.Addr{public}
	calls := 0
	resolver := func(context.Context, string, string) ([]netip.Addr, error) { calls++; return addresses, nil }
	target, err := publicTarget(context.Background(), "mail.example.org", 465, resolver)
	if err != nil || target != "8.8.8.8:465" || calls != 1 {
		t.Fatal("did not pin public IP")
	}
	for _, private := range []string{"::1", "::ffff:127.0.0.1", "10.0.0.2", "169.254.169.254", "100.100.100.200"} {
		addresses = []netip.Addr{public, netip.MustParseAddr(private)}
		if _, err := publicTarget(context.Background(), "example.org", 443, resolver); err == nil {
			t.Fatal("accepted mixed DNS")
		}
	}
}

func TestSettingsQueue(t *testing.T) {
	if !queueReady(context.Background(), func() error { return nil }) || queueReady(context.Background(), func() error { return errors.New("closed") }) {
		t.Fatal("queue handshake")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	release := make(chan struct{})
	defer close(release)
	if queueReady(ctx, func() error { <-release; return nil }) {
		t.Fatal("queue timeout")
	}
}
