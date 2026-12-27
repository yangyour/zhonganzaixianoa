package org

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
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/shared"
)

func TestDeptTree(t *testing.T) {
	root, a := "root", "a"
	tree := buildDeptTree([]Dept{{ID: "b", ParentID: &a, MemberCount: 2}, {ID: root, MemberCount: 1}, {ID: a, ParentID: &root}, {ID: "c", ParentID: &root, MemberCount: 3}})
	if len(tree) != 1 || tree[0].MemberCount != 6 || len(tree[0].Children) != 2 {
		t.Fatal(tree)
	}
	first := tree[0].Children[0]
	if first.ID != "a" || first.MemberCount != 2 || len(first.Children) != 1 || first.Children[0].Children == nil {
		t.Fatal(first)
	}
}

func TestMovePath(t *testing.T) {
	path, err := deptPath("1", "/0/11/")
	if err != nil || path != "/0/11/1/" {
		t.Fatal(path, err)
	}
	child, err := deptPath("sub", path)
	if err != nil || child != "/0/11/1/sub/" {
		t.Fatal(child, err)
	}
	for _, parent := range []string{path, child} {
		if _, err = deptPath("1", parent); err == nil {
			t.Fatal("cycle accepted")
		}
	}
}

func TestAuditChain(t *testing.T) {
	first := AuditLog{ID: "a", SeqNo: 1, UserID: "u", UserName: "用户", Module: "org", Action: "update", Detail: json.RawMessage(`{"x":1}`), CreatedAt: time.Now().UTC()}
	first.CurrHash, _ = first.hash()
	next := first
	next.ID, next.SeqNo, next.PrevHash = "b", 3, first.CurrHash
	next.CurrHash, _ = next.hash()
	if !first.validHash() || !next.validHash() || len(first.CurrHash) != 64 {
		t.Fatal("valid chain rejected")
	}
	next.CreatedAt = next.CreatedAt.In(time.FixedZone("local", 8*3600))
	if !next.validHash() {
		t.Fatal("timezone changed hash")
	}
	next.PrevHash = ""
	if next.validHash() {
		t.Fatal("missing link accepted")
	}
	next.PrevHash = first.CurrHash
	next.Detail = json.RawMessage(`{"x":2}`)
	if next.validHash() {
		t.Fatal("tampered detail accepted")
	}
	first.UserID = "other"
	if first.validHash() {
		t.Fatal("tampered actor accepted")
	}
}

const testLegacyDir = "../../../../docs/legacy-raw-data"

func TestLegacyArchive(t *testing.T) {
	var a archive
	if err := readArchive(testLegacyDir, orgFile, &a); err != nil {
		t.Fatal(err)
	}
	ds, err := a.depts()
	if err != nil || len(ds) != 15 || len(a.Roles) != 20 || len(buildDeptTree(ds)) != 1 {
		t.Fatal(err)
	}
	dicts, err := legacyDictionaries(testLegacyDir)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, d := range dicts {
		for _, item := range d.Items {
			if isDirtyTestDictItem(item.Label) {
				t.Fatalf("dirty test item leaked: %s (%s)", item.Label, d.Code)
			}
		}
		n += len(d.Items)
	}
	if len(dicts) != 103 || n != 495 || dicts[0].Items[3].Code != "targetType_5" {
		t.Fatal(len(dicts), n)
	}
}

func TestDirtyTestDictItemFilter(t *testing.T) {
	for _, dirty := range []string{"测试客户经营输单", "测试线索输单", "测试项目输单", "测试数据项"} {
		if !isDirtyTestDictItem(dirty) {
			t.Fatalf("expected dirty test item to be filtered: %s", dirty)
		}
	}
	for _, valid := range []string{"测试中", "测试成功", "测试失败", "测试未通过", "测试交付", "测试跟进", "项目测试", "待测试"} {
		if isDirtyTestDictItem(valid) {
			t.Fatalf("legitimate POC item wrongly filtered: %s", valid)
		}
	}
}

func TestDTOJSONSerialization(t *testing.T) {
	roleOut, err := json.Marshal(Role{ID: "role:admin", Code: "SYS260311113151789", Name: "总经理", GroupName: "龙讯智数", DataScope: shared.ScopeAll})
	if err != nil {
		t.Fatal(err)
	}
	var roleMap map[string]any
	if err := json.Unmarshal(roleOut, &roleMap); err != nil {
		t.Fatal(err)
	}
	if roleMap["groupName"] != "龙讯智数" || roleMap["group"] != "龙讯智数" {
		t.Fatalf("expected role group mapping, got %v", roleMap)
	}

	ts := time.Date(2026, 12, 26, 3, 25, 0, 0, time.UTC)
	dictOut, err := json.Marshal(Dictionary{ID: "d1", Code: "targetType", Name: "目标类型", DictType: "简单键值", Status: "有效", CreatedAt: ts, UpdatedAt: ts})
	if err != nil {
		t.Fatal(err)
	}
	var dictMap map[string]any
	if err := json.Unmarshal(dictOut, &dictMap); err != nil {
		t.Fatal(err)
	}
	if dictMap["updatedAt"] != "2026-12-26 11:25" {
		t.Fatalf("expected CST formatted updatedAt, got %v", dictMap["updatedAt"])
	}
	if _, ok := dictMap["entries"].([]any); !ok {
		t.Fatalf("expected non-null entries array, got %T", dictMap["entries"])
	}

	setOut, err := json.Marshal(Settings{CompanyName: "龙讯智算", WatermarkEnabled: true, OrgSyncMode: "manual"})
	if err != nil {
		t.Fatal(err)
	}
	var setMap map[string]any
	if err := json.Unmarshal(setOut, &setMap); err != nil {
		t.Fatal(err)
	}
	sec, _ := setMap["security"].(map[string]any)
	if setMap["watermarkEnabled"] != true || sec["watermarkEnabled"] != true {
		t.Fatalf("settings watermark mismatch: %v", setMap)
	}
}

func TestClientMask(t *testing.T) {
	out, err := json.Marshal(OAuthClient{ClientID: "demo", ClientSecretEnc: "private"})
	if err != nil || strings.Contains(string(out), "private") || !strings.Contains(string(out), `"clientSecret":"****"`) {
		t.Fatal("client secret not masked")
	}
}

// Opt in only on the OA development host. All DDL and test data roll back together.
func TestOrgPostgres(t *testing.T) {
	if os.Getenv("ORG_TEST_POSTGRES") != "1" {
		t.Skip("set ORG_TEST_POSTGRES=1 on the development host")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("database connection failed")
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)}).Begin()
	defer tx.Rollback()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	check(tx.Error)
	schema := fmt.Sprintf("org_test_%d", time.Now().UnixNano())
	check(tx.Exec("CREATE SCHEMA " + schema).Error)
	check(tx.Exec("CREATE SCHEMA " + schema + "_empty").Error)
	check(tx.Exec("SET LOCAL search_path TO " + schema + "_empty").Error)
	migration, err := os.ReadFile("../../../migrations/003_org_dict_audit.sql")
	check(err)
	check(tx.Exec(string(migration)).Error)
	check(SeedFromLegacyJSON(tx, testLegacyDir))
	check(SeedFromLegacyJSON(tx, "missing"))
	var accounts int64
	check(tx.Model(&User{}).Where("status='active' AND dept_id<>'' AND jsonb_array_length(role_ids)>0").Count(&accounts).Error)
	if accounts != 6 {
		t.Fatalf("expected six demo accounts, got %d", accounts)
	}
	check(tx.Exec("SET LOCAL search_path TO " + schema).Error)
	for _, file := range []string{"001_auth_sessions.sql", "002_edition_rbac.sql", "003_org_dict_audit.sql", "003_org_dict_audit.sql"} {
		raw, err := os.ReadFile(filepath.Join("../../../migrations", file))
		check(err)
		check(tx.Exec(string(raw)).Error)
	}
	t.Setenv("OA_LEGACY_DIR", testLegacyDir)
	t.Setenv("OA_OAUTH_KEY", uuid.NewString())
	gin.SetMode(gin.TestMode)
	router := gin.New()
	actor := &shared.AuthUser{ID: "user:admin", Name: "向望俊", IsAdmin: true}
	router.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	deps := &shared.Deps{DB: tx, Cfg: cfg}
	m := NewModule(deps)
	check(m.RegisterRoutes(router.Group("/api/v1")))
	check(SeedFromLegacyJSON(tx, "missing"))
	for table, want := range map[string]int64{"sys_org_depts": 15, "sys_roles": 20, "sys_dictionaries": 103, "sys_dictionary_items": 500, "sys_users": 8, "sys_sub_admins": 1} {
		var n int64
		check(tx.Table(table).Count(&n).Error)
		if n != want {
			t.Fatalf("%s got %d want %d", table, n, want)
		}
	}
	var initAudits int64
	check(tx.Table("sys_audit_logs").Count(&initAudits).Error)
	if initAudits < 3 {
		t.Fatalf("expected seeded baseline audit logs >= 3, got %d", initAudits)
	}
	var missing int64
	check(tx.Raw(`SELECT count(*) FROM sys_users u CROSS JOIN LATERAL jsonb_array_elements_text(u.role_ids) r(id)
 LEFT JOIN sys_depts d ON d.id=u.dept_id LEFT JOIN sys_roles sr ON sr.id=r.id WHERE d.id IS NULL OR sr.id IS NULL`).Scan(&missing).Error)
	if missing != 0 {
		t.Fatal("unmapped auth users", missing)
	}
	call := func(method, path, body string, status int) map[string]any {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/api/v1/admin/"+path, strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("%s %s got %d want %d", method, path, w.Code, status)
		}
		if status == 200 && (strings.Contains(path, "reset-password") || strings.Contains(path, "oauth-clients")) && method == "POST" && w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("sensitive response cacheable")
		}
		if strings.Contains(w.Body.String(), "password_hash") || strings.Contains(w.Body.String(), "$2a$") {
			t.Fatal("password leaked")
		}
		var result struct{ Data any }
		check(json.Unmarshal(w.Body.Bytes(), &result))
		v, _ := result.Data.(map[string]any)
		return v
	}
	actor.IsAdmin = false
	call("GET", "system/settings", "", 403)
	call("GET", "system/oauth-clients", "", 403)
	call("GET", "org/users", "", 403)
	call("POST", "system/settings/test?channel=mail", "", 403)
	actor.IsAdmin = true
	call("POST", "system/settings/test?channel=unknown", "", 400)
	call("POST", "system/settings/test?channel=preview", `{"serviceUrl":"https://127.0.0.1"}`, 400)
	for _, channel := range []string{"storage", "mail", "preview", "notify"} {
		result := call("POST", "system/settings/test?channel="+channel, "", 200)
		if result["ok"] != false || result["message"] == "" || result["latencyMs"] == nil || result["checkedAt"] == nil {
			t.Fatal("missing channel reported success", channel)
		}
	}
	call("PUT", "system/settings", `{"preview":{"enabled":true,"serviceUrl":"https://127.0.0.1"},"mail":{"smtpHost":"localhost","smtpPort":465,"useSsl":true},"notify":{"wecom":true}}`, 200)
	for _, channel := range []string{"preview", "mail", "notify"} {
		result := call("POST", "system/settings/test?channel="+channel, "{}", 200)
		if result["ok"] != false {
			t.Fatal("unsafe or unavailable channel accepted", channel)
		}
	}
	call("GET", "org/depts", "", 200)
	if os.Getenv("ORG_TEST_RUNTIME") == "1" {
		if cfg.MinioBucket != "zhonganoa-files" || cfg.RabbitMQVHost != "/zhonganoa" || cfg.RedisKeyPrefix != "zhonganoa:" {
			t.Fatal("unexpected middleware configuration")
		}
		deps.Redis, err = infra.ConnectRedis(cfg)
		check(err)
		defer deps.Redis.Close()
		deps.MinIO, err = infra.ConnectMinIO(cfg)
		check(err)
		deps.RabbitMQ, err = infra.ConnectRabbitMQ(cfg)
		if err != nil {
			t.Fatal("RabbitMQ connection failed")
		}
		defer deps.RabbitMQ.Close()
		status := call("GET", "system/runtime", "", 200)
		for _, k := range []string{"postgres", "redis", "minio", "rabbitmq", "embedding"} {
			t.Log(k, status[k])
			if status[k] != true {
				t.Errorf("unhealthy: %s", k)
			}
		}
	}
	call("GET", "system/dictionaries", "", 200)
	parent := call("POST", "org/depts", `{"name":"测试部门","code":"temp"}`, 200)["id"].(string)
	child := call("POST", "org/depts", fmt.Sprintf(`{"name":"下级部门","code":"child","parentId":%q}`, parent), 200)["id"].(string)
	call("PUT", "org/depts", fmt.Sprintf(`{"id":%q,"parentId":"dept:office"}`, parent), 200)
	var d Dept
	check(tx.First(&d, "id=?", child).Error)
	if d.AncestorsPath != "/0/dept:office/"+parent+"/"+child+"/" {
		t.Fatal(d.AncestorsPath)
	}
	call("PUT", "org/depts/"+parent, fmt.Sprintf(`{"parentId":%q}`, child), 400)
	call("DELETE", "org/depts/"+parent, "", 400)
	call("DELETE", "org/depts/"+child, "", 200)
	call("DELETE", "org/depts/"+parent, "", 200)

	password := uuid.NewString()
	user := call("POST", "org/users", fmt.Sprintf(`{"username":"orgtest","name":"成员","deptId":"dept:office","password":%q,"roleIds":["role:sales"]}`, password), 200)["id"].(string)
	call("PUT", "org/users/"+user, `{"title":"主管","password":"ignored"}`, 200)
	check(tx.Exec(`INSERT INTO sys_auth_sessions (id,user_id,username,display_name,role_name,auth_method,ip,device,expires_at)
        VALUES ('old',?,'orgtest','','','','','',now()+interval '1 hour')`, user).Error)
	call("PUT", "org/users/"+user, `{"status":"disabled"}`, 200)
	call("PUT", "org/users/"+user, `{"status":"active"}`, 200)
	var revoked bool
	check(tx.Raw("SELECT revoked FROM sys_auth_sessions WHERE id='old'").Row().Scan(&revoked))
	if !revoked {
		t.Fatal("disabled user regained old session")
	}
	var u User
	check(tx.First(&u, "id=?", user).Error)
	check(bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(password)))
	newPassword := uuid.NewString()
	call("POST", "org/users/"+user+"/reset-password", fmt.Sprintf(`{"newPassword":%q}`, newPassword), 200)
	check(tx.First(&u, "id=?", user).Error)
	check(bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(newPassword)))
	call("POST", "org/users/"+user+"/handover", `{"targetUserId":"user:fangm"}`, 200)
	role := call("POST", "org/roles", `{"name":"测试角色","code":"role-test"}`, 200)["id"].(string)
	call("PUT", "org/roles/"+role, `{"remark":"备注"}`, 200)
	call("PUT", "org/roles/"+role+"/members", fmt.Sprintf(`{"userIds":[%q]}`, user), 200)
	check(tx.First(&u, "id=?", user).Error)
	if len(u.RoleIDs) != 2 || u.RoleIDs[1] != role {
		t.Fatal(u.RoleIDs)
	}
	call("PUT", "org/roles/"+role+"/members", `{"memberIds":[]}`, 200)
	call("GET", "org/roles", "", 200)
	call("GET", "org/users?includeSub=true&deptId=dept:office&status=active_group&roleId=role:sales", "", 200)

	call("POST", "system/dictionaries", `{"name":"示例","code":"test"}`, 200)
	items := "system/dictionaries/test/items"
	item := call("POST", items, `{"code":"a","label":"一"}`, 200)["id"].(string)
	updated := call("PUT", items+"/"+item, `{"label":"二","enabled":false,"sort":9}`, 200)
	if updated["status"] != "停用" || updated["sortOrder"] != float64(9) {
		t.Fatal("item fields")
	}
	call("DELETE", items+"/"+item, "", 200)
	call("PUT", "system/settings", `{"security":{"watermarkEnabled":true}}`, 200)
	if call("GET", "system/settings", "", 200)["watermarkEnabled"] != true {
		t.Fatal("settings")
	}
	call("PUT", "system/settings", `{"security":{"passwordMinLength":1}}`, 400)
	call("PUT", "system/settings", `{"security":{"loginLockThreshold":0}}`, 400)
	call("PUT", "system/settings", `{"security":{"passwordMinLength":12,"loginLockThreshold":3}}`, 200)
	call("POST", "org/users/"+user+"/reset-password", `{"newPassword":"too-short"}`, 400)
	call("POST", "org/users", `{"username":"short","deptId":"dept:office","name":"test","password":"too-short"}`, 400)
	call("PUT", "org/roles/role:finance/members", `{"userIds":[]}`, 200)
	var scope string
	check(tx.Raw("SELECT data_scope FROM sys_users WHERE id='user:sunxm'").Row().Scan(&scope))
	if scope != "SELF_ONLY" {
		t.Fatal("user retained scope after final role removal")
	}
	credential := uuid.NewString()
	settings := call("PUT", "system/settings", fmt.Sprintf(`{"storage":{"accessKeyPlain":%q,"secretKeyPlain":%q},"mail":{"authSecretPlain":%q},"orgSync":{"appSecretPlain":%q}}`, credential, credential, credential, credential), 200)
	for section, names := range map[string][]string{"storage": {"accessKey", "secretKey"}, "orgSync": {"appSecret"}, "mail": {"authSecret"}} {
		fields, _ := settings[section].(map[string]any)
		for _, name := range names {
			if fields[name+"Masked"] != "****" {
				t.Fatal("missing mask", name)
			}
		}
	}
	var secrets map[string]string
	readSecrets := func() map[string]string {
		var stored Settings
		check(tx.First(&stored, 1).Error)
		raw, err := json.Marshal(stored.General)
		check(err)
		if strings.Contains(string(raw), credential) {
			t.Fatal("plaintext settings")
		}
		enc := map[string]string{}
		for section, names := range settingSecrets {
			fields, _ := stored.General[section].(map[string]any)
			for _, name := range names {
				value, _ := fields[name+"Enc"].(string)
				if value == "" {
					t.Fatal("missing encrypted credential", name)
				}
				enc[name] = value
			}
		}
		return enc
	}
	secrets = readSecrets()
	call("PUT", "system/settings", fmt.Sprintf(`{"storage":{"accessKeyMasked":%q,"bucket":"test","secretKeyPlain":""},"mail":{"authSecretPlain":"****"}}`, credential), 200)
	for name, val := range readSecrets() {
		if secrets[name] != val {
			t.Fatal("unexpected secret change", name)
		}
	}
	view, err := json.Marshal(call("GET", "system/settings", "", 200))
	check(err)
	if strings.Contains(string(view), credential) || strings.Contains(string(view), "Enc") || strings.Contains(string(view), "Plain") {
		t.Fatal("unsafe settings response")
	}
	for _, body := range []string{`{"general":{"mail":{"password":"invalid"}}}`, `{"storage":{"accessKeyEnc":"invalid"}}`, `{"storage":{"bucket":{"secret":"invalid"}}}`, `{"mail":{"smtpHost":"https://invalid@localhost/"}}`} {
		call("PUT", "system/settings", body, 400)
	}
	call("POST", "system/oauth-clients", `{"clientId":"bad","redirectUri":"https://invalid@example.org/cb"}`, 400)
	call("POST", "system/oauth-clients", `{"clientId":"bad","redirectUri":"https://example.org/cb?token=invalid"}`, 400)
	created := call("POST", "system/oauth-clients", `{"clientId":"generated","redirectUri":"https://example.org/cb"}`, 200)
	if created["clientSecret"] != "****" || created["oneTimeSecret"] != nil {
		t.Fatal("credential exposed at creation")
	}
	generatedPath := "system/oauth-clients/" + created["id"].(string)
	rotated := call("POST", generatedPath+"/rotate-secret", "{}", 200)
	oneTime, _ := rotated["oneTimeSecret"].(string)
	if oneTime == "" {
		t.Fatal("missing rotated credential")
	}
	if call("GET", generatedPath, "", 200)["clientSecret"] != "****" {
		t.Fatal("credential redisplayed")
	}
	call("DELETE", generatedPath, "", 200)
	admin := call("POST", "system/admins", fmt.Sprintf(`{"userId":%q}`, user), 200)["id"].(string)
	call("PUT", "system/admins/"+admin, `{"modules":["sales"]}`, 200)
	assertAdmin := func(want bool) {
		var actual bool
		check(tx.Table("sys_users").Select("is_admin").Where("id=?", user).Row().Scan(&actual))
		if actual != want {
			t.Fatalf("system admin flag=%v want %v", actual, want)
		}
	}
	assertAdmin(false)
	call("PUT", "system/admins/admin:super", `{"isSystem":false}`, 400)
	call("PUT", "system/admins/admin:super", `{"status":"disabled"}`, 400)
	call("PUT", "org/users/user:admin", `{"status":"disabled"}`, 400)
	call("PUT", "org/users/user:chenzy", `{"managerId":"user:wanghy"}`, 400)
	call("POST", "org/users/user:chenzy/handover", `{"targetUserId":"user:wanghy"}`, 200)
	var mgr string
	check(tx.Raw("SELECT manager_id FROM sys_users WHERE id='user:wanghy'").Row().Scan(&mgr))
	if mgr != "user:admin" {
		t.Fatal("invalid reporting line after handover")
	}
	call("PUT", "system/admins/"+admin, `{"isSystem":true}`, 200)
	assertAdmin(true)
	call("PUT", "system/admins/"+admin, `{"isSystem":false}`, 200)
	assertAdmin(false)
	call("PUT", "system/admins/"+admin, `{"isSystem":true}`, 200)
	call("GET", "system/admins", "", 200)
	call("DELETE", "system/admins/"+admin, "", 200)
	assertAdmin(false)
	secret := uuid.NewString()
	client := call("POST", "system/oauth-clients", fmt.Sprintf(`{"clientId":"test","clientSecret":%q,"redirectUri":"https://example.org/cb","scopes":["read"]}`, secret), 200)
	if client["clientSecret"] != "****" {
		t.Fatal("secret leaked")
	}
	path := "system/oauth-clients/" + client["id"].(string)
	var before, after OAuthClient
	check(tx.First(&before, "client_id=?", "test").Error)
	if before.ClientSecretEnc == "" || before.ClientSecretEnc == secret {
		t.Fatal("plaintext OAuth secret")
	}
	call("PUT", path, `{"clientSecret":"****","status":"disabled"}`, 200)
	check(tx.First(&after, "client_id=?", "test").Error)
	if before.ClientSecretEnc != after.ClientSecretEnc {
		t.Fatal("mask overwrote secret")
	}
	if call("GET", path, "", 200)["clientSecret"] != "****" {
		t.Fatal("unmasked client")
	}
	call("DELETE", path, "", 200)
	deps.Audit.Record(context.Background(), actor, "test", "event", "1", map[string]any{"aa": 1e-8, "z": "中文", "nested": map[string]string{"clientSecret": secret, "apiKeyPlain": credential, "access-key": credential, "signing_key": credential}}, "::1")
	result := call("GET", "system/audit-logs?pageSize=1", "", 200)
	logs := result["logs"].([]any)
	encoded, err := json.Marshal(result)
	check(err)
	var leaked int64
	check(tx.Model(&AuditLog{}).Where("detail::text LIKE ? OR detail::text LIKE ? OR detail::text LIKE ?", "%"+credential+"%", "%"+secret+"%", "%"+oneTime+"%").Count(&leaked).Error)
	if leaked != 0 || strings.Contains(string(encoded), secret) {
		t.Fatal("audit secret leak")
	}
	if result["verifyChain"] != true || len(logs) != 1 || logs[0].(map[string]any)["module"] != "test" {
		t.Fatal("audit verification failed")
	}
	for _, q := range []string{"UPDATE sys_audit_logs SET action='x'", "DELETE FROM sys_audit_logs", "TRUNCATE sys_audit_logs"} {
		err := tx.Transaction(func(n *gorm.DB) error { return n.Exec(q).Error })
		if err == nil || !strings.Contains(err.Error(), "append-only") {
			t.Fatal(q, err)
		}
	}
	testRuntimeBridge(t, tx, router, actor)
	check(tx.Exec("ALTER TABLE sys_audit_logs DISABLE TRIGGER sys_audit_append_only").Error)
	check(tx.Exec("UPDATE sys_audit_logs SET detail='{}' WHERE action='handover'").Error)
	if call("GET", "system/audit-logs?pageSize=1", "", 200)["verifyChain"] != false {
		t.Fatal("tampering outside page undetected")
	}
}

func TestLegacySettingsAreFiltered(t *testing.T) {
	out, err := json.Marshal(Settings{General: map[string]any{
		"storage": map[string]any{"accessKeyPlain": "hidden", "accessKeyMasked": "hidden", "accessKeyEnc": "hidden", "bucket": map[string]any{"token": "hidden"}},
		"mail":    map[string]any{"password": "hidden", "smtpHost": "https://hidden@localhost"},
		"apiKey":  "hidden",
	}})
	if err != nil || strings.Contains(string(out), "hidden") {
		t.Fatal("legacy settings exposed")
	}
}
