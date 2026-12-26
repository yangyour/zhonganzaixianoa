package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/shared"
)

func TestTransitions(t *testing.T) {
	for _, tc := range []struct {
		move    func(string, string) (string, error)
		initial string
		target  map[string]string
	}{
		{TransitionInstance, "RUNNING", map[string]string{"approve": "APPROVED", "reject": "REJECTED", "withdraw": "WITHDRAWN", "cancel": "CANCELLED"}},
		{TransitionTask, "PENDING", map[string]string{"approve": "APPROVED", "reject": "REJECTED", "transfer": "TRANSFERRED", "cancel": "CANCELLED", "read": "READ"}},
	} {
		for event, want := range tc.target {
			next, err := tc.move(tc.initial, event)
			if err != nil || next != want {
				t.Fatalf("%s -> %s: %v", event, next, err)
			}
			for again := range tc.target {
				if after, err := tc.move(next, again); err == nil || after != next {
					t.Fatal("terminal transition", next, again)
				}
			}
		}
		if _, err := tc.move(tc.initial, "skip"); err == nil {
			t.Fatal("unknown event accepted")
		}
	}
}

func TestDelegationCycle(t *testing.T) {
	edge := func(a, b string) Delegation {
		return Delegation{DelegatorID: a, DelegateeID: b, Active: true, StartDate: time.Unix(0, 0), EndDate: time.Unix(100, 0)}
	}
	ab, bc, ca := edge("a", "b"), edge("b", "c"), edge("c", "a")
	if !createsCycle([]Delegation{ab}, edge("b", "a")) || !createsCycle([]Delegation{ab, bc}, ca) || !createsCycle(nil, edge("a", "a")) {
		t.Fatal("cycle missed")
	}
	ab.ScopeTemplates = []string{"wf_expense"}
	bc.ScopeTemplates = []string{"wf_kpi"}
	if createsCycle([]Delegation{ab, bc}, ca) {
		t.Fatal("unrelated templates")
	}
	bc.ScopeTemplates = nil
	ca.StartDate = time.Unix(110, 0)
	ca.EndDate = time.Unix(200, 0)
	if createsCycle([]Delegation{ab, bc}, ca) {
		t.Fatal("unrelated dates")
	}
}

// 使用应用账号的独立随机 schema，所有连接限定 search_path，绝不操作业务表。
func testDB(t *testing.T) *gorm.DB {
	t.Helper()
	cfg := config.Load()
	if cfg.PGPassword == "" {
		t.Skip("set PG_PASSWORD to run PostgreSQL integration tests")
	}
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected workflow test database")
	}
	schema := "wf_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	dsn := url.URL{Scheme: "postgres", User: url.UserPassword(cfg.PGUser, cfg.PGPassword), Host: cfg.PGHost + ":" + cfg.PGPort, Path: "/" + cfg.PGDatabase}
	dsn.RawQuery = url.Values{"sslmode": {cfg.PGSSLMode}, "search_path": {schema}, "TimeZone": {"Asia/Shanghai"}}.Encode()
	db, err := gorm.Open(postgres.Open(dsn.String()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	pool.SetMaxOpenConns(6)
	t.Cleanup(func() { pool.Close() })
	if err := db.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Exec("DROP SCHEMA " + schema + " CASCADE").Error; err != nil {
			t.Error(err)
		}
	})
	migration, err := os.ReadFile("../../../migrations/004_workflow_engine.sql")
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := db.Exec(string(migration)).Error; err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func assertCount(t *testing.T, db *gorm.DB, table, where string, want int64, args ...any) {
	t.Helper()
	var n int64
	if err := db.Table(table).Where(where, args...).Count(&n).Error; err != nil || n != want {
		t.Fatalf("%s %s: got %d want %d, %v", table, where, n, want, err)
	}
}

func TestWorkflow(t *testing.T) {
	db := testDB(t)
	gin.SetMode(gin.TestMode)
	deps := &shared.Deps{DB: db}
	m := NewModule(deps)
	s := m.service
	g := gin.New()
	m.RegisterRoutes(g.Group("/api/v1", func(c *gin.Context) {
		id := c.GetHeader("actor")
		if id != "" {
			c.Set(shared.ContextUserKey, &shared.AuthUser{ID: id, Name: id, IsAdmin: id == "admin"})
		}
	}))
	request := func(user, method, path, body string, status int) json.RawMessage {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, "/api/v1/workflows/"+path, strings.NewReader(body))
		r.Header.Set("actor", user)
		g.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s: %d want %d %s", path, w.Code, status, w.Body.String())
		}
		var envelope struct{ Data json.RawMessage }
		if err := json.Unmarshal(w.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		return envelope.Data
	}
	assertCount(t, db, "wf_templates", "true", 33)
	assertCount(t, db, "wf_instances", "true", 20)
	request("", "GET", "templates", "", 401)
	var catalog []Template
	if err := json.Unmarshal(request("admin", "GET", "templates", "", 200), &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog) != 33 {
		t.Fatal("unexpected catalog size", len(catalog))
	}
	for _, tpl := range catalog {
		if !strings.HasPrefix(tpl.Code, "wf_") || tpl.Category == "测试应用" {
			t.Fatalf("unexpected template: %s", tpl.Code)
		}
		if _, err := snapshot(tpl, Person{"wanghy", "王海洋"}); err != nil {
			t.Fatal(tpl.Code, err)
		}
	}
	for _, mode := range []string{"todo", "unread", "finished", "read", "mine", "query-instance", "query-task"} {
		data := request("admin", "GET", "tasks?mode="+mode+"&pageSize=2", "", 200)
		var inbox struct {
			TodoCount, UnreadCount int
			Items                  []item
		}
		if err := json.Unmarshal(data, &inbox); err != nil || inbox.TodoCount != 14 || inbox.UnreadCount != 4 || len(inbox.Items) > 2 {
			t.Fatalf("inbox %s: %s (%v)", mode, data, err)
		}
	}
	request("admin", "POST", "tasks/batch-read", `{"taskIds":["demo-KHXJ-202612-0061-cc","demo-XXFB-202612-0024-cc"]}`, 200)
	assertCount(t, db, "wf_tasks", "assignee_id='admin' AND is_read", 3)
	request("admin", "POST", "tasks/batch-approve", `{"taskIds":["demo-FYBX-202612-0412-3-admin","demo-JGSP-202612-0182-3-admin"]}`, 200)
	request("wanghy", "GET", "tasks?mode=query-instance&templateCode=wf_sales_contract", "", 200)
	request("wanghy", "GET", "tasks?mode=query-task", "", 200)
	request("wanghy", "GET", "instances/demo-XSHT-202612-0194", "", 404)
	request("admin", "GET", "instances/demo-XSHT-202612-0194", "", 200)
	ctx := context.Background()
	user := func(id string) *shared.AuthUser { return &shared.AuthUser{ID: id, Name: id} }
	start := func(code string) *Instance {
		t.Helper()
		i, err := s.start(ctx, user("wanghy"), StartRequest{TemplateCode: code, Title: "华南项目", Amount: "10.25"})
		if err != nil {
			t.Fatal(err)
		}
		return i
	}
	pending := func(i *Instance, actor string) Task {
		t.Helper()
		var task Task
		if err := db.Take(&task, "instance_id=? AND state='PENDING' AND assignee_id=?", i.ID, actor).Error; err != nil {
			t.Fatal(actor, err)
		}
		return task
	}
	act := func(task Task, action string) {
		t.Helper()
		if err := s.act(ctx, user(task.AssigneeID), []string{task.ID}, ActionRequest{Action: action}, ""); err != nil {
			t.Fatal(action, err)
		}
	}

	t.Run("HTTP", func(t *testing.T) {
		data := request("wanghy", "POST", "instances", `{"templateCode":"wf_expense","title":"报销","amount":25.01,"formData":{"items":[1,2]}}`, 200)
		var i Instance
		if err := json.Unmarshal(data, &i); err != nil {
			t.Fatal(err)
		}
		task := pending(&i, "admin")
		path := "tasks/" + task.ID + "/action"
		request("wanghy", "POST", path, `{"action":"approve"}`, 403)
		request("admin", "POST", path, `{"action":"urge"}`, 200)
		request("admin", "POST", path, `{"action":"addSign","targetUserId":"lijh","targetUserName":"李嘉豪"}`, 200)
		act(pending(&i, "lijh"), "approve")
		request("admin", "POST", path, `{"action":"transfer","targetId":"wusq","targetName":"吴思琪"}`, 200)
		act(pending(&i, "wusq"), "withdraw")
		assertCount(t, db, "wf_instances", "id=? AND status='WITHDRAWN'", 1, i.ID)
	})
	t.Run("atomic batch", func(t *testing.T) {
		i := start("wf_sales_contract")
		first, second := pending(i, "admin"), pending(i, "wusq")
		ids := []string{first.ID, second.ID}
		err := s.act(ctx, user("wusq"), ids, ActionRequest{Action: "approve"}, "batch")
		if !errors.Is(err, errForbidden) {
			t.Fatal(err)
		}
		assertCount(t, db, "wf_tasks", "instance_id=? AND state='PENDING'", 2, i.ID)
		assertCount(t, db, "wf_approval_logs", "instance_id=? AND action='approve'", 0, i.ID)
	})
	t.Run("reject", func(t *testing.T) {
		i := start("wf_sales_contract")
		act(pending(i, "admin"), "reject")
		assertCount(t, db, "wf_instances", "id=? AND status='REJECTED'", 1, i.ID)
		assertCount(t, db, "wf_tasks", "instance_id=? AND state='CANCELLED'", 1, i.ID)
		assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, i.ID)
	})
	t.Run("approval and concurrent replay", func(t *testing.T) {
		i := start("wf_sales_contract")
		act(pending(i, "admin"), "approve")
		assertCount(t, db, "wf_tasks", "instance_id=? AND node_index=3", 0, i.ID)
		act(pending(i, "wusq"), "approve")
		act(pending(i, "chenzy"), "approve")
		assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC'", 2, i.ID)
		task := pending(i, "wusq")
		var wg sync.WaitGroup
		gate := make(chan struct{})
		for range 12 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-gate
				if err := s.act(ctx, user("wusq"), []string{task.ID}, ActionRequest{Action: "approve", Version: 1}, "once"); err != nil {
					t.Error(err)
				}
			}()
		}
		close(gate)
		wg.Wait()
		assertCount(t, db, "wf_instances", "id=? AND status='APPROVED'", 1, i.ID)
		assertCount(t, db, "wf_approval_logs", "task_id=?", 1, task.ID)
		assertCount(t, db, "wf_writeback_events", "instance_id=?", 1, i.ID)
		if err := s.act(ctx, user("wusq"), []string{task.ID}, ActionRequest{Action: "reject"}, "once"); !errors.Is(err, errConflict) {
			t.Fatal("key reused", err)
		}
		act(pending(i, "lijh"), "read")
		if err := db.Exec("DELETE FROM wf_approval_logs WHERE task_id=?", task.ID).Error; err == nil {
			t.Fatal("mutable history")
		}
	})
	t.Run("delegation", func(t *testing.T) {
		rule := func(to string) string {
			return fmt.Sprintf(`{"delegateeId":"%s","delegateeName":"代理人","startDate":"2020-01-01","endDate":"2099-12-31","scopeTemplates":["wf_expense"]}`, to)
		}
		var d Delegation
		if err := json.Unmarshal(request("admin", "POST", "delegations", rule("lijh"), 200), &d); err != nil {
			t.Fatal(err)
		}
		request("lijh", "POST", "delegations", rule("admin"), 400)
		request("lijh", "GET", "delegations", "", 200)
		i := start("wf_expense")
		task := pending(i, "lijh")
		if task.DelegatedFrom != "admin" {
			t.Fatal("delegation missing")
		}
		act(task, "approve")
		j := start("wf_expense")
		other := pending(j, "lijh")
		request("admin", "DELETE", "delegations/"+d.ID, "", 200)
		request("lijh", "POST", "tasks/"+other.ID+"/action", `{"action":"approve"}`, 403)
		request("admin", "POST", "tasks/"+other.ID+"/action", `{"action":"approve"}`, 200)
	})

	t.Run("different keys and feature bypass", func(t *testing.T) {
		deps.Features = disabled{}
		defer func() { deps.Features = nil }()
		i := start("wf_expense")
		act(pending(i, "admin"), "approve")
		task := pending(i, "chenzy")
		results := make(chan error, 8)
		for range cap(results) {
			go func() {
				results <- s.act(ctx, user("chenzy"), []string{task.ID}, ActionRequest{Action: "approve"}, uuid.NewString())
			}()
		}
		successes := 0
		for range cap(results) {
			err := <-results
			if err == nil {
				successes++
			} else if !errors.Is(err, errConflict) {
				t.Error(err)
			}
		}
		if successes != 1 {
			t.Fatal("unexpected successes", successes)
		}
		assertCount(t, db, "wf_writeback_events", "instance_id=? AND payload->'operations'='[]'::jsonb", 1, i.ID)
		assertCount(t, db, "wf_approval_logs", "task_id=?", 1, task.ID)
	})
	t.Run("writeback rollback", func(t *testing.T) {
		i := start("wf_expense")
		act(pending(i, "admin"), "approve")
		task := pending(i, "chenzy")
		// 故意制造唯一约束冲突，终审、日志和任务必须一起回滚。
		if err := db.Exec("INSERT INTO wf_writeback_events(instance_id,payload) VALUES (?, '{}')", i.ID).Error; err != nil {
			t.Fatal(err)
		}
		if err := s.act(ctx, user("chenzy"), []string{task.ID}, ActionRequest{Action: "approve"}, "rollback"); err == nil {
			t.Fatal("expected writeback conflict")
		}
		assertCount(t, db, "wf_instances", "id=? AND status='RUNNING'", 1, i.ID)
		assertCount(t, db, "wf_tasks", "id=? AND state='PENDING' AND version=1", 1, task.ID)
		assertCount(t, db, "wf_approval_logs", "task_id=?", 0, task.ID)
	})
	t.Run("Redis lock and fallback", func(t *testing.T) {
		cfg := config.Load()
		if cfg.RedisKeyPrefix != "zhonganoa:" || cfg.RedisDB != 6 || cfg.RedisPassword == "" {
			t.Skip("OA Redis not configured")
		}
		client, err := infra.ConnectRedis(cfg)
		if err != nil {
			t.Fatal(err)
		}
		deps.Cfg = cfg
		deps.Redis = client
		defer func() { deps.Redis = nil; client.Close() }()
		i := start("wf_expense")
		task := pending(i, "admin")
		unlock, err := s.lock(ctx, task.ID)
		if err != nil {
			t.Fatal(err)
		}
		defer unlock()
		if err := s.act(ctx, user("admin"), []string{task.ID}, ActionRequest{Action: "approve"}, ""); !errors.Is(err, errConflict) {
			t.Fatal("lock ineffective", err)
		}
		unlock()
		act(task, "approve")
		if client.Exists(ctx, deps.RedisKey("wf_lock:"+task.ID)).Val() != 0 {
			t.Fatal("lock leaked")
		}
		if err := client.Close(); err != nil {
			t.Fatal(err)
		}
		act(pending(i, "chenzy"), "approve")
		assertCount(t, db, "wf_writeback_events", "instance_id=?", 1, i.ID)
	})
}

type disabled struct{ shared.FeatureChecker }

func (disabled) IsEnabled(context.Context, string) bool { return false }
