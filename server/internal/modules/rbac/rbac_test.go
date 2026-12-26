package rbac

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"

	gormadapter "github.com/casbin/gorm-adapter/v3"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"zhonganoa-server/internal/shared"
)

// 使用适配器已有的内存 SQLite 驱动，复用实际迁移中的种子和约束。
func testModule(t *testing.T) *Module {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	pool.SetMaxOpenConns(1)
	t.Cleanup(func() { pool.Close() })
	raw, err := os.ReadFile("../../../migrations/002_edition_rbac.sql")
	if err != nil {
		t.Fatal(err)
	}
	schema := strings.NewReplacer("bigserial", "integer", "timestamptz", "datetime", "now()", "CURRENT_TIMESTAMP", "jsonb_typeof", "json_type").Replace(string(raw))
	if err = db.Exec(schema).Error; err != nil {
		t.Fatal(err)
	}
	m, err := NewModule(&shared.Deps{DB: db})
	if err != nil {
		t.Fatal(err)
	}
	// SQLite 不提供 PostgreSQL 审计链，事务与链的实测在集成测试中进行。
	m.appendAudit = func(*gorm.DB, *shared.AuthUser, string, string, string, map[string]any, string) error { return nil }
	return m
}

func TestEditions(t *testing.T) {
	m := testModule(t)
	ctx := context.Background()
	seed, err := m.activeEdition(ctx)
	if err != nil || seed.EditionID != "enterprise" || !maps.Equal(seed.EnabledFeatures, presets["enterprise"]) {
		t.Fatalf("种子与旗舰版不一致 %v %v", seed, err)
	}
	for _, tc := range []struct {
		id      string
		count   int
		on, off string
	}{
		{"basic", 5, "sales.projects", "sales.priceApproval"},
		{"elite", 10, "sales.priceApproval", "commerce.purchase"},
		{"pro", 21, "consign.pmpDelivery", "hr.talent"},
		{"enterprise", 26, "integration.wecomTicket", "commerce.loan"},
	} {
		t.Run(tc.id, func(t *testing.T) {
			flags := presets[tc.id]
			_, err := m.changeEdition(ctx, &shared.AuthUser{ID: "admin"}, "", "edition", func(e *EditionConfig) { e.EditionID = tc.id; e.EnabledFeatures = maps.Clone(flags) })
			if err != nil {
				t.Fatal(err)
			}
			n := 0
			for key := range flags {
				if m.IsEnabled(ctx, key) {
					n++
				}
			}
			if len(flags) != 28 || n != tc.count || !m.IsEnabled(ctx, tc.on) || m.IsEnabled(ctx, tc.off) || m.IsEnabled(ctx, "commerce.loan") || m.IsEnabled(ctx, "invalid") {
				t.Fatalf("开关结果有误 %d/%d", n, len(flags))
			}
		})
	}
}

func TestActions(t *testing.T) {
	m := testModule(t)
	db := m.deps.DB
	// 成熟引擎的 g 继承，以及角色显式拒绝被个人允许覆盖。
	rules := []gormadapter.CasbinRule{
		{Ptype: "g", V0: "role:junior", V1: "role:sales"},
		{Ptype: "g", V0: "user:special", V1: "role:restricted"},
		{Ptype: "p", V0: "role:restricted", V1: "data", V2: "download", V3: "deny"},
	}
	if err := db.Create(&rules).Error; err != nil {
		t.Fatal(err)
	}
	if err := m.refresh(context.Background(), func(tx *gorm.DB) error {
		return tx.Create(&UserActionOverride{UserID: "user:special", UserName: "特许", ResourceCode: "data", ActionCode: "download", Effect: "ALLOW"}).Error
	}); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, id string
		roles    []string
		action   string
		want     bool
	}{
		{"商务财务无主管导出权限", "user:wusq", []string{"role:business-finance"}, "export", false},
		{"个人允许只覆盖指定动作", "user:special", []string{"role:restricted"}, "export", false},
		{"王海洋下载", "user:wanghy", []string{"role:sales"}, "download", true},
		{"王海洋导出", "user:wanghy", []string{"role:sales"}, "export", true},
		{"管理员个人禁下载", "user:fangm", []string{"role:admin"}, "download", false},
		{"方明禁下载", "user:fangm", []string{"role:sales"}, "download", false},
		{"裸账号方明", "fangm", []string{"sales"}, "download", false},
		{"裸账号王海洋", "wanghy", []string{"sales"}, "download", true},
		{"方明禁导出", "user:fangm", []string{"role:sales"}, "export", false},
		{"个人允许覆盖角色拒绝", "user:special", []string{"role:restricted"}, "download", true},
		{"继承", "user:junior", []string{"role:junior"}, "download", true},
		{"多角色拒绝优先", "user:other", []string{"role:sales", "role:restricted"}, "download", false},
		{"未授权", "user:other", nil, "download", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			u := &shared.AuthUser{ID: tc.id, RoleIDs: tc.roles, IsAdmin: tc.name == "管理员个人禁下载"}
			if got := m.HasAction(context.Background(), u, "data", tc.action); got != tc.want {
				t.Fatalf("got %v", got)
			}
		})
	}
}

func TestMasks(t *testing.T) {
	m := testModule(t)
	for _, tc := range []struct {
		name   string
		user   *shared.AuthUser
		phone  string
		amount any
	}{
		{"王海洋", &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}, "137****9908", "***"},
		{"陈志远", &shared.AuthUser{ID: "user:chenzy", RoleIDs: []string{"role:director"}}, "13711229908", 123.45},
		{"财务", &shared.AuthUser{ID: "user:sunxm", RoleIDs: []string{"role:finance"}}, "137****9908", 123.45},
		{"管理员", &shared.AuthUser{ID: "admin", IsAdmin: true}, "13711229908", 123.45},
		{"未登录", nil, "137****9908", "***"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := m.MaskPhone(tc.user, "13711229908"); got != tc.phone {
				t.Error(got)
			}
			if got := m.MaskAmount(tc.user, 123.45); got != tc.amount {
				t.Error(got)
			}
		})
	}
	if m.MaskPhone(nil, "") != "" || m.MaskPhone(nil, "1234") != "****" {
		t.Error("短号码处理错误")
	}
}

func TestDataScope(t *testing.T) {
	db, err := gorm.Open(postgres.Open("host=localhost dbname=dryrun"), &gorm.Config{DryRun: true, DisableAutomaticPing: true})
	if err != nil {
		t.Fatal(err)
	}
	m := &Module{}
	for _, tc := range []struct {
		name  string
		user  *shared.AuthUser
		cols  shared.ScopeColumns
		parts []string
		args  []any
	}{
		{"王海洋", &shared.AuthUser{ID: "user:wanghy", DataScope: shared.ScopeSelfOnly}, shared.ScopeColumns{}, []string{`"owner_id" = $1`}, []any{"user:wanghy"}},
		{"方明", &shared.AuthUser{ID: "user:fangm", DataScope: shared.ScopeSelfOnly}, shared.ScopeColumns{OwnerCol: "p.owner_id"}, []string{`"p"."owner_id" = $1`}, []any{"user:fangm"}},
		{"陈志远", &shared.AuthUser{ID: "user:chenzy", IsDeptLead: true, DeptID: "dept:1", ManagerID: "boss", DataScope: shared.ScopeDeptAndSub}, shared.ScopeColumns{},
			[]string{`"owner_id" = $1 OR "owner_id" IN`, "member.manager_id = $2", "member.id <> $3", "d.id <> $4", "$5 = ANY(string_to_array(d.ancestors_path, '/'))"}, []any{"user:chenzy", "user:chenzy", "boss", "dept:1", "dept:1"}},
		{"非主管无部门穿透", &shared.AuthUser{ID: "u", DeptID: "dept:1", DataScope: shared.ScopeDeptAndSub}, shared.ScopeColumns{}, []string{"manager_id = $2"}, []any{"u", "u"}},
		{"李嘉豪", &shared.AuthUser{ID: "user:lijh", DataScope: shared.ScopeBusinessRelated}, shared.ScopeColumns{},
			[]string{`"sales_owner" = $1 OR "pre_sales_owner" = $2 OR "after_sales_owner" = $3 OR to_jsonb("collaborators") @> jsonb_build_array($4::text)`}, []any{"user:lijh", "user:lijh", "user:lijh", "user:lijh"}},
		{"全公司", &shared.AuthUser{ID: "u", DataScope: shared.ScopeAll}, shared.ScopeColumns{}, nil, nil},
		{"管理员", &shared.AuthUser{ID: "u", IsAdmin: true}, shared.ScopeColumns{}, nil, nil},
		{"无用户", nil, shared.ScopeColumns{}, []string{"1 = 0"}, nil},
		{"未知范围", &shared.AuthUser{ID: "u"}, shared.ScopeColumns{}, []string{"1 = 0"}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			stmt := m.ApplyDataScope(db.Table("projects AS p"), tc.user, tc.cols).Find(&[]map[string]any{}).Statement
			sql := stmt.SQL.String()
			if len(tc.parts) == 0 && strings.Contains(sql, "WHERE") {
				t.Error(sql)
			}
			for _, part := range tc.parts {
				if !strings.Contains(sql, part) {
					t.Errorf("缺少 %s: %s", part, sql)
				}
			}
			if len(stmt.Vars) != len(tc.args) || len(tc.args) > 0 && !reflect.DeepEqual(stmt.Vars, tc.args) {
				t.Errorf("绑定参数 %v", stmt.Vars)
			}
			if tc.user != nil && tc.user.DataScope == shared.ScopeSelfOnly && !strings.HasSuffix(sql, "WHERE "+tc.parts[0]) {
				t.Errorf("同级越权 %s", sql)
			}
		})
	}
}

func TestRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	m := testModule(t)
	r := gin.New()
	admin := &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	sales := &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	var user *shared.AuthUser
	v1 := r.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, user) })
	m.RegisterRoutes(v1)
	ok := func(c *gin.Context) { c.Status(204) }
	v1.GET("/admin/rbac/check", m.RequireAction("data", "download"), ok)
	v1.GET("/admin/rbac/loan", m.RequireFeature("commerce.loan"), ok)
	call := func(who *shared.AuthUser, method, path, body string, want int) string {
		t.Helper()
		user = who
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(method, "/api/v1/admin/rbac/"+path, strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	call(nil, "GET", "edition", "", 401)
	call(sales, "GET", "edition", "", 200)
	call(sales, "GET", "matrix", "", 403)
	call(sales, "PUT", "edition", `{"editionId":"basic"}`, 403)
	call(admin, "PUT", "edition", `{"editionId":"unknown"}`, 400)
	call(admin, "PUT", "features", `{"key":"fake","enabled":false}`, 400)
	call(admin, "PUT", "features", `{"key":"commerce.loan"}`, 400)
	call(sales, "GET", "loan", "", 403)
	call(admin, "PUT", "features", `{"key":"commerce.loan","enabled":true}`, 400)
	call(admin, "PUT", "features", `{"key":"basics.channel","enabled":true}`, 400)
	call(sales, "GET", "loan", "", 403)
	call(admin, "PUT", "features", `{"key":"commerce.loan","enabled":false}`, 200)
	call(sales, "GET", "loan", "", 403)
	audit := m.appendAudit
	m.appendAudit = func(*gorm.DB, *shared.AuthUser, string, string, string, map[string]any, string) error {
		return fmt.Errorf("audit unavailable")
	}
	call(admin, "PUT", "edition", `{"editionId":"basic"}`, 500)
	call(admin, "PUT", "features", `{"key":"analysis.bi","enabled":false}`, 500)
	call(admin, "PUT", "roles/sales/scope", `{"dataScope":"ALL"}`, 500)
	call(admin, "PUT", "roles/sales/menus", `{"deniedMenus":["sales"]}`, 500)
	call(admin, "PUT", "user-overrides", `{"userId":"wanghy","userName":"王海洋","permission":"data:download","effect":"DENY"}`, 500)
	if !m.IsEnabled(context.Background(), "analysis.bi") || !m.HasAction(context.Background(), sales, "data", "download") || m.scopes["role:sales"] != shared.ScopeSelfOnly {
		t.Fatal("审计失败后权限变化")
	}
	m.appendAudit = audit
	call(admin, "PUT", "edition", `{"editionId":"basic"}`, 200)
	if m.IsEnabled(context.Background(), "analysis.bi") {
		t.Fatal("切换套餐未重置开关")
	}
	call(admin, "PUT", "roles/sales/menus", `{"deniedMenus":["sales","sales-core","projectManage"]}`, 200)
	call(admin, "PUT", "roles/sales/data-scope", `{"scope":"SELF_ONLY"}`, 200)
	call(admin, "PUT", "roles/role:sales/scope", `{"dataScope":"unknown"}`, 400)
	call(admin, "PUT", "roles/role:sales/scope", `{"dataScope":"BUSINESS_RELATED"}`, 200)
	if err := m.deps.DB.Exec("CREATE TABLE sys_roles(id text PRIMARY KEY, name text, data_scope text); INSERT INTO sys_roles VALUES ('SYS20','新角色','SELF_ONLY')").Error; err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(call(admin, "GET", "matrix", "", 200), `"SYS20":"SELF_ONLY"`) {
		t.Fatal("未返回组织新增角色")
	}
	call(admin, "PUT", "roles/SYS20/menus", `{"deniedMenuKeys":["sales"]}`, 200)
	call(admin, "PUT", "roles/SYS20/scope", `{"dataScope":"BUSINESS_RELATED"}`, 200)
	call(admin, "PUT", "roles/missing/scope", `{"dataScope":"ALL"}`, 404)
	matrix := call(admin, "GET", "matrix", "", 200)
	if !strings.Contains(matrix, `"sales":"BUSINESS_RELATED"`) || !strings.Contains(matrix, `"deniedMenuKeys":["sales","sales-core","projectManage"]`) || !strings.Contains(matrix, "user:fangm") || m.scopes["role:sales"] != shared.ScopeBusinessRelated {
		t.Fatal(matrix)
	}
	call(nil, "GET", "check", "", 401)
	call(sales, "GET", "check", "", 204)
	body := `{"userId":"user:wanghy","userName":"王海洋","resourceCode":"data","actionCode":"download","effect":"DENY"}`
	call(sales, "POST", "user-overrides", body, 403)
	raw := call(admin, "POST", "user-overrides", body, 200)
	var result struct {
		Data UserActionOverride `json:"data"`
	}
	if err := json.Unmarshal([]byte(raw), &result); err != nil || result.Data.ID == 0 || result.Data.UpdatedBy != admin.ID {
		t.Fatal(raw)
	}
	call(sales, "GET", "check", "", 403)
	call(admin, "POST", "user-overrides", strings.Replace(body, "DENY", "ALLOW", 1), 200)
	call(sales, "GET", "check", "", 204)
	call(admin, "POST", "user-overrides", body, 200)
	call(sales, "GET", "check", "", 403)
	path := fmt.Sprintf("user-overrides/%d", result.Data.ID)
	call(admin, "DELETE", path, "", 200)
	call(sales, "GET", "check", "", 204)
	call(admin, "DELETE", path, "", 404)

	legacy := `{"userId":"wanghy","userName":"王海洋","permission":"data:download","effect":"DENY"}`
	call(admin, "PUT", "user-overrides", legacy, 200)
	call(sales, "GET", "check", "", 403)
	call(admin, "PUT", "user-overrides", strings.Replace(legacy, "DENY", "CLEAR", 1), 200)
	call(sales, "GET", "check", "", 204)
	// 强制策略刷新失败，校验业务记录回滚，已发布的引擎仍可用。
	if err := m.deps.DB.Exec("CREATE TRIGGER fail_policy BEFORE INSERT ON casbin_rule BEGIN SELECT RAISE(ABORT,'test'); END").Error; err != nil {
		t.Fatal(err)
	}
	call(admin, "POST", "user-overrides", body, 500)
	call(sales, "GET", "check", "", 204)
	if strings.Contains(call(admin, "GET", "matrix", "", 200), "user:wanghy") {
		t.Fatal("覆盖未回滚")
	}
}

func TestConcurrentRefresh(t *testing.T) {
	m := testModule(t)
	ctx := context.Background()
	sales := &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	peer := &shared.AuthUser{ID: "user:fangm", RoleIDs: []string{"role:sales"}}
	var readers sync.WaitGroup
	for i := 0; i < 4; i++ {
		readers.Add(1)
		go func() {
			defer readers.Done()
			for i := 0; i < 20; i++ {
				if !m.HasAction(ctx, sales, "data", "download") || m.HasAction(ctx, peer, "data", "download") {
					t.Error("刷新期间读取到不完整的策略")
					return
				}
			}
		}()
	}
	for i := 0; i < 3; i++ {
		if err := m.refresh(ctx, nil); err != nil {
			t.Error(err)
		}
	}
	readers.Wait()
}
