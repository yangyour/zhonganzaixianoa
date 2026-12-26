package delivery

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func TestComputeDeliveryGrade(t *testing.T) {
	for _, tc := range []struct {
		amount float64
		iron   bool
		want   string
	}{
		{0, false, "标准"}, {499999.99, false, "标准"}, {0, true, "A"}, {500000, false, "A"},
		{999999.99, false, "A"}, {1000000, false, "S"}, {1999999.99, true, "S"}, {2000000, true, "SS"}, {2000000, false, "SS"},
	} {
		if got := ComputeDeliveryGrade(tc.amount, tc.iron); got != tc.want {
			t.Errorf("amount=%.2f iron=%t: %s, want %s", tc.amount, tc.iron, got, tc.want)
		}
	}
}

func TestKCP(t *testing.T) {
	for _, tc := range []struct{ from, to, gate string }{
		{"启动", "执行", "kcp1"}, {"执行", "收尾", "kcp2"}, {"收尾", "复核", "kcp3"}, {"评价", "完成", "kcp4"},
	} {
		t.Run(tc.gate, func(t *testing.T) {
			for _, project := range []struct {
				grade          string
				iron, priority bool
			}{
				{"标准", false, false}, {"标准", true, true}, {"A", false, true}, {"S", false, true}, {"SS", false, true},
			} {
				o := newOrder(OrderInput{OrderType: "DELIVERY"}, &shared.AuthUser{})
				o.PMPStage, o.GradeLevel, o.IsIronTriangle = tc.from, project.grade, project.iron
				for k := range o.Checklist {
					o.Checklist[k] = true
				}
				for _, enabled := range []bool{true, false} {
					for _, passed := range []bool{false, true} {
						o.KCPGates[tc.gate] = passed
						next, err := o.nextStage(enabled)
						if enabled && project.priority && !passed {
							if err == nil || !strings.Contains(err.Error(), strings.ToUpper(tc.gate)) || next != "" {
								t.Fatalf("%+v: expected %s, got %q %v", project, tc.gate, next, err)
							}
						} else if err != nil || next != tc.to {
							t.Fatalf("%+v enabled=%t passed=%t: %q %v", project, enabled, passed, next, err)
						}
					}
				}
			}
		})
	}
}

func TestPMPChecklist(t *testing.T) {
	for typ, size := range map[string]int{"DELIVERY": 14, "POC_TEST": 10} {
		o := newOrder(OrderInput{OrderType: typ}, &shared.AuthUser{})
		if len(o.Checklist) != size {
			t.Fatalf("%s: %d checks", typ, len(o.Checklist))
		}
		for _, want := range []string{"执行", "收尾", "复核", "推送", "评价", "完成"} {
			for _, key := range required[typ][o.PMPStage] {
				delete(o.Checklist, key)
				if _, err := o.nextStage(false); err == nil {
					t.Fatalf("missing %s passed", key)
				}
				o.Checklist[key] = true
			}
			next, err := o.nextStage(false)
			if err != nil || next != want {
				t.Fatalf("%s: got %s, %v", typ, next, err)
			}
			o.PMPStage = next
		}
		if _, err := o.nextStage(false); err == nil {
			t.Fatal("advanced beyond completion")
		}
	}
}

func TestCloseoutRisk(t *testing.T) {
	o := newOrder(OrderInput{OrderType: "POC_TEST"}, &shared.AuthUser{})
	o.PMPStage = "执行"
	for k := range o.Checklist {
		o.Checklist[k] = true
	}
	for _, tc := range []struct {
		level, plan       string
		resolved, blocked bool
	}{
		{"高风险", "", false, true}, {"阻塞风险", " \t\n", false, true}, {"高风险", "切回原链路", false, false},
		{"阻塞风险", "", true, false}, {"高风险", "", true, false}, {"中风险", "", false, false},
	} {
		o.Risks = []risk{{RiskLevel: "高风险", Resolved: true}, {RiskLevel: tc.level, MitigationPlan: tc.plan, Resolved: tc.resolved}}
		next, err := o.nextStage(false)
		if (err != nil) != tc.blocked || (!tc.blocked && next != "收尾") {
			t.Errorf("%+v: %q %v", tc, next, err)
		}
	}
}

func TestAverage(t *testing.T) {
	for _, tc := range []struct {
		scores Ratings
		want   float64
	}{
		{Ratings{1, 1, 1, 1, 1, ""}, 1}, {Ratings{4, 5, 3, 5, 5, ""}, 4.4}, {Ratings{5, 5, 5, 4, 5, ""}, 4.8}, {Ratings{5, 5, 5, 5, 5, ""}, 5},
	} {
		if got := tc.scores.average(); got != tc.want {
			t.Errorf("%+v: %v, want %v", tc.scores, got, tc.want)
		}
	}
}

type testFeatures struct {
	shared.FeatureChecker
	iron bool
}

func (f *testFeatures) IsEnabled(_ context.Context, key string) bool {
	return key == "consign.pmpDelivery" || key == "sales.ironTriangle" && f.iron
}

type testPermissions struct{ rbac.Module }

func (*testPermissions) MaskAmount(*shared.AuthUser, float64) any { return "***" }

// 显式开启实库测试。仅在当前事务的临时命名空间建表，结束时全部回滚。
func TestPostgresRoutes(t *testing.T) {
	if os.Getenv("DELIVERY_TEST_POSTGRES") != "1" {
		t.Skip("set DELIVERY_TEST_POSTGRES=1 for PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected test database")
	}
	dsn := url.URL{Scheme: "postgres", Host: cfg.PGHost + ":" + cfg.PGPort, Path: "/" + cfg.PGDatabase, User: url.UserPassword(cfg.PGUser, cfg.PGPassword), RawQuery: "sslmode=" + cfg.PGSSLMode}
	db, err := gorm.Open(postgres.Open(dsn.String()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx := db.Begin()
	defer tx.Rollback()
	if err := tx.Exec("SET LOCAL search_path = pg_temp").Error; err != nil {
		t.Fatal(err)
	}
	migration, err := os.ReadFile("../../../migrations/011_consign_pmp_delivery.sql")
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := tx.Exec(string(migration)).Error; err != nil {
			t.Fatal(err)
		}
	}
	var seeds []order
	if err := tx.Order("order_type").Find(&seeds).Error; err != nil || len(seeds) != 2 {
		t.Fatalf("seeds: %d, %v", len(seeds), err)
	}
	for _, o := range seeds {
		template := newOrder(o.OrderInput, &shared.AuthUser{})
		if len(o.Checklist) != len(template.Checklist) || o.GradeLevel != template.GradeLevel {
			t.Fatalf("bad seed %s", o.ID)
		}
		for k := range template.Checklist {
			if _, ok := o.Checklist[k]; !ok {
				t.Fatalf("%s missing %s", o.ID, k)
			}
		}
	}
	features := &testFeatures{iron: true}
	u := &shared.AuthUser{ID: "test-owner", DeptID: "dept", DataScope: shared.ScopeBusinessRelated}
	router := gin.New()
	router.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(router.Group("/delivery-test"), &shared.Deps{DB: tx, Features: features, Perm: &testPermissions{}})
	call := func(method, path, body string, status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/delivery-test/delivery"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		var out struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return string(out.Data)
	}
	if call("GET", "/orders", "", 200) != "[]" {
		t.Fatal("unexpected seed access")
	}
	for _, typ := range []string{"DELIVERY", "POC_TEST"} {
		features.iron = typ == "DELIVERY"
		raw := call("POST", "/orders", fmt.Sprintf(`{"orderType":%q,"customerId":"test","customerName":"客户","serviceProviderType":"我司服务","contractAmount":1000000,"gradeLevel":"标准","ownerId":"evil","pmpStage":"完成","collaborators":["partner"]}`, typ), 200)
		var created struct{ ID, GradeLevel, OwnerID, PMPStage, ContractAmount string }
		if err := json.Unmarshal([]byte(raw), &created); err != nil || created.ID == "" || created.GradeLevel != "S" || created.OwnerID != u.ID || created.PMPStage != "启动" || created.ContractAmount != "***" {
			t.Fatalf("create: %s %v", raw, err)
		}
		base := "/orders/" + created.ID
		post := func(path, body string, status int) string { t.Helper(); return call("POST", base+path, body, status) }
		call("PUT", base+"/assign", `{"techLeadId":"tech","techLeadName":"工程师"}`, 200)
		u.ID = "other"
		post("/advance", "", 404)
		if call("GET", "/analytics", "", 200) != "[]" {
			t.Fatal("analytics leaked")
		}
		for _, id := range []string{"partner", "tech"} {
			u.ID = id
			if !strings.Contains(call("GET", "/orders?type="+typ, "", 200), created.ID) {
				t.Fatalf("missing access for %s", id)
			}
		}
		u.ID = "test-owner"
		post("/notify-stakeholders", `{"stakeholders":[{"name":"项目经理","email":"test@example.invalid"}]}`, 503)
		post("/checklist", `{"key":"unknown","checked":true}`, 400)
		for i, stage := range stages[:len(stages)-1] {
			if len(required[typ][stage]) > 0 {
				post("/advance", "", 400)
			}
			for _, key := range required[typ][stage] {
				post("/checklist", fmt.Sprintf(`{"key":%q,"checked":true}`, key), 200)
			}
			next := stages[i+1]
			if gate := gateBefore[next]; features.iron && gate != "" {
				post("/advance", "", 400)
				post("/kcp", fmt.Sprintf(`{"key":%q,"passed":true}`, gate), 200)
			}
			if stage == "执行" {
				var r risk
				result := post("/risks", `{"riskLevel":"阻塞风险","description":"割接窗口尚未确认"}`, 200)
				if err := json.Unmarshal([]byte(result), &r); err != nil || r.ID == "" {
					t.Fatal(result)
				}
				post("/advance", "", 400)
				post("/risks", fmt.Sprintf(`{"riskId":%q,"mitigationPlan":"保留原链路"}`, r.ID), 200)
			}
			if stage == "评价" {
				post("/reviews", `{"timeliness":6}`, 400)
				body := `{"timeliness":5,"recommendation":5,"problemSolving":4,"expertise":5,"attitude":5,"avgScore":1}`
				if !strings.Contains(post("/reviews", body, 200), `"avgScore":4.8`) {
					t.Fatal("invalid average")
				}
				post("/reviews", body, 400)
			}
			if !strings.Contains(post("/advance", "", 200), next) {
				t.Fatalf("expected %s", next)
			}
		}
		post("/advance", "", 400)
		result := call("GET", "/orders?type="+typ, "", 200)
		if !strings.Contains(result, `"status":"failed"`) || !strings.Contains(result, `"avgScore":4.8`) {
			t.Fatal(result)
		}
		stats := call("GET", "/analytics?type="+typ, "", 200)
		if !strings.Contains(stats, `"completed":1`) || !strings.Contains(stats, `"avgScore":4.8`) || !strings.Contains(stats, `"activeRisks":1`) {
			t.Fatal(stats)
		}
	}
}

// 只使用随机测试队列，不向业务邮件队列投递。
func TestRabbitMQKickoff(t *testing.T) {
	if os.Getenv("DELIVERY_TEST_RABBITMQ") != "1" {
		t.Skip("set DELIVERY_TEST_RABBITMQ=1 for RabbitMQ")
	}
	cfg := config.Load()
	if cfg.RabbitMQVHost != "/zhonganoa" {
		t.Fatal("unexpected vhost")
	}
	conn, err := infra.ConnectRabbitMQ(cfg)
	if err != nil {
		t.Fatal("RabbitMQ connection failed")
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		t.Fatal(err)
	}
	defer ch.Close()
	id := uuid.NewString()
	queue := "zhonganoa.delivery.test." + id
	defer func() {
		if _, err := ch.QueueDelete(queue, false, false, false); err != nil {
			t.Error(err)
		}
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	rows := []stakeholder{{OrderID: "test", BatchID: id, Recipient: Recipient{Name: "测试", Email: "test@example.invalid"}}}
	if err := publishKickoff(ctx, conn, queue, rows); err != nil {
		t.Fatal(err)
	}
	msg, ok, err := ch.Get(queue, true)
	if err != nil || !ok || msg.MessageId != id || !strings.Contains(string(msg.Body), "test@example.invalid") {
		t.Fatalf("notification not received: ok=%t err=%v", ok, err)
	}
}
