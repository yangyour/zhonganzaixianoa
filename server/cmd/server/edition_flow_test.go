//go:build integration

package main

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
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

// Use actual edition policies and actual order tables without mutating the running tenant.
func TestEditionContractDispatch(t *testing.T) {
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" {
		t.Fatal("unexpected database")
	}
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("OA database unavailable")
	}
	conn, err := db.DB()
	check(err)
	defer conn.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	check(tx.Error)
	defer tx.Rollback()
	schema := fmt.Sprintf("edition_flow_%d", time.Now().UnixNano())
	check(tx.Exec("CREATE SCHEMA " + schema).Error)
	check(tx.Exec("SET LOCAL search_path TO " + schema).Error)
	for _, n := range []int{1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 15, 19, 25, 27, 30, 34, 37} {
		names, err := filepath.Glob(fmt.Sprintf("../../migrations/%03d_*.sql", n))
		check(err)
		if len(names) != 1 {
			t.Fatal("unexpected migration", n)
		}
		b, err := os.ReadFile(names[0])
		check(err)
		check(tx.Exec(string(b)).Error)
	}
	gin.SetMode(gin.TestMode)
	deps := &shared.Deps{DB: tx, Cfg: cfg}
	org.NewModule(deps)
	access, err := rbac.NewModule(deps)
	check(err)
	bindDelivery(deps)
	r := gin.New()
	actor := &shared.AuthUser{ID: "user:admin", Name: "管理员", IsAdmin: true, DataScope: shared.ScopeAll}
	g := r.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	access.RegisterRoutes(g)
	workflow.NewModule(deps).RegisterRoutes(g)
	commerce.RegisterRoutes(g, deps)
	call := func(method, path, key, body string, want int) json.RawMessage {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", key)
		r.ServeHTTP(w, req)
		var res struct {
			Data    json.RawMessage
			Message string
		}
		check(json.Unmarshal(w.Body.Bytes(), &res))
		if w.Code != want {
			t.Fatalf("%s %s got %d, want %d (%s)", key, path, w.Code, want, res.Message)
		}
		return res.Data
	}
	ctx := context.Background()
	for _, tier := range []string{"basic", "elite", "pro", "enterprise"} {
		call("PUT", "/admin/rbac/edition", "", fmt.Sprintf(`{"editionId":%q}`, tier), 200)
		pmp := tier == "pro" || tier == "enterprise"
		if access.IsEnabled(ctx, "commerce.loan") || access.IsEnabled(ctx, "basics.channel") || access.IsEnabled(ctx, "consign.pmpDelivery") != pmp || access.IsEnabled(ctx, "integration.erpFinance") != (tier == "enterprise") {
			t.Fatal("incorrect gates", tier)
		}
		const body = `{"templateCode":"wf_sales_contract","title":"合同派发验收","amount":120.50,"formData":{"customerId":"crm:002082","items":[{"productName":"设备","qty":2,"unitPrice":60.25}]}}`
		if tier == "basic" {
			call("POST", "/workflows/instances", tier, body, 403)
			continue
		}
		var inst workflow.Instance
		check(json.Unmarshal(call("POST", "/workflows/instances", tier, body, 200), &inst))
		count := func(table, filter string, args ...any) int64 {
			t.Helper()
			var n int64
			check(tx.Table(table).Where(filter, args...).Count(&n).Error)
			return n
		}
		if inst.RelatedBizID == "" || count("del_pmp_orders", "contract_id=?", inst.RelatedBizID) != 0 {
			t.Fatal("premature dispatch", tier)
		}
		var task workflow.Task
		check(tx.Where("instance_id=? AND state='PENDING' AND task_type='APPROVE'", inst.ID).Take(&task).Error)
		path := "/workflows/tasks/" + task.ID + "/action"
		const finish = `{"action":"forceComplete","comment":"终审"}`
		if pmp {
			original := deps.DispatchDelivery
			deps.DispatchDelivery = func(tx *gorm.DB, id string) error {
				if err := original(tx, id); err != nil {
					return err
				}
				return fmt.Errorf("rollback after dispatch")
			}
			call("POST", path, tier+"-rollback", finish, 500)
			deps.DispatchDelivery = original
			if count("del_pmp_orders", "contract_id=?", inst.RelatedBizID) != 0 || count("wf_instances", "id=? AND status='RUNNING'", inst.ID) != 1 || count("int_erp_sync_outbox", "biz_id=?", inst.RelatedBizID) != 0 {
				t.Fatal("approval escaped rollback", tier)
			}
		}
		for range 2 {
			call("POST", path, tier+"-pass", finish, 200)
		}
		var want int64
		if pmp {
			want = 1
		}
		if count("del_pmp_orders", "contract_id=? AND order_type='DELIVERY' AND contract_amount=120.50", inst.RelatedBizID) != want || count("wf_writeback_events", "instance_id=?", inst.ID) != 1 {
			t.Fatal("dispatch count", tier)
		}
		if count("wf_event_outbox", "instance_id=? AND message_id=?", inst.ID, inst.ID) != 1 {
			t.Fatal("missing durable approval event", tier)
		}
		if tier == "enterprise" && count("int_erp_sync_outbox", "biz_id=? AND biz_type='sales'", inst.RelatedBizID) != 1 {
			t.Fatal("ERP job missing")
		}
	}
}
