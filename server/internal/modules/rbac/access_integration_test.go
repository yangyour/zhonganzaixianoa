//go:build integration

package rbac

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/shared"
)

func TestAccessPostgres(t *testing.T) {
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
	schema := fmt.Sprintf("access_test_%d", time.Now().UnixNano())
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
	actor := &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	group := router.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	check(org.NewModule(deps).RegisterRoutes(group))
	m, err := NewModule(deps)
	check(err)
	m.RegisterRoutes(group)
	call := func(method, path, body string, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/admin/"+path, strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s got %d want %d", path, w.Code, want)
		}
	}
	check(tx.Exec(`CREATE TABLE cases(id int,owner_id text,sales_owner text,pre_sales_owner text,after_sales_owner text,collaborators jsonb);
    INSERT INTO cases VALUES
        (1,'user:wanghy','user:wanghy','user:lijh','','[]'),
        (2,'user:fangm','user:fangm','','','[]'),
        (3,'user:chenzy','user:chenzy','','','["user:lijh"]'),
        (4,'user:admin','user:admin','','','[]')`).Error)
	visible := func(name string, ids ...int) {
		t.Helper()
		var u org.User
		check(tx.Where("username=?", name).First(&u).Error)
		user := &shared.AuthUser{ID: u.ID, RoleIDs: u.RoleIDs, DataScope: u.DataScope, IsDeptLead: u.IsDeptLeader, DeptID: u.DeptID, ManagerID: u.ManagerID}
		var got []int
		check(m.ApplyDataScope(tx.Table("cases"), user, shared.ScopeColumns{}).Order("id").Pluck("id", &got).Error)
		if !slices.Equal(got, ids) {
			t.Fatalf("%s visible %v want %v", name, got, ids)
		}
	}
	ctx := context.Background()
	peer := &shared.AuthUser{ID: "user:fangm", RoleIDs: []string{"role:sales"}}
	for _, id := range []string{"basic", "elite", "pro", "enterprise"} {
		call("PUT", "rbac/edition", fmt.Sprintf(`{"editionId":%q}`, id), 200)
		if m.IsEnabled(ctx, "commerce.loan") || m.IsEnabled(ctx, "basics.channel") || m.HasAction(ctx, peer, "data", "download") {
			t.Fatal("preset bypass", id)
		}
		visible("wanghy", 1)
		visible("fangm", 2)
		visible("chenzy", 1, 2, 3)
		visible("lijh", 1, 3)
		visible("sunxm", 1, 2, 3, 4)
	}
	call("PUT", "rbac/features", `{"key":"analysis.bi","enabled":false}`, 200)
	call("PUT", "rbac/roles/sales/menus", `{"deniedMenus":["sales"]}`, 200)
	admin := actor
	actor = peer
	editionResponse := func() string {
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("GET", "/admin/rbac/edition", nil))
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("套餐与菜单读取失败", w.Code)
		}
		return w.Body.String()
	}
	if !strings.Contains(editionResponse(), `"deniedMenuKeys":["sales"]`) {
		t.Fatal("销售账号未读到角色禁用菜单")
	}
	actor = admin
	if !strings.Contains(editionResponse(), `"deniedMenuKeys":[]`) {
		t.Fatal("不同账号不能共用菜单限制")
	}
	if !MenuDenied(m, peer, "sales", "projectManage") || MenuDenied(m, peer, "synergy", "workReportDashboard") {
		t.Fatal("role menu snapshot")
	}
	call("PUT", "rbac/roles/director/scope", `{"scope":"SELF_ONLY"}`, 200)
	visible("chenzy", 3)
	call("PUT", "rbac/user-overrides", `{"userId":"fangm","userName":"方明","permission":"data:download","effect":"ALLOW"}`, 200)
	if !m.HasAction(ctx, peer, "data", "download") {
		t.Fatal("override not applied")
	}
	var id int64
	check(tx.Model(&UserActionOverride{}).Where("user_id=? AND action_code=?", "user:fangm", "download").Pluck("id", &id).Error)
	call("DELETE", fmt.Sprintf("rbac/user-overrides/%d", id), "", 200)
	var n int64
	check(tx.Model(&org.AuditLog{}).Where("module IN ('roles','rbac') AND user_id=?", actor.ID).Count(&n).Error)
	if n != 9 {
		t.Fatal("unexpected audit count", n)
	}
	call("PUT", "org/roles/role:finance", `{"dataScope":"SELF_ONLY"}`, 200)
	visible("sunxm")
	if m.ScopeSnapshot(&shared.AuthUser{RoleIDs: []string{"role:finance"}, DataScope: shared.ScopeAll}) != shared.ScopeSelfOnly {
		t.Fatal("stale login scope")
	}
	call("PUT", "rbac/user-overrides", `{"userId":"admin","userName":"管理员","permission":"edition:manage","effect":"DENY"}`, 200)
	call("PUT", "rbac/edition", `{"editionId":"basic"}`, 403)
	call("PUT", "rbac/features", `{"key":"analysis.bi","enabled":true}`, 403)
	check(tx.Exec(`CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$;
    CREATE TRIGGER reject_audit BEFORE INSERT ON sys_audit_logs FOR EACH ROW EXECUTE FUNCTION reject_audit()`).Error)
	call("PUT", "org/roles/role:finance", `{"dataScope":"ALL"}`, 500)
	visible("sunxm")
	call("PUT", "rbac/roles/director/scope", `{"scope":"ALL"}`, 500)
	visible("chenzy", 3)
}
