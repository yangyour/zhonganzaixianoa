package serviceticket

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

type channelOnly struct{ permissions }

func (channelOnly) HasAction(_ context.Context, _ *shared.AuthUser, r, a string) bool {
	return r == "channel" && a == "manage"
}

func TestWecomBindingPermission(t *testing.T) {
	deps := fixture(t)
	r := router(deps)
	deps.Features = features{off: "basics.channel"}
	const path = "/wecom/bindings"
	const input = `{"chatId":"isolated","groupName":"服务群","customerId":"crm:002082"}`
	deps.Perm = channelOnly{}
	if w := request(r, "POST", path, input, ""); w.Code != 403 {
		t.Fatal("channel access alone cannot bind", w.Code)
	}
	if w := request(r, "GET", path, "", ""); w.Code != 200 {
		t.Fatal("scoped read changed", w.Code)
	}
	deps.Perm = permissions{}
	if w := request(r, "POST", path, input, ""); w.Code != 200 {
		t.Fatal("independent permission rejected", w.Code)
	}
	for _, off := range []string{"consign.ticket400", "integration.wecomTicket"} {
		deps.Features = features{off: off}
		if w := request(r, "POST", path, input, ""); w.Code != 403 {
			t.Fatal(off, w.Code)
		}
	}
}

// Run against the assembled admin + ticket migrations. No shared role, cache,
// audit entry or Casbin policy survives the rollback of this test schema.
func TestBindingGrantPostgres(t *testing.T) {
	if os.Getenv("BE12_BINDING_POSTGRES") != "1" {
		t.Skip("requires the integrated 019 and 032 migrations")
	}
	cfg := config.Load()
	if cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" || cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	must(t, err)
	pool, err := db.DB()
	must(t, err)
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	must(t, tx.Error)
	defer tx.Rollback()
	exec := func(sql string) { t.Helper(); must(t, tx.Exec(sql).Error) }
	schema := "bind_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	exec("CREATE SCHEMA " + schema)
	exec("SET LOCAL search_path TO " + schema)
	var current string
	must(t, tx.Raw("SELECT current_schema()").Scan(&current).Error)
	if schema != current {
		t.Fatal("schema mismatch")
	}
	migrate := func(name string) {
		t.Helper()
		b, err := os.ReadFile("../../../migrations/" + name + ".sql")
		must(t, err)
		exec(string(b))
	}
	for _, file := range []string{"001_auth_sessions", "002_edition_rbac", "003_org_dict_audit", "019_admin_menu_post_config"} {
		migrate(file)
	}
	exec(`INSERT INTO sys_user_action_overrides(user_id,user_name,resource_code,action_code,effect)
        VALUES ('user:allow','A','channel','manage','ALLOW'),('user:deny','B','channel','manage','DENY');
        INSERT INTO sys_roles(id,code,name) VALUES ('r-test','legacy','legacy'),('r-denied','blocked','blocked');
        INSERT INTO sys_role_permissions(role_id,role_name,data_scope,default_actions)
        VALUES('role:legacy','legacy','SELF_ONLY','["channel:manage"]'),('r-denied','blocked','SELF_ONLY','["channel:manage"]');
        INSERT INTO sys_role_menus(role_id,menu_id) VALUES('r-test','menu:serviceManagementOverview')`)
	deps := &shared.Deps{DB: tx}
	_, err = rbac.NewModule(deps)
	must(t, err)
	exec(`INSERT INTO casbin_rule(ptype,v0,v1,v2,v3,v4,v5) VALUES ('p','role:r-denied','channel','manage','deny','','')`)
	const migration = "032_wecom_binding_permission"
	migrate(migration)
	migrate(migration)
	module, err := rbac.NewModule(deps)
	must(t, err)
	ctx := context.Background()
	if module.IsEnabled(ctx, "basics.channel") {
		t.Fatal("channel was enabled")
	}
	var count int64
	must(t, tx.Table("sys_role_menus").Where("menu_id='menu:serviceManagementOverview:bindWecom' AND role_id IN ('role:director','role:admin','r-test')").Count(&count).Error)
	if count != 3 {
		t.Fatalf("expected original role grants, got %d", count)
	}
	for _, tc := range []struct {
		user, role string
		allowed    bool
	}{
		{"lead", "role:director", true}, {"sales", "role:sales", false}, {"service", "role:delivery", false},
		{"deny", "role:director", false}, {"allow", "role:sales", true}, {"blocked", "r-denied", false}, {"legacy", "r-test", true},
	} {
		user := &shared.AuthUser{ID: "user:" + tc.user, RoleIDs: []string{tc.role}}
		if module.HasAction(ctx, user, "channel", "manage") != tc.allowed || module.HasAction(ctx, user, "integration.wecomTicket", "bind") != tc.allowed {
			t.Fatal("authorization mismatch", tc.user)
		}
	}
	r := gin.New()
	module.RegisterRoutes(r.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:admin", IsAdmin: true}) }))
	grants := func(method, body string) []string {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/admin/roles/role:director/menu-grants", strings.NewReader(body))
		r.ServeHTTP(w, req)
		var res struct{ Data struct{ MenuIDs []string } }
		if w.Code != 200 {
			t.Fatalf("%s grants failed: %d", method, w.Code)
		}
		must(t, json.Unmarshal(w.Body.Bytes(), &res))
		return res.Data.MenuIDs
	}
	ids := grants("GET", "")
	save := func(ids []string) {
		t.Helper()
		body, err := json.Marshal(gin.H{"menuIds": ids})
		must(t, err)
		grants("PUT", string(body))
	}
	lead := &shared.AuthUser{ID: "user:lead", RoleIDs: []string{"role:director"}}
	save(ids)
	if !module.HasAction(ctx, lead, "integration.wecomTicket", "bind") || !module.HasAction(ctx, lead, "channel", "manage") {
		t.Fatal("unchanged menu IDs dropped an existing permission")
	}
	save(slices.DeleteFunc(ids, func(id string) bool { return id == "menu:serviceManagementOverview:bindWecom" }))
	migrate(migration)
	module, err = rbac.NewModule(deps)
	must(t, err)
	if module.HasAction(ctx, lead, "integration.wecomTicket", "bind") || !module.HasAction(ctx, lead, "channel", "manage") || module.IsEnabled(ctx, "basics.channel") {
		t.Fatal("revoked permission or channel restored")
	}
}
