package rbac

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"zhonganoa-server/internal/shared"
)

func TestMenuGrants(t *testing.T) {
	gin.SetMode(gin.TestMode)
	m := testModule(t)
	db := m.deps.DB
	exec := func(query string) {
		t.Helper()
		if err := db.Exec(query).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TABLE sys_roles(id text PRIMARY KEY, code text UNIQUE, name text, data_scope text);
        INSERT INTO sys_roles VALUES ('role:sales','SYS251229094245263','销售职员','SELF_ONLY'),
            ('r2','director','销售总监','DEPT_AND_SUB'), ('r3','custom','新角色','SELF_ONLY'),
            ('r4','sales','同名编码','SELF_ONLY');
        CREATE TABLE sys_menus(id text PRIMARY KEY, parent_id text, menu_key text, menu_type text, perms text, status text);
        INSERT INTO sys_menus VALUES ('m',NULL,'basics','M','','active'),
            ('p','m','clientArchive','C','','active'), ('e','p','export','F','data:export','active'),
            ('f','p','phone','F','field:unmaskPhone','active'), ('h','m','hr','C','','active'),
            ('off','m','hidden','C','','disabled'), ('bad','off','sub','F','field:unmaskAmount','active');
        CREATE TABLE sys_role_menus(role_id text REFERENCES sys_roles(id), menu_id text REFERENCES sys_menus(id), PRIMARY KEY(role_id,menu_id));
        INSERT INTO sys_role_menus VALUES ('role:sales','m'),('role:sales','p'),('role:sales','e');
        CREATE TABLE test_audit(target_id text, detail text);`)
	admin := &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	sales := &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	// SQLite 不支持 PostgreSQL 链锁与序列，在同一事务中写入审计参数并测试失败回滚。
	m.appendAudit = func(tx *gorm.DB, user *shared.AuthUser, module, action, target string, details map[string]any, ip string) error {
		if user != admin || module != "roles" || action != "menu-grants" || ip == "" {
			t.Fatalf("审计上下文不完整 %v %s %s %s", user, module, action, ip)
		}
		before := details["beforeData"].(menuGrantSnapshot)
		after := details["afterData"].(menuGrantSnapshot)
		if before.RoleID != target || after.RoleID != target || after.UpdatedAt == nil {
			t.Fatalf("缺少授权变更快照 %v", details)
		}
		raw, err := json.Marshal(details)
		if err != nil {
			return err
		}
		return tx.Exec("INSERT INTO test_audit VALUES(?,?)", target, string(raw)).Error
	}
	var actor *shared.AuthUser
	r := gin.New()
	m.RegisterRoutes(r.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) }))
	call := func(user *shared.AuthUser, method, id, body string, want int) menuGrantSnapshot {
		t.Helper()
		actor = user
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1/admin/roles/"+id+"/menu-grants", strings.NewReader(body))
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s: %d %s", method, id, w.Code, w.Body.String())
		}
		var result struct {
			Data menuGrantSnapshot `json:"data"`
		}
		if want == 200 {
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if result.Data.MenuIDs == nil || result.Data.ActionPerms == nil || result.Data.DeniedMenuKeys == nil {
				t.Fatal(w.Body.String())
			}
		}
		return result.Data
	}
	for _, method := range []string{"GET", "PUT"} {
		call(nil, method, "sales", "", 401)
		call(sales, method, "sales", "", 403)
		call(admin, method, "missing", `{"menuIds":[]}`, 404)
	}
	initial := call(admin, "GET", "sales", "", 200)
	if initial.RoleID != "role:sales" || initial.RoleName != "销售职员" || initial.RoleCode != "SYS251229094245263" || !slices.Equal(initial.MenuIDs, []string{"e", "m", "p"}) {
		t.Fatal(initial)
	}
	for _, body := range []string{`{}`, `{"menuIds":null}`, `{"menuIds":["  "]}`, `{"menuIds":["unknown"]}`, `{"menuIds":["off"]}`, `{"menuIds":["bad"]}`,
		`{"menuIds":[],"dataScope":"invalid"}`, `{"menuIds":[],"actionPerms":["field:"]}`, `{"menuIds":[],"actionPerms":["data:export:x"]}`} {
		call(admin, "PUT", "sales", body, 400)
	}
	if got := call(admin, "GET", "role%3Asales", "", 200); !reflect.DeepEqual(got, initial) {
		t.Fatal(got)
	}
	saved := call(admin, "PUT", "role%3ASYS251229094245263", `{"dataScope":"BUSINESS_RELATED","menuIds":["p","f","m","e","e"],"deniedMenuKeys":["hr","hr"],"actionPerms":["data:export","field:unmaskPhone","data:export"]}`, 200)
	if !slices.Equal(saved.MenuIDs, []string{"e", "f", "m", "p"}) || !slices.Equal(saved.ActionPerms, []string{"data:export", "field:unmaskPhone"}) ||
		!slices.Equal(saved.DeniedMenuKeys, []string{"hr"}) || saved.DataScope != shared.ScopeBusinessRelated || saved.UpdatedAt == nil {
		t.Fatal(saved)
	}
	var scope string
	if err := db.Raw("SELECT data_scope FROM sys_roles WHERE id='role:sales'").Row().Scan(&scope); err != nil || scope != "BUSINESS_RELATED" {
		t.Fatal(scope, err)
	}
	verify := func() {
		t.Helper()
		for _, id := range []string{"role:sales", "sales", "role:SYS251229094245263", "SYS251229094245263"} {
			if got := call(admin, "GET", id, "", 200); !reflect.DeepEqual(got, saved) {
				t.Fatalf("%s: %#v vs %#v", id, got, saved)
			}
			u := &shared.AuthUser{ID: sales.ID, RoleIDs: []string{id}}
			if m.scopes[roleSubject(id)] != shared.ScopeBusinessRelated || !m.HasAction(context.Background(), u, "field", "unmaskPhone") || m.HasAction(context.Background(), u, "data", "download") {
				t.Fatalf("授权未同步 %s", id)
			}
		}
		if m.HasAction(context.Background(), &shared.AuthUser{ID: "user:fangm", RoleIDs: sales.RoleIDs}, "data", "export") {
			t.Fatal("个人拒绝被覆盖")
		}
		var n int
		if err := db.Raw("SELECT COUNT(*) FROM test_audit WHERE target_id='role:sales'").Row().Scan(&n); err != nil || n != 1 {
			t.Fatal(n, err)
		}
	}
	verify()
	audit := m.appendAudit
	m.appendAudit = func(*gorm.DB, *shared.AuthUser, string, string, string, map[string]any, string) error {
		return errors.New("audit failed")
	}
	call(admin, "PUT", "sales", `{"menuIds":[],"dataScope":"ALL"}`, 500)
	m.appendAudit = audit
	verify()
	exec("CREATE TRIGGER fail_policy BEFORE INSERT ON casbin_rule BEGIN SELECT RAISE(ABORT,'test'); END")
	call(admin, "PUT", "sales", `{"menuIds":["e"],"dataScope":"ALL"}`, 500)
	exec("DROP TRIGGER fail_policy")
	verify()
	granted := call(admin, "PUT", "role:custom", `{"menuIds":["f"]}`, 200)
	if !slices.Equal(granted.MenuIDs, []string{"f", "m", "p"}) || !slices.Equal(call(admin, "GET", "r3", "", 200).MenuIDs, granted.MenuIDs) {
		t.Fatal("leaf grant lost its ancestors")
	}
	if granted.RoleID != "r3" || !slices.Equal(granted.ActionPerms, []string{"field:unmaskPhone"}) ||
		!slices.Equal(granted.DeniedMenuKeys, []string{"hr"}) || granted.DataScope != shared.ScopeSelfOnly {
		t.Fatal(granted)
	}
	if got := call(admin, "GET", "r4", "", 200); len(got.MenuIDs) != 0 || len(got.ActionPerms) != 0 {
		t.Fatal("同名编码错误继承权限", got)
	}
	t.Run("ID-only changes preserve hidden actions and shared permissions", func(t *testing.T) {
		exec(`INSERT INTO sys_menus VALUES
 ('v','p','archive.view','F','customer.archive:view','active'),
 ('e2','h','hr.export','F','data:export','active'),
 ('bind','p','wecom.bind','F','integration.wecomTicket:bind','active')`)
		initial := call(admin, "PUT", "r4", `{"menuIds":["v","e","e2","bind"],"deniedMenuKeys":["legacy"],"actionPerms":["channel:manage","integration.wecomTicket:bind","data:export"]}`, 200)
		same := call(admin, "PUT", "r4", `{"menuIds":["v","e","e2","bind","e"],"dataScope":"BUSINESS_RELATED"}`, 200)
		if !slices.Equal(same.MenuIDs, initial.MenuIDs) || !slices.Equal(same.ActionPerms, initial.ActionPerms) || !slices.Equal(same.DeniedMenuKeys, initial.DeniedMenuKeys) {
			t.Fatal("原样提交改变授权", same)
		}
		user := &shared.AuthUser{ID: "user:check", RoleIDs: []string{"r4"}}
		allowed := func(resource, action string) bool { return m.HasAction(context.Background(), user, resource, action) }
		if allowed("customer.archive", "view") || !allowed("channel", "manage") || !allowed("integration.wecomTicket", "bind") {
			t.Fatal("原样提交后策略错误")
		}
		one := call(admin, "PUT", "r4", `{"menuIds":["v","e2","bind","f"]}`, 200)
		if !slices.Equal(one.ActionPerms, []string{"channel:manage", "data:export", "field:unmaskPhone", "integration.wecomTicket:bind"}) || !allowed("data", "export") || !allowed("field", "unmaskPhone") {
			t.Fatal("共享动作提前撤销或新增动作丢失", one)
		}
		last := call(admin, "PUT", "r4", `{"menuIds":["v","bind"]}`, 200)
		if !slices.Equal(last.ActionPerms, []string{"channel:manage", "integration.wecomTicket:bind"}) || allowed("data", "export") || allowed("field", "unmaskPhone") {
			t.Fatal("最后一个授权未撤销", last)
		}
		call(admin, "PUT", "r4", `{"menuIds":["v","bind"],"actionPerms":["integration.wecomTicket:bind"]}`, 200)
		if allowed("channel", "manage") || !allowed("integration.wecomTicket", "bind") {
			t.Fatal("企微独立权限被改动")
		}
		call(admin, "PUT", "r4", `{"menuIds":["v","bind"],"actionPerms":["channel:manage","integration.wecomTicket:bind"]}`, 200)
		cleared := call(admin, "PUT", "r4", `{"menuIds":[]}`, 200)
		if len(cleared.ActionPerms) != 0 || len(cleared.MenuIDs) != 0 || allowed("channel", "manage") || allowed("integration.wecomTicket", "bind") {
			t.Fatal("清空残留", cleared)
		}
	})
	exec("INSERT INTO casbin_rule(ptype,v0,v1,v2,v3) VALUES ('p','role:r3','field','unmaskPhone','deny')")
	if err := m.refresh(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if m.HasAction(context.Background(), &shared.AuthUser{ID: "user:test", RoleIDs: []string{"role:custom"}}, "field", "unmaskPhone") {
		t.Fatal("编码别名绕过了角色拒绝")
	}
	cleared := call(admin, "PUT", "r2", `{"menuIds":[]}`, 200)
	if len(cleared.ActionPerms) != 0 || len(cleared.MenuIDs) != 0 || cleared.DataScope != shared.ScopeDeptAndSub || len(cleared.DeniedMenuKeys) == 0 {
		t.Fatal(cleared)
	}
	for _, id := range []string{"r2", "role:director"} {
		if m.HasAction(context.Background(), &shared.AuthUser{ID: "user:chenzy", RoleIDs: []string{id}}, "field", "unmaskAmount") {
			t.Fatal("旧登录角色未撤权", id)
		}
		if got := call(admin, "GET", id, "", 200); !reflect.DeepEqual(got, cleared) {
			t.Fatal(got)
		}
	}
}
