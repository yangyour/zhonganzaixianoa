package org

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func TestTenantSeatAndAdminGuard(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"))
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	if err = db.Exec(`CREATE TABLE sys_tenants(id text,max_seats integer);
 CREATE TABLE sys_users(tenant_id text,status text);
 INSERT INTO sys_tenants VALUES('a',1),('b',1);
 INSERT INTO sys_users VALUES('a','active'),('b','disabled')`).Error; err != nil {
		t.Fatal(err)
	}
	if e := CheckSeats(db.WithContext(database.WithTenant(context.Background(), "b"))); e != nil {
		t.Fatal(e)
	}
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	respond(c, nil, CheckSeats(db.WithContext(database.WithTenant(context.Background(), "a"))))
	if w.Code != 403 || !strings.Contains(w.Body.String(), "席位") {
		t.Fatal(w.Body.String())
	}
	w = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(w)
	c.Set(shared.ContextUserKey, &shared.AuthUser{TenantID: "b", IsAdmin: true})
	platformAdmin(c)
	if w.Code != 403 {
		t.Fatal("tenant admin passed platform guard")
	}
}

// 所有建表与开户操作在临时 schema 中进行并随外层事务回滚。
func TestTenantFoundationPG(t *testing.T) {
	if os.Getenv("NB1_TEST_POSTGRES") != "1" {
		t.Skip("requires OA development database")
	}
	cfg := config.Load()
	if cfg.PGUser != "zhonganoa_app" || cfg.PGDatabase != "zhonganoa" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	pool.SetMaxOpenConns(1)
	ctx := context.Background()
	db = db.Session(&gorm.Session{Logger: logger.Discard})
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	for _, id := range []string{"a", "b", "default"} {
		var got string
		check(db.WithContext(database.WithTenant(ctx, id)).Raw("SELECT coalesce(nullif(current_setting('app.current_tenant_id',true),''),'default')").Row().Scan(&got))
		if got != id {
			t.Fatalf("connection retained tenant %q", got)
		}
	}
	tx := db.Begin()
	check(tx.Error)
	defer tx.Rollback()
	schema := fmt.Sprintf("nb1_org_%d", time.Now().UnixNano())
	check(tx.Exec("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema).Error)
	for _, table := range []string{"sys_users", "sys_depts", "sys_settings", "ai_agent_profiles", "ai_knowledge_entries", "hr_original_files", "sal_project_attachments"} {
		check(tx.Exec("CREATE TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)").Error)
	}
	check(tx.Exec(`INSERT INTO sys_settings SELECT * FROM public.sys_settings WHERE id=1;
 CREATE TABLE crm_customers(id text);
 CREATE TABLE sal_projects(id text);
 CREATE VIEW sys_org_depts AS SELECT id FROM sys_depts`).Error)
	for i := 0; i < 2; i++ {
		for _, name := range []string{"061_multi_tenant_foundation_and_quotas", "062_ai_token_metering_and_tool_audit"} {
			raw, e := os.ReadFile("../../../migrations/" + name + ".sql")
			check(e)
			check(tx.Exec(string(raw)).Error)
		}
	}
	m := NewModule(&shared.Deps{DB: tx})
	for _, code := range []string{"a", "b"} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/", strings.NewReader(`{"code":"`+code+`","name":"企业","editionId":"pro","maxSeats":1,"dailyAiTokenLimit":0,"adminUsername":"same","adminName":"管理员","adminPassword":"test-password-2026"}`))
		m.createTenant(c)
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"activeSeats":1`) || !strings.Contains(w.Body.String(), `"dailyAiTokenLimit":0`) {
			t.Fatal(w.Code, w.Body.String())
		}
		var id string
		check(tx.Table("sys_tenants").Select("id").Where("code=?", code).Row().Scan(&id))
		check(database.WithTenantTx(ctx, tx, id, func(q *gorm.DB) error {
			for _, table := range []string{"crm_customers", "sal_projects"} {
				check(q.Exec("INSERT INTO "+table+" (id) VALUES (?)", code).Error)
				var ids []string
				check(q.Table(table).Pluck("id", &ids).Error)
				if len(ids) != 1 || ids[0] != code {
					t.Fatal(table, ids)
				}
			}
			if CheckSeats(q) != ErrSeats {
				t.Fatal("seat limit")
			}
			return nil
		}))
	}
	var n int64
	check(tx.Table("sys_users").Count(&n).Error)
	if n != 0 {
		t.Fatal("tenant leaked after nested transaction")
	}
}
