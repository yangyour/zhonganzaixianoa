package org

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

// 所有 DDL 和写入限定在单一事务的空 schema，测试结束整体回滚。
func TestDualOrgPostingsPG(t *testing.T) {
	cfg := config.Load()
	if cfg.PGPassword == "" {
		t.Skip("requires isolated OA PostgreSQL")
	}
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" {
		t.Fatal("unexpected database")
	}
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	db, e := database.ConnectPostgres(cfg)
	check(e)
	pool, e := db.DB()
	check(e)
	defer pool.Close()
	ctx := shared.WithProduct(context.Background(), "dmp", "reseller")
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).WithContext(ctx).Begin()
	check(tx.Error)
	defer tx.Rollback()
	schema := fmt.Sprintf("postings_%d", time.Now().UnixNano())
	run := func(sql string) { t.Helper(); check(tx.Exec(sql).Error) }
	run("CREATE SCHEMA " + schema)
	run("SET LOCAL search_path TO " + schema)
	migrate := func(name string) {
		t.Helper()
		file, e := os.ReadFile("../../../migrations/" + name + ".sql")
		check(e)
		run(string(file))
	}
	migrate("003_org_dict_audit")
	run(`CREATE TABLE sys_business_rule_sets(rule_key text primary key,rule_name text,payload jsonb);
 CREATE TABLE wf_templates(code text primary key,name text,category text,description text,sla_hours int,nodes_json jsonb,is_hot bool,sort_order int,feature_key text);
 CREATE TABLE bas_products(id text primary key);
 INSERT INTO bas_products VALUES('old');
 INSERT INTO sys_depts(id,ancestors_path,name,code) VALUES ('r','/0/r/','代理商','r');
 INSERT INTO sys_roles(id,code,name) VALUES ('sales','sales','销售'),('tech','tech','技术');
 INSERT INTO sys_users(id,username,name,password_hash,dept_id,role_ids,role_name) VALUES ('u','u','测试','x','r','["sales"]','销售')`)
	rows, e := LoadPostings(tx, "default", "u")
	check(e)
	if len(rows) != 0 {
		t.Fatal("legacy posting")
	}
	migrate("061_multi_tenant_foundation_and_quotas")
	for range 2 {
		migrate("072_org_postings_and_admin")
	}
	run(`INSERT INTO sys_depts(id,ancestors_path,name,code,org_mode) VALUES ('d','/0/d/','总代','d','distributor')`)
	const body = `{"postings":[{"orgMode":"reseller","isPrimary":true,"deptId":"r","postTitle":"客户经理","roleIds":["sales"]},{"orgMode":"distributor","deptId":"d","postTitle":"渠道经理","roleIds":["tech"]}]}`
	if _, e := savePostings(tx, &mutation{id: "u", body: []byte(body), ecp: true}); e == nil {
		t.Fatal("ECP allowed secondary")
	}
	if _, e := savePostings(tx, &mutation{id: "u", body: []byte(body)}); e != nil {
		t.Fatal(e)
	}
	rows, e = LoadPostings(tx, "default", "u")
	check(e)
	if len(rows) != 2 || rows[0]["orgMode"] != "reseller" || rows[1]["roleName"] != "技术" || rows[1]["roleIds"].([]string)[0] != "tech" {
		t.Fatal(rows)
	}
	other, e := LoadPostings(tx, "other", "u")
	check(e)
	if len(other) != 0 {
		t.Fatal("tenant leak")
	}
	_, e = saveUser(tx, &mutation{id: "u", body: []byte(`{"orgMode":"distributor","title":"新岗位","roleIds":["sales"]}`)})
	check(e)
	rows, e = LoadPostings(tx, "default", "u")
	check(e)
	if rows[0]["postTitle"] != "客户经理" || rows[1]["postTitle"] != "新岗位" {
		t.Fatal("wrong posting changed", rows)
	}
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/?orgMode=distributor&deptId=d&roleId=sales", nil).WithContext(ctx)
	users, e := listUsers(tx, c)
	check(e)
	if list := users.([]User); len(list) != 1 || !list[0].IsConcurrentPosting || len(list[0].ConcurrentOrgModes) != 2 {
		t.Fatal(list)
	}
	tree, e := listDepts(tx, c)
	check(e)
	if list := tree.([]Dept); len(list) != 1 || list[0].MemberCount != 1 || list[0].OrgMode != "distributor" {
		t.Fatal(list)
	}
	c.Request = c.Request.WithContext(shared.WithProduct(ctx, "ecp", "reseller"))
	users, e = listUsers(tx, c)
	check(e)
	if len(users.([]User)) != 0 {
		t.Fatal("ECP saw distributor")
	}
	_, e = saveSharingPolicy(tx, &mutation{actorID: "u", body: []byte(`{"shareProducts":false}`)})
	check(e)
	count := func(want int) {
		t.Helper()
		var n int
		check(tx.Raw("SELECT count(*) FROM bas_products").Row().Scan(&n))
		if n != want {
			t.Fatalf("got %d products, want %d", n, want)
		}
	}
	count(1)
	run("SET LOCAL app.current_org_mode='distributor'")
	count(0)
	run("INSERT INTO bas_products(id) VALUES ('dist')")
	count(1)
	run("SET LOCAL app.current_org_mode='reseller'")
	count(1)
	_, e = saveSharingPolicy(tx, &mutation{actorID: "u", body: []byte(`{"shareProducts":true}`)})
	check(e)
	count(2)
}
