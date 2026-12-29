//go:build integration

package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/shared"
)

type testPermissions struct {
	shared.PermissionEnforcer
	download   bool
	blockAdmin bool
}

func (p *testPermissions) HasAction(_ context.Context, u *shared.AuthUser, resource, action string) bool {
	if p.blockAdmin && resource == "admin" && action == "access" {
		return false
	}
	return u.IsAdmin || (p.download && u.ID == "user:wanghy" && resource == "data" && action == "download")
}

// Exercise the actual PostgreSQL and Redis adapters without changing public tables.
func TestAuthIntegration(t *testing.T) {
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.RedisKeyPrefix != "zhonganoa:" || cfg.RedisDB != 6 || cfg.RedisAddr != "127.0.0.1:12070" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" {
		t.Fatal("expected dedicated OA database and Redis prefix")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	if tx.Error != nil {
		t.Fatal(tx.Error)
	}
	defer tx.Rollback()
	schema := fmt.Sprintf("auth_test_%d", time.Now().UnixNano())
	cfg.RedisKeyPrefix += schema + ":"
	exec := func(q string) {
		t.Helper()
		if err := tx.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("CREATE SCHEMA " + schema)
	exec("SET LOCAL search_path TO " + schema)
	migration, err := os.ReadFile("../../../migrations/001_auth_sessions.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(migration))
	exec(string(migration))
	org, err := os.ReadFile("../../../migrations/003_org_dict_audit.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(org))
	exec("CREATE TABLE sys_configs(config_key text PRIMARY KEY,config_value text,is_builtin boolean)")
	exec("INSERT INTO sys_configs VALUES ('security.session.timeout_minutes','30',true)")
	var seeds []account
	if err := tx.Table("sys_users").Find(&seeds).Error; err != nil || len(seeds) != 8 {
		t.Fatalf("seeds: %d, %v", len(seeds), err)
	}
	for _, a := range seeds {
		if a.ID != "user:"+a.Username || !matches(a.PasswordHash, "123") || len(a.RoleIDs) == 0 {
			t.Fatalf("bad seed %s", a.Username)
		}
	}

	rdb, err := infra.ConnectRedis(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer rdb.Close()
	permissions := &testPermissions{download: true}
	deps := &shared.Deps{Cfg: cfg, DB: tx, Redis: rdb, Perm: permissions}
	m := NewModule(deps)
	r := gin.New()
	m.RegisterRoutes(r.Group("/api/v1"), r.Group("/api/v1", m.AuthMiddleware()))
	product := ""
	request := func(method, path, token, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/auth/"+path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("User-Agent", "BE-1 integration")
		req.Header.Set("X-Product-Line", product)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s got HTTP %d, want %d", method, path, w.Code, status)
		}
		return w.Body.String()
	}
	ctx := context.Background()
	var keys []string
	defer func() {
		if len(keys) > 0 {
			if err := rdb.Del(ctx, keys...).Err(); err != nil {
				t.Error(err)
			}
			if n, err := rdb.Exists(ctx, keys...).Result(); err != nil || n != 0 {
				t.Error("test session keys not cleaned")
			}
		}
	}()
	login := func(name, password string) (string, string) {
		t.Helper()
		raw := request("POST", "login", "", fmt.Sprintf(`{"username":%q,"password":%q}`, name, password), 200)
		var out struct {
			Data struct {
				Token, SessionID string
				User             shared.AuthUser
			}
		}
		if err := json.Unmarshal([]byte(raw), &out); err != nil {
			t.Fatal(err)
		}
		if strings.Count(raw, `"watermarkEnabled":`) != 2 {
			t.Fatal("missing login watermark")
		}
		d := out.Data
		if d.SessionID == "" || d.Token == "" || d.User.SessionID != d.SessionID || d.User.Username != name || strings.Contains(raw, "$2a$") {
			t.Fatal("invalid login response")
		}
		keys = append(keys, deps.RedisKey("session:"+d.SessionID), deps.RedisKey("posting:"+d.SessionID), deps.RedisKey("blacklist:"+d.SessionID))
		return d.Token, d.SessionID
	}
	request("POST", "login", "", `{"username":"admin","password":"wrong"}`, 401)
	admin, _ := login("admin", "123")
	user, sid := login("wanghy", "123")
	if ttl, err := rdb.TTL(ctx, deps.RedisKey("session:"+sid)).Result(); err != nil || ttl > 30*time.Minute || ttl < 29*time.Minute {
		t.Fatalf("session config TTL %v, %v", ttl, err)
	}
	exec("UPDATE sys_settings SET watermark_enabled=true")
	if strings.Count(request("GET", "me", user, "", 200), `"watermarkEnabled":true`) != 2 {
		t.Fatal("stale watermark")
	}
	if !strings.Contains(request("GET", "me", user, "", 200), "data:download") {
		t.Fatal("missing role permission")
	}
	permissions.download = false
	if strings.Contains(request("GET", "me", user, "", 200), "data:download") {
		t.Fatal("stale permission")
	}
	permissions.blockAdmin = true
	request("GET", "sessions", admin, "", 403)
	request("GET", "me", admin, "", 200)
	permissions.blockAdmin = false
	request("GET", "sessions", user, "", 403)
	request("DELETE", "sessions/"+sid, user, "", 403)
	request("GET", "login-logs", user, "", 403)
	exec(`INSERT INTO sys_sub_admins(id,user_id,modules) VALUES('audit','user:wanghy','["审计"]')`)
	request("GET", "login-logs", user, "", 200)
	request("GET", "sessions", user, "", 403)
	exec("DELETE FROM sys_sub_admins WHERE id='audit'")
	list := request("GET", "sessions", admin, "", 200)
	if !strings.Contains(list, sid) || !strings.Contains(list, `"isCurrent":true`) || !strings.Contains(list, `"name":"王海洋"`) {
		t.Fatal("missing session fields")
	}
	loginLogsBody := request("GET", "login-logs", admin, "", 200)
	if !strings.Contains(loginLogsBody, `"status":"failed"`) ||
		!strings.Contains(loginLogsBody, `"name":"向望俊"`) ||
		!strings.Contains(loginLogsBody, `"userName":"王海洋"`) {
		t.Fatal("missing failed login or resolved display name")
	}
	request("PUT", "password", user, `{"oldPassword":"wrong","newPassword":"changed"}`, 400)
	oldSession, _ := login("wanghy", "123")
	var stale account
	if err := tx.Table("sys_users").Where("username = ?", "wanghy").Take(&stale).Error; err != nil {
		t.Fatal(err)
	}
	request("PUT", "password", user, `{"oldPassword":"123","newPassword":"changed"}`, 200)
	request("GET", "me", oldSession, "", 401)
	if s, _, err := m.startSession(ctx, stale, loginLog{}); err == nil {
		keys = append(keys, deps.RedisKey("session:"+s.ID))
		t.Fatal("stale password accepted")
	}
	exec(string(migration))
	request("POST", "login", "", `{"username":"wanghy","password":"123"}`, 401)
	other, _ := login("wanghy", "changed")
	request("GET", "me", user, "", 200)
	start := time.Now()
	request("DELETE", "sessions/"+sid, admin, "", 200)
	request("GET", "me", user, "", 401)
	elapsed := time.Since(start)
	t.Logf("force logout through first 401: %s", elapsed)
	if elapsed >= time.Second {
		t.Fatal("revocation too slow")
	}
	if ttl, err := rdb.TTL(ctx, deps.RedisKey("blacklist:"+sid)).Result(); err != nil || ttl <= 0 || ttl > sessionLifetime {
		t.Fatal("invalid blacklist TTL")
	}
	if strings.Contains(request("GET", "sessions", admin, "", 200), sid) {
		t.Fatal("revoked session still online")
	}
	// A stale cache entry must not undo revocation persisted in PostgreSQL.
	if err := rdb.Del(ctx, deps.RedisKey("blacklist:"+sid)).Err(); err != nil {
		t.Fatal(err)
	}
	if err := rdb.Set(ctx, deps.RedisKey("session:"+sid), "user:wanghy", time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	request("GET", "me", user, "", 401)
	request("GET", "me", other, "", 200)
	exec("UPDATE sys_users SET status='disabled' WHERE username='wanghy'")
	request("GET", "me", other, "", 401)
	failed := deps.RedisKey("auth:failures:3:user:fangm")
	adminFailures := deps.RedisKey("auth:failures:3:user:admin")
	keys = append(keys, failed, adminFailures)
	for i := 0; i < 3; i++ {
		request("POST", "login", "", `{"username":"fangm","password":"wrong"}`, 401)
	}
	if n, err := rdb.Exists(ctx, failed).Result(); err != nil || n != 0 {
		t.Fatal("unconfigured login lock")
	}
	unlocked, _ := login("fangm", "123")
	request("POST", "logout", unlocked, "", 200)
	exec(`UPDATE sys_settings SET general='{"security":{"passwordMinLength":12,"loginLockThreshold":3}}'`)
	for i := 0; i < 3; i++ {
		request("POST", "login", "", `{"username":"admin","password":"wrong"}`, 401)
	}
	if n, err := rdb.Exists(ctx, adminFailures).Result(); err != nil || n != 0 {
		t.Fatal("admin lock")
	}
	extra, _ := login("admin", "123")
	request("POST", "logout", extra, "", 200)
	request("PUT", "password", admin, `{"oldPassword":"123","newPassword":"too-short"}`, 400)
	for i := 0; i < 3; i++ {
		request("POST", "login", "", `{"username":"fangm"}`, 400)
	}
	request("POST", "login", "", `{"username":"fangm","password":"wrong"}`, 401)
	if n, err := rdb.Get(ctx, failed).Int(); err != nil || n != 1 {
		t.Fatal("invalid failure count")
	}
	good, _ := login("fangm", "123")
	if n, err := rdb.Exists(ctx, failed).Result(); err != nil || n != 0 {
		t.Fatal("successful login kept failures")
	}
	request("POST", "logout", good, "", 200)
	for i := 0; i < 3; i++ {
		request("POST", "login", "", `{"username":"fangm","password":"wrong"}`, 401)
	}
	request("POST", "login", "", `{"username":"fangm","password":"123"}`, 401)
	exec(`UPDATE sys_settings SET general='{"security":{"loginLockThreshold":""}}'`)
	unconfigured, _ := login("fangm", "123")
	request("POST", "logout", unconfigured, "", 200)
	exec(`UPDATE sys_settings SET general='{"security":{"passwordMinLength":12,"loginLockThreshold":3}}'`)
	if n, err := rdb.Get(ctx, failed).Int(); err != nil || n != 3 {
		t.Fatal("bad lock count")
	}
	if ttl, err := rdb.TTL(ctx, failed).Result(); err != nil || ttl <= 0 || ttl > 15*time.Minute {
		t.Fatal("bad lock TTL")
	}
	if err := rdb.PExpire(ctx, failed, time.Millisecond).Err(); err != nil {
		t.Fatal(err)
	}
	time.Sleep(10 * time.Millisecond)
	member, _ := login("fangm", "123")
	request("GET", "me", member, "", 200)
	request("POST", "logout", admin, "", 200)
	request("GET", "me", admin, "", 401)
	var audits int64
	if err := tx.Table("sys_audit_logs").Where("module='auth' AND action IN ('password','force-logout')").Count(&audits).Error; err != nil || audits != 2 {
		t.Fatal("missing auth audit")
	}

	foundation, e := os.ReadFile("../../../migrations/061_multi_tenant_foundation_and_quotas.sql")
	if e != nil {
		t.Fatal(e)
	}
	exec(string(foundation))
	// 存量令牌、同名账号登录和停用后立即拒绝。
	if !strings.Contains(request("GET", "me", member, "", 200), `"tenantId":"default"`) {
		t.Fatal("default tenant missing")
	}
	exec(`INSERT INTO sys_tenants(id,code,name) VALUES('second','two','乙企业')`)
	var hash string
	if e = tx.Table("sys_users").Select("password_hash").Where("id='user:fangm'").Row().Scan(&hash); e != nil {
		t.Fatal(e)
	}
	e = database.WithTenantTx(ctx, tx, "second", func(q *gorm.DB) error {
		if e := q.Exec(`INSERT INTO sys_users(id,username,password_hash,name,is_admin) VALUES ('second-admin','fangm',?,'乙管理员',true)`, hash).Error; e != nil {
			return e
		}
		raw := request("POST", "login", "", `{"tenantCode":"two","username":"fangm","password":"123"}`, 200)
		var v struct {
			Data struct {
				Token, SessionID string
				User             shared.AuthUser
			}
		}
		if e := json.Unmarshal([]byte(raw), &v); e != nil {
			return e
		}
		keys = append(keys, deps.RedisKeyForTenant("second", "session:"+v.Data.SessionID), deps.RedisKeyForTenant("second", "posting:"+v.Data.SessionID))
		if v.Data.User.ID != "second-admin" || v.Data.User.TenantID != "second" || v.Data.User.TenantName != "乙企业" {
			t.Fatal("wrong identity")
		}
		request("GET", "me", v.Data.Token, "", 200)
		exec(`UPDATE sys_tenants SET status='suspended' WHERE id='second'`)
		request("GET", "me", v.Data.Token, "", 403)
		return nil
	})
	if e != nil {
		t.Fatal(e)
	}

	cfg.ProductLine = "dmp"
	exec(`CREATE TABLE sys_business_rule_sets(rule_key text primary key,rule_name text,payload jsonb);
 CREATE TABLE wf_templates(code text primary key,name text,category text,description text,sla_hours int,nodes_json jsonb,is_hot bool,sort_order int,feature_key text);`)
	for _, file := range []string{"002_edition_rbac", "071_product_permissions", "072_org_postings_and_admin", "076_license_and_local_updates"} {
		raw, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		exec(string(raw))
		exec(string(raw))
	}
	exec(`INSERT INTO sys_depts(id,ancestors_path,name,code,org_mode) VALUES ('dist','/0/dist/','总代','dist','distributor')`)
	request("POST", "switch-org-mode", member, `{"orgMode":"distributor"}`, 403)
	exec(`INSERT INTO sys_org_secondary_postings(user_id,dept_id,role_ids,data_scope) VALUES('user:fangm','dist','["role:delivery"]','SELF_ONLY')`)
	request("POST", "switch-org-mode", member, `{"orgMode":"distributor","deptId":"other"}`, 403)
	request("POST", "switch-org-mode", member, `{"orgMode":"distributor","deptId":"dist"}`, 200)
	if !strings.Contains(request("GET", "me", member, "", 200), `"activeOrgMode":"distributor"`) {
		t.Fatal("switch lost")
	}
	exec("DELETE FROM sys_org_secondary_postings")
	if strings.Contains(request("GET", "me", member, "", 200), `"activeOrgMode":"distributor"`) {
		t.Fatal("revocation ignored")
	}
	cfg.ProductLine = "ecp"
	request("POST", "switch-org-mode", member, `{"orgMode":"distributor"}`, 403)
	cfg.ProductLine = "dmp"
	product = "ecp"
	direct, _ := login("admin", "123")
	request("POST", "switch-org-mode", direct, `{"orgMode":"distributor"}`, 403)
	product = "dmp"
	request("GET", "me", direct, "", 403)
	product = ""
	request("POST", "switch-org-mode", direct, `{"orgMode":"distributor"}`, 403)
	root, _ := login("admin", "123")
	var before struct{ Data licenseView }
	if err := json.Unmarshal([]byte(request("GET", "license/status", root, "", 200)), &before); err != nil || before.Data.InstanceFingerprint == "" {
		t.Fatal("missing fingerprint", err)
	}
	pub, token := signedTestLicense(t, before.Data.InstanceFingerprint)
	cfg.LicensePublicKey = pub
	body := fmt.Sprintf(`{"licenseToken":%q}`, token)
	request("POST", "license/activate", member, body, 403)
	request("POST", "license/activate", root, `{"licenseToken":"ZAOA-DISTRIBUTOR-2027"}`, 400)
	request("POST", "license/activate", root, body, 200)
	if !strings.Contains(request("GET", "license/status", root, "", 200), `"signatureValid":true`) {
		t.Fatal("missing activation")
	}
	request("POST", "license/activate", root, body, 400)
	cfg.AppVersion = "test-1"
	exec("INSERT INTO sys_local_releases(product_line,edition,version,size_mb) VALUES('dmp','distributor','test-2',5)")
	for _, key := range []string{"job1", "job1", "job2"} {
		req := httptest.NewRequest("POST", "/api/v1/admin/local-update/trigger", strings.NewReader("{}"))
		req.Header.Set("Authorization", "Bearer "+root)
		req.Header.Set("Idempotency-Key", key)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if key == "job1" && w.Code != 200 || key == "job2" && w.Code != 409 {
			t.Fatalf("queue %s: %d", key, w.Code)
		}
	}
}
