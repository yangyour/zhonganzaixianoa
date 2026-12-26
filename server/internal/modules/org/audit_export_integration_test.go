//go:build integration

package org_test

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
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

func TestAuditExportPostgres(t *testing.T) {
	if os.Getenv("ORG_TEST_POSTGRES") != "1" {
		t.Skip("requires isolated OA PostgreSQL")
	}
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
		t.Fatal("database unavailable")
	}
	pool, err := db.DB()
	check(err)
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	check(tx.Error)
	defer tx.Rollback()
	schema := fmt.Sprintf("audit_csv_%d", time.Now().UnixNano())
	check(tx.Exec("CREATE SCHEMA " + schema).Error)
	check(tx.Exec("SET LOCAL search_path TO " + schema).Error)
	for _, file := range []string{"001_auth_sessions.sql", "002_edition_rbac.sql", "003_org_dict_audit.sql"} {
		raw, err := os.ReadFile("../../../migrations/" + file)
		check(err)
		check(tx.Exec(string(raw)).Error)
	}
	t.Setenv("OA_LEGACY_DIR", "../../../../docs/legacy-raw-data")
	deps := &shared.Deps{DB: tx, Cfg: cfg}
	router := gin.New()
	var actor *shared.AuthUser
	group := router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	check(org.NewModule(deps).RegisterRoutes(group))
	const path = "/system/audit-logs"
	const export = path + "/export"
	call := func(method, route, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/api/v1/admin"+route, strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s got %d want %d", method, w.Code, want)
		}
		if want != 200 && w.Header().Get("Content-Disposition") != "" {
			t.Fatal("file on failure")
		}
		return w
	}
	call("GET", export, "", 401)
	admin := &shared.AuthUser{ID: "user:admin", Name: "系统管理员", IsAdmin: true}
	actor = admin
	call("GET", export, "", 403)
	policies, err := rbac.NewModule(deps)
	check(err)
	policies.RegisterRoutes(group)
	actor = &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	call("GET", export, "", 403)
	actor = admin
	override := func(effect string) {
		t.Helper()
		call("PUT", "/rbac/user-overrides", fmt.Sprintf(`{"userId":"admin","userName":"管理员","permission":"data:export","effect":%q}`, effect), 200)
	}
	override("DENY")
	call("GET", path, "", 200)
	call("GET", export, "", 403)
	override("CLEAR")
	subject := &shared.AuthUser{ID: "user:wanghy", Name: "王海洋"}
	for _, action := range []string{"=1+1", "普通,动作"} {
		check(org.AppendAudit(tx, subject, "csv", action, "13800009999", map[string]any{"summary": "find-this", "afterData": map[string]any{"private": "never-in-csv"}}, "192.0.2.10"))
	}
	check(org.AppendAudit(tx, admin, "csv", "excluded", "other", map[string]any{"summary": "find-this"}, ""))
	check(org.AppendAudit(tx, subject, "csv", "excluded", "other", nil, ""))
	check(org.AppendAudit(tx, subject, "other", "excluded", "other", map[string]any{"summary": "find-this"}, ""))
	query := "?" + url.Values{"module": {"CSV"}, "keyword": {"Find-This"}, "operator": {"WANGHY"}, "startDate": {"2000-01-01"}, "endDate": {"2099-12-31"}, "pageSize": {"1"}}.Encode()
	var page struct {
		Data struct {
			Total       int
			VerifyChain bool
			Items       []struct{ SeqNo int64 }
		}
	}
	check(json.Unmarshal(call("GET", path+query, "", 200).Body.Bytes(), &page))
	if page.Data.Total != 2 || len(page.Data.Items) != 1 || !page.Data.VerifyChain {
		t.Fatal("query mismatch")
	}
	w := call("GET", export+query, "", 200)
	if w.Header().Get("Cache-Control") != "no-store" || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/csv") || !strings.Contains(w.Header().Get("Content-Disposition"), "audit-logs.csv") {
		t.Fatal("unsafe headers")
	}
	raw := w.Body.String()
	for _, hidden := range []string{"excluded", "find-this", "never-in-csv", "13800009999", "王海洋", "wanghy", "192.0.2.10"} {
		if strings.Contains(raw, hidden) {
			t.Fatal("unfiltered or sensitive field")
		}
	}
	read := func(s string) [][]string {
		rows, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(s, "\ufeff"))).ReadAll()
		check(err)
		return rows
	}
	rows := read(raw)
	if len(rows) != 3 || rows[1][0] != fmt.Sprint(page.Data.Items[0].SeqNo) || rows[1][5] != "普通,动作" || rows[2][5] != "'=1+1" {
		t.Fatal("order, escaping or pagination mismatch")
	}
	if len(read(call("GET", export+"?endDate=2000-01-01", "", 200).Body.String())) != 1 {
		t.Fatal("end date ignored")
	}
	if len(read(call("GET", export+"?startDate=2099-12-31", "", 200).Body.String())) != 1 {
		t.Fatal("start date ignored")
	}
	var logs []org.AuditLog
	check(tx.Where("module='audit-logs' AND action='export'").Order("seq_no").Find(&logs).Error)
	if len(logs) != 3 || logs[0].UserID != actor.ID || strings.Contains(string(logs[0].Detail), "Find-This") {
		t.Fatal("export audit mismatch")
	}
	check(json.Unmarshal(call("GET", path, "", 200).Body.Bytes(), &page))
	if !page.Data.VerifyChain {
		t.Fatal("broken chain")
	}
	check(tx.Exec(`CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$;
    CREATE TRIGGER reject_audit BEFORE INSERT ON sys_audit_logs FOR EACH ROW EXECUTE FUNCTION reject_audit()`).Error)
	call("GET", export, "", 500)
}
