//go:build integration

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

// Exercise real module startup and policy refresh in a transaction-local schema.
func TestAdminFoundationPostgres(t *testing.T) {
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" {
		t.Fatal("unexpected database")
	}
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("OA database unavailable")
	}
	pool, err := db.DB()
	check(err)
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	check(tx.Error)
	defer tx.Rollback()
	schema := fmt.Sprintf("foundation_%d", time.Now().UnixNano())
	check(tx.Exec("CREATE SCHEMA " + schema).Error)
	check(tx.Exec("SET LOCAL search_path TO " + schema).Error)
	migrate := func(num string) {
		t.Helper()
		files, err := filepath.Glob("../../migrations/" + num + "_*.sql")
		check(err)
		if len(files) != 1 {
			t.Fatal(num, files)
		}
		sql, err := os.ReadFile(files[0])
		check(err)
		check(tx.Exec(string(sql)).Error)
	}
	for _, num := range []string{"001", "002", "003", "019", "019"} {
		migrate(num)
	}
	for table, want := range map[string]int64{"sys_posts": 10, "sys_configs": 10, "sys_roles": 20} {
		var n int64
		check(tx.Table(table).Count(&n).Error)
		if n != want {
			t.Fatalf("%s got %d", table, n)
		}
	}
	t.Setenv("OA_LEGACY_DIR", "../../../docs/legacy-raw-data")
	deps := &shared.Deps{DB: tx, Cfg: cfg}
	gin.SetMode(gin.TestMode)
	router := gin.New()
	actor := &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	sales := &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	group := router.Group("/admin-test", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	check(org.NewModule(deps).RegisterRoutes(group))
	check(tx.Exec(`UPDATE sys_role_permissions SET default_actions=default_actions || '["sales.projects:update"]'::jsonb WHERE role_id='role:sales';
    INSERT INTO sys_role_menus(role_id,menu_id) SELECT 'role:sales',id FROM sys_menus WHERE menu_key='priceApprovalAnalysis.submitPrice' ON CONFLICT DO NOTHING`).Error)
	migrate("031")
	migrate("031")
	policies, err := rbac.NewModule(deps)
	check(err)
	policies.RegisterRoutes(group)
	request := func(method, path, body string, status int) json.RawMessage {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/admin-test/admin"+path, strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("%s %s got %d, want %d: %.200s", method, path, w.Code, status, w.Body.String())
		}
		var resp struct{ Data json.RawMessage }
		check(json.Unmarshal(w.Body.Bytes(), &resp))
		return resp.Data
	}
	const grants = "/roles/role:sales/menu-grants"
	for _, p := range []string{"/posts", "/menus", "/configs", grants} {
		actor.IsAdmin = false
		request("GET", p, "", 403)
		actor.IsAdmin = true
		request("GET", p, "", 200)
	}
	request("PUT", "/configs/config:security.session.timeout_minutes", `{"configValue":"0"}`, 400)
	request("PUT", "/configs/config:security.session.timeout_minutes", `{"configValue":"60"}`, 200)
	var mins int
	check(tx.Raw("SELECT (general #>> '{security,sessionTimeoutMinutes}')::integer FROM sys_settings WHERE id=1").Row().Scan(&mins))
	if mins != 60 {
		t.Fatal("settings mismatch", mins)
	}
	request("PUT", "/system/settings", `{"security":{"sessionTimeoutMinutes":30,"watermarkEnabled":true}}`, 200)
	check(tx.Raw("SELECT config_value::integer FROM sys_configs WHERE config_key='security.session.timeout_minutes'").Row().Scan(&mins))
	if mins != 30 {
		t.Fatal("config mismatch", mins)
	}
	var fieldID string
	check(tx.Table("sys_menus").Select("id").Where("perms = ? AND menu_type = ? AND status = ?", "field:unmaskPhone", "F", "active").Limit(1).Row().Scan(&fieldID))
	body, err := json.Marshal(map[string]any{"menuIds": []string{fieldID}, "dataScope": "DEPT_AND_SUB"})
	check(err)
	if !policies.HasAction(context.Background(), sales, "sales.priceApproval", "submitPrice") {
		t.Fatal("existing price grant lost")
	}
	request("PUT", grants, string(body), 200)
	if !policies.HasAction(context.Background(), sales, "field", "unmaskPhone") || policies.HasAction(context.Background(), sales, "data", "export") {
		t.Fatal("Casbin change missing")
	}
	var scope string
	check(tx.Raw("SELECT data_scope FROM sys_roles WHERE id='role:sales'").Row().Scan(&scope))
	if scope != "DEPT_AND_SUB" {
		t.Fatal(scope)
	}
	request("PUT", grants, `{"menuIds":["missing"]}`, 400)
	if !policies.HasAction(context.Background(), sales, "field", "unmaskPhone") {
		t.Fatal("invalid update replaced policy")
	}
	request("PUT", grants, `{"menuIds":[]}`, 200)
	migrate("019")
	migrate("031")
	var n int64
	check(tx.Table("sys_role_menus").Where("role_id=?", "role:sales").Count(&n).Error)
	if n != 0 || policies.HasAction(context.Background(), sales, "field", "unmaskPhone") {
		t.Fatal("revoked grants restored")
	}
	var logs struct {
		VerifyChain bool
		Total       int
	}
	check(json.Unmarshal(request("GET", "/system/audit-logs?module=roles", "", 200), &logs))
	if !logs.VerifyChain || logs.Total < 2 {
		t.Fatal("audit verification failed", logs)
	}
}
