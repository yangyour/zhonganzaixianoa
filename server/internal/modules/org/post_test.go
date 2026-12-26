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

func postTestDB(t *testing.T) *gorm.DB {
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
	for _, sql := range []string{
		`CREATE TABLE sys_posts (id text PRIMARY KEY, code text UNIQUE, name text, category text,
            level_band text, sort_order integer, status text, remark text, created_at datetime, updated_at datetime)`,
		`CREATE TABLE sys_users (id text PRIMARY KEY, title text, status text)`,
		`INSERT INTO sys_users VALUES ('1','客户经理','active'), ('2','客户经理','disabled'),
            ('3','客户经理','resigned'), ('4','高级客户经理','active'), ('5',' 客户经理 ','active')`,
	} {
		if err := db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func TestPostMutations(t *testing.T) {
	db := postTestDB(t)
	create := mutation{id: "post:sales", create: true, body: []byte(`{"code":" SALE_1 ","name":" 客户经理 ","category":"销售序列","levelBand":"P6","sortOrder":10,"remark":"测试","id":"other","memberCount":99}`)}
	result, err := savePost(db, &create)
	if err != nil {
		t.Fatal(err)
	}
	p := result.(*post)
	if p.ID != create.id || p.Code != "SALE_1" || p.MemberCount != 2 || p.Status != "active" || p.UpdatedAt.IsZero() || create.detail["afterData"] != p.PostFields {
		t.Fatalf("unexpected created post: %+v, audit: %v", p, create.detail)
	}
	duplicate := mutation{id: "other", create: true, body: create.body}
	if _, err := savePost(db, &duplicate); err == nil {
		t.Fatal("duplicate code accepted")
	}
	if err := db.Exec("UPDATE sys_users SET status='resigned' WHERE id='1'").Error; err != nil {
		t.Fatal(err)
	}
	update := mutation{id: p.ID, body: []byte(`{"status":"disabled","sortOrder":0,"remark":"","id":"other","memberCount":100}`)}
	result, err = savePost(db, &update)
	if err != nil {
		t.Fatal(err)
	}
	changed := result.(*post)
	if changed.ID != p.ID || changed.Name != p.Name || changed.LevelBand != "P6" || changed.SortOrder != 0 || changed.Remark != "" || changed.Status != "disabled" || changed.MemberCount != 1 || !changed.CreatedAt.Equal(p.CreatedAt) {
		t.Fatalf("unexpected partial update: %+v", changed)
	}
	if update.detail["beforeData"] != p.PostFields || update.detail["afterData"] != changed.PostFields {
		t.Fatal(update.detail)
	}
	del := mutation{id: p.ID, remove: true}
	if _, err := savePost(db, &del); err != nil || del.detail["beforeData"] != changed.PostFields {
		t.Fatal(err, del.detail)
	}
	for _, r := range []*mutation{&update, &del} {
		if _, err := savePost(db, r); !errors.Is(err, gorm.ErrRecordNotFound) {
			t.Fatalf("missing post: %v", err)
		}
	}
}

func TestPostRoutes(t *testing.T) {
	db := postTestDB(t)
	router := gin.New()
	NewModule(&shared.Deps{DB: db}).registerPosts(router.Group("/api/v1/admin"))
	call := func(method, path, body string, status int) []map[string]any {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/api/v1/admin/posts"+path, strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("%s %s got %d: %s", method, path, w.Code, w.Body.String())
		}
		var res struct{ Data []map[string]any }
		if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
			t.Fatal(err)
		}
		return res.Data
	}
	if rows := call("GET", "", "", 200); rows == nil || len(rows) != 0 {
		t.Fatalf("expected empty array, got %#v", rows)
	}
	for _, body := range []string{
		`{"code":" ","name":"总监","category":"管理"}`,
		`{"code":"A","name":" ","category":"管理"}`,
		`{"code":"A","name":"总监"}`,
		`{"code":"A","name":"总监","category":"管理","status":"ALL"}`,
		`{"code":"A","name":"总监","category":"管理","sortOrder":-1}`,
		`{"code":"A","name":"总监","category":"管理","sortOrder":10000}`,
	} {
		call("POST", "", body, 400)
	}
	call("GET", "?status=invalid", "", 400)
	call("PUT", "/missing", `{"status":"active"}`, 404)
	call("DELETE", "/missing", "", 404)
	if err := db.Exec(`INSERT INTO sys_posts (id,code,name,category,level_band,sort_order,status,remark) VALUES
        ('a','SALE_1','客户经理','销售','P6',20,'active','续费'),
        ('b','SALEX1','高级客户经理','销售','P7',10,'disabled','续费'),
        ('c','FIN','会计','财务','P6',10,'active','')`).Error; err != nil {
		t.Fatal(err)
	}
	rows := call("GET", "?status=ALL&category=ALL", "", 200)
	if len(rows) != 3 || rows[0]["id"] != "c" || rows[0]["memberCount"] != float64(0) || rows[1]["id"] != "b" || rows[2]["memberCount"] != float64(2) || rows[2]["levelBand"] != "P6" || rows[2]["sortOrder"] != float64(20) || len(rows[2]) != 10 {
		t.Fatalf("unexpected response: %v", rows)
	}
	for query, id := range map[string]string{
		"?keyword=sale_1":                       "a",
		"?keyword=续费&status=disabled":           "b",
		"?keyword=p6&category=财务":               "c",
		"?keyword=经理&category=销售&status=active": "a",
	} {
		rows := call("GET", query, "", 200)
		if len(rows) != 1 || rows[0]["id"] != id {
			t.Fatalf("%s: %v", query, rows)
		}
	}
}
