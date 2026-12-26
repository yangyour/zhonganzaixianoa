package org

import (
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/shared"
)

func menuTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{Logger: logger.Discard})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Close() })
	pool.SetMaxOpenConns(1)
	if err = db.AutoMigrate(&menuNode{}); err != nil {
		t.Fatal(err)
	}
	if err = db.Exec("CREATE UNIQUE INDEX menu_key_unique ON sys_menus(menu_key)").Error; err != nil {
		t.Fatal(err)
	}
	return db
}

func menuTestWrite(t *testing.T, db *gorm.DB, r *mutation) menuNode {
	t.Helper()
	result, err := saveMenu(db, r)
	if err != nil {
		t.Fatal(err)
	}
	return result.(menuNode)
}

func TestMenuRoutesAndFilters(t *testing.T) {
	db := menuTestDB(t)
	router := gin.New()
	NewModule(&shared.Deps{DB: db}).registerMenus(router.Group("/api/v1/admin"))
	list := func(query string, status int) menuList {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/admin/menus"+query, nil))
		if w.Code != status {
			t.Fatalf("%s: %s", query, w.Body)
		}
		var res struct{ Data menuList }
		if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
			t.Fatal(err)
		}
		return res.Data
	}
	if result := list("", 200); result.Tree == nil || result.Flat == nil || result.Total != 0 {
		t.Fatalf("empty list: %+v", result)
	}
	for _, req := range []struct{ method, path string }{
		{"POST", "/menus"}, {"PUT", "/menus/abc"}, {"DELETE", "/menus/abc"},
	} {
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(req.method, "/api/v1/admin"+req.path, strings.NewReader("[]")))
		if w.Code != 400 {
			t.Fatalf("%s %s: %d", req.method, req.path, w.Code)
		}
	}
	menuTestWrite(t, db, &mutation{id: "m", create: true, body: []byte(`{"menuKey":"sales","title":"销售","menuType":"M","sortOrder":10}`)})
	menuTestWrite(t, db, &mutation{id: "c2", create: true, body: []byte(`{"parentId":"m","menuKey":"sales2","title":"线索","menuType":"C","path":"/leads","sortOrder":2}`)})
	menuTestWrite(t, db, &mutation{id: "c1", create: true, body: []byte(`{"parentId":"m","menuKey":"sales1","title":"项目","menuType":"C","path":"/projects","sortOrder":1,"featureKey":"sales.projects"}`)})
	menuTestWrite(t, db, &mutation{id: "f", create: true, body: []byte(`{"parentId":"c1","menuKey":"export","title":"导出","menuType":"F","perms":"data:export","status":"disabled","visible":false}`)})
	all := list("?menuType=ALL&status=ALL", 200)
	if len(all.Tree) != 1 || all.Total != 4 || len(all.Flat) != 4 || all.Flat[0].ID != "m" || all.Flat[1].ID != "c1" || all.Flat[2].ID != "f" || all.Flat[3].ID != "c2" || all.Flat[0].Children != nil {
		t.Fatalf("sort and traversal: %+v", all)
	}
	got := list("?keyword=DATA%3AEx&menuType=F&status=disabled", 200)
	if got.Total != 1 || got.Flat[0].Visible || got.Flat[0].ID != "f" || len(got.Tree) != 1 || len(got.Tree[0].Children) != 1 || got.Tree[0].Children[0].Children[0].ID != "f" {
		t.Fatalf("filtered hierarchy: %+v", got)
	}
	for _, q := range []string{"sales.projects", "%2FProjects", "sales1", "项目"} {
		if got := list("?keyword="+q, 200); got.Total != 1 || got.Flat[0].ID != "c1" {
			t.Errorf("%s: %+v", q, got)
		}
	}
	if got := list("?menuType=F&status=active", 200); got.Total != 0 || len(got.Tree) > 0 {
		t.Fatal(got)
	}
	list("?status=other", 400)
	list("?menuType=other", 400)
}

func TestMenuMutations(t *testing.T) {
	db := menuTestDB(t)
	create := func(id, body string) menuNode {
		t.Helper()
		return menuTestWrite(t, db, &mutation{create: true, id: id, body: []byte(body)})
	}
	root := create("root", `{"menuKey":" sales ","menuType":"M","title":" 销售 ","isSystem":true,"id":"fake"}`)
	if root.ID != "root" || root.IsSystem || root.MenuKey != "sales" || root.Title != "销售" || !root.Visible || root.Status != "active" || root.UpdatedAt.IsZero() {
		t.Fatalf("create defaults: %+v", root)
	}
	raw, err := json.Marshal(root)
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{`"parentId":null`, `"menuKey"`, `"menuType"`, `"title"`, `"path"`, `"component"`, `"icon"`, `"perms"`, `"featureKey"`, `"sortOrder"`, `"visible"`, `"status"`, `"isSystem"`, `"updatedAt"`} {
		if !strings.Contains(string(raw), key) {
			t.Errorf("missing %s in %s", key, raw)
		}
	}
	create("sub", `{"menuKey":"sub","menuType":"M","title":"子目录","parentId":"root"}`)
	create("leaf", `{"menuKey":"leaf","menuType":"C","title":"列表","parentId":"sub","path":"/list","sortOrder":12}`)
	for _, req := range []mutation{
		{id: "root", body: []byte(`{"parentId":"root"}`)},
		{id: "root", body: []byte(`{"parentId":"leaf"}`)},
		{id: "root", body: []byte(`{"parentId":"sub"}`)},
		{id: "sub", body: []byte(`{"parentId":"missing"}`)},
		{id: "sub", body: []byte(`{"menuType":"C","path":"/c"}`)},
		{id: "sub", remove: true},
		{id: "leaf", body: []byte(`{"menuType":"F","perms":"data:export"}`)},
		{id: "leaf", body: []byte(`{"menuType":"F","perms":""}`)},
		{id: "leaf", body: []byte(`{"perms":"crm:customer:export"}`)},
		{id: "leaf", body: []byte(`{"path":"  "}`)},
		{id: "leaf", body: []byte(`{"menuKey":"  "}`)},
		{id: "leaf", body: []byte(`{"status":"unknown"}`)},
		{id: "leaf", body: []byte(`{"menuType":"unknown"}`)},
		{id: "leaf", body: []byte(`{"visible":"false"}`)},
	} {
		var invalid bad
		if _, err := saveMenu(db, &req); !errors.As(err, &invalid) {
			t.Errorf("%s %s: expected validation error, got %v", req.id, req.body, err)
		}
	}
	if _, err := saveMenu(db, &mutation{id: "leaf", body: []byte(`{"menuKey":"sales"}`)}); err == nil {
		t.Fatal("accepted duplicate key")
	}
	n := menuTestWrite(t, db, &mutation{id: "leaf", body: []byte(`{"visible":false,"sortOrder":0}`)})
	if n.Visible || n.SortOrder != 0 || n.ParentID == nil || *n.ParentID != "sub" || n.MenuKey != "leaf" || n.Path != "/list" {
		t.Fatalf("partial PUT: %+v", n)
	}
	move := mutation{id: "leaf", body: []byte(`{"parentId":"root"}`)}
	moved := menuTestWrite(t, db, &move)
	before, after := move.detail["beforeData"].(menuNode), move.detail["afterData"].(menuNode)
	if *before.ParentID != "sub" || *after.ParentID != "root" || moved.Visible || moved.SortOrder != 0 {
		t.Fatalf("audit: %v", move.detail)
	}
	if n := menuTestWrite(t, db, &mutation{id: "leaf", body: []byte(`{"parentId":null}`)}); n.ParentID != nil {
		t.Fatal("parent not cleared")
	}
	menuTestWrite(t, db, &mutation{id: "sub", remove: true})
	if _, err := saveMenu(db, &mutation{id: "sub", remove: true}); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatal("expected missing menu", err)
	}
	if err := db.Model(&root).Update("is_system", true).Error; err != nil {
		t.Fatal(err)
	}
	if n := menuTestWrite(t, db, &mutation{id: "root", body: []byte(`{"isSystem":false,"id":"fake","visible":false}`)}); !n.IsSystem || n.ID != "root" || n.Visible {
		t.Fatal(n)
	}
	if _, err := saveMenu(db, &mutation{id: "root", remove: true}); err == nil {
		t.Fatal("deleted built-in menu")
	}
}
