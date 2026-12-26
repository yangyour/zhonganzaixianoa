package org

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func TestExternalDestinations(t *testing.T) {
	for _, target := range []string{"http://api.example.org", "https://localhost", "https://a.internal", "https://api.example.org:80", "https://api.example.org:", "https://user@api.example.org", "https://api.example.org/?key=test", "https://api.example.org/#fragment", "https://127.0.0.1", "https://[::ffff:127.0.0.1]", "https://[::1]", "https://[fe80::1%25eth0]"} {
		if _, err := externalURL(target); err == nil {
			t.Errorf("accepted %s", target)
		}
	}
	for _, address := range []string{"0.1.2.3", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "192.0.0.1", "192.0.2.1", "198.18.0.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "240.0.0.1", "::", "::ffff:192.168.1.1", "64:ff9b::a00:1", "fc00::1", "ff00::1", "2001:db8::1", "2002:7f00:1::1", "3fff::1"} {
		if publicExternalIP(netip.MustParseAddr(address)) {
			t.Errorf("accepted %s", address)
		}
	}
	for _, address := range []string{"8.8.8.8", "2606:4700:4700::1111"} {
		if !publicExternalIP(netip.MustParseAddr(address)) {
			t.Errorf("rejected %s", address)
		}
	}
}

type externalTransport func(*http.Request) (*http.Response, error)

func (f externalTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestExternalHead(t *testing.T) {
	u, err := externalURL("https://api.example.org:443/status")
	if err != nil {
		t.Fatal(err)
	}
	for _, status := range []int{200, 401, 403, 405, 302, 500} {
		calls := 0
		err = externalHead(context.Background(), u, externalTransport(func(req *http.Request) (*http.Response, error) {
			calls++
			if req.Method != "HEAD" || len(req.Header) != 0 || req.URL.User != nil || req.Body != nil {
				t.Fatal("unexpected probe data")
			}
			return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader("")), Header: http.Header{"Location": []string{"https://127.0.0.1/"}}}, nil
		}))
		if calls != 1 || (err != nil) != (status == 302 || status == 500) {
			t.Fatal(status, calls, err)
		}
	}
}

// The entire schema, including audit entries, is rolled back. No network probes.
func TestExternalPostgres(t *testing.T) {
	if os.Getenv("EXTERNAL_TEST_POSTGRES") != "1" {
		t.Skip("set EXTERNAL_TEST_POSTGRES=1 on the OA development host")
	}
	cfg := config.Load()
	if cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" || cfg.PGUser != "zhonganoa_app" || cfg.PGDatabase != "zhonganoa" {
		t.Fatal("unexpected PostgreSQL configuration")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("PostgreSQL unavailable")
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	defer tx.Rollback()
	exec := func(sql string, args ...any) {
		t.Helper()
		if err := tx.Exec(sql, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := "ext_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	exec("CREATE SCHEMA " + schema)
	exec("SET LOCAL search_path TO " + schema)
	for _, file := range []string{"003_org_dict_audit.sql", "026_external_configs.sql", "026_external_configs.sql", "040_external_service_types.sql", "040_external_service_types.sql"} {
		sql, err := os.ReadFile("../../../migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		exec(string(sql))
	}
	t.Setenv("OA_OAUTH_KEY", uuid.NewString())
	router := gin.New()
	sys := router.Group("/admin/system", func(c *gin.Context) { c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "test-admin", IsAdmin: true}) })
	NewModule(&shared.Deps{DB: tx}).registerExternal(sys)
	apiKey, apiSecret := uuid.NewString(), uuid.NewString()
	secret := ""
	call := func(method, path, body string, want int) string {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/admin/system/external-configs"+path, strings.NewReader(body)))
		raw := w.Body.String()
		if w.Code != want || strings.Contains(raw, apiKey) || strings.Contains(raw, apiSecret) || secret != "" && strings.Contains(raw, secret) || strings.Contains(raw, "Enc") {
			t.Fatalf("%s %s: status %d or unsafe response", method, path, w.Code)
		}
		if strings.HasSuffix(path, "/reset-secret") && w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("cacheable secret")
		}
		return raw
	}
	raw := call("POST", "", `{"code":"geo","name":"地图","serviceType":"地图定位","authType":"API Key","provider":"服务商","enabled":true,"endpoint":"https://api.example.org/status","apiKeyPlain":"`+apiKey+`","apiSecretPlain":"`+apiSecret+`"}`, 200)
	var response struct {
		Data struct{ ID, APIKeyMasked, APISecretMasked, OneTimeSecret string }
	}
	if json.Unmarshal([]byte(raw), &response) != nil || response.Data.ID == "" || response.Data.APIKeyMasked == "" || response.Data.APISecretMasked == "" {
		t.Fatal("missing ID or masks")
	}
	id := response.Data.ID
	path := "/" + id
	load := func() externalConfig {
		t.Helper()
		var v externalConfig
		if err := tx.First(&v, "id=?", id).Error; err != nil {
			t.Fatal(err)
		}
		return v
	}
	old := load()
	if old.APIKeyEnc == apiKey || old.APISecretEnc == apiSecret || old.APIKeyEnc == "" || old.APISecretEnc == "" {
		t.Fatal("encryption missing")
	}
	call("PUT", path, `{"endpoint":"https://127.0.0.1/"}`, 400)
	call("PUT", path, `{"enabled":false,"apiSecretPlain":"","id":"other"}`, 200)
	cur := load()
	if cur.Enabled || cur.APIKeyEnc != old.APIKeyEnc || cur.APISecretEnc != old.APISecretEnc {
		t.Fatal("partial update failed")
	}
	_, err = checkExternal(tx, &mutation{id: id}, func(_ context.Context, endpoint string) error {
		if endpoint != "https://api.example.org/status" {
			t.Fatal("unexpected endpoint")
		}
		return nil
	})
	if err != nil || load().LastTestedAt == nil {
		t.Fatal("missing test result", err)
	}
	raw = call("POST", path+"/reset-secret", "", 200)
	if json.Unmarshal([]byte(raw), &response) != nil {
		t.Fatal("invalid reset response")
	}
	secret = response.Data.OneTimeSecret
	cur = load()
	if secret == "" || cur.APISecretEnc == old.APISecretEnc || cur.APISecretEnc == secret || cur.APIKeyEnc != old.APIKeyEnc {
		t.Fatal("rotation failed")
	}
	call("GET", "", "", 200)
	// A legacy local address must also be rejected when testing existing records.
	exec("UPDATE sys_external_configs SET endpoint='https://127.0.0.1' WHERE id=?", id)
	call("POST", path+"/test", "", 400)
	call("DELETE", path, "", 200)
	call("DELETE", path, "", 404)
	var logs []AuditLog
	if err := tx.Where("module='external-configs'").Order("seq_no").Find(&logs).Error; err != nil || len(logs) != 4 {
		t.Fatal(len(logs), err)
	}
	for i, l := range logs {
		if !l.validHash() || i > 0 && l.PrevHash != logs[i-1].CurrHash {
			t.Fatal("invalid audit chain")
		}
		for _, value := range []string{apiKey, apiSecret, secret, old.APIKeyEnc, old.APISecretEnc, cur.APISecretEnc} {
			if strings.Contains(string(l.Detail), value) {
				t.Fatal("credential leaked into audit")
			}
		}
	}

	for _, kind := range []string{"ERP 订单", "企业微信", "截图识别", "MSP 派单"} {
		raw = call("POST", "", `{"code":"service","name":"服务","provider":"集成测试","serviceType":"`+kind+`","authType":"API Key","endpoint":"https://example.invalid/service","apiKeyPlain":"`+apiKey+`","apiSecretPlain":"`+secret+`"}`, 200)
		var env struct{ Data externalConfig }
		if err := json.Unmarshal([]byte(raw), &env); err != nil || env.Data.Enabled || env.Data.ServiceType != kind {
			t.Fatal("wrong service or default enabled")
		}
		path = "/" + env.Data.ID
		call("PUT", path, `{"endpoint":"https://second.invalid/service"}`, 200)
		var changed externalConfig
		if err := tx.First(&changed, "id=?", env.Data.ID).Error; err != nil || changed.APIKeyEnc != "" || changed.APISecretEnc != "" {
			t.Fatal("credential reused after endpoint change")
		}
		call("DELETE", path, "", 200)
	}
}
