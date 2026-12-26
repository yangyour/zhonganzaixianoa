package hrai

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/shared"
)

type erpLoopback struct{ host string }

func (l erpLoopback) RoundTrip(req *http.Request) (*http.Response, error) {
	q := req.Clone(req.Context())
	q.URL.Scheme, q.URL.Host = "http", l.host
	return http.DefaultTransport.RoundTrip(q)
}

func TestERPConfiguredGateways(t *testing.T) {
	if os.Getenv("HRAI_TEST_PG") != "1" {
		t.Skip("requires isolated PostgreSQL schema")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected test target")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal("database unavailable")
	}
	pool, _ := db.DB()
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	defer tx.Rollback()
	exec := func(sql string, args ...any) {
		t.Helper()
		if e := tx.Exec(sql, args...).Error; e != nil {
			t.Fatal(e)
		}
	}
	schema := "erp_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	exec("CREATE SCHEMA " + schema + ";SET LOCAL search_path TO " + schema)
	for _, file := range []string{"001_auth_sessions", "003_org_dict_audit", "010_commerce_contracts_finance", "015_hr_ai_erp", "025_commerce_fulfillment", "026_external_configs", "037_hrai_purchase_finance", "040_external_service_types"} {
		raw, e := os.ReadFile("../../../migrations/" + file + ".sql")
		if e != nil {
			t.Fatal(e)
		}
		exec(string(raw))
	}
	t.Setenv("OA_LEGACY_DIR", "../../../../docs/legacy-raw-data")
	t.Setenv("OA_OAUTH_KEY", uuid.NewString())
	t.Setenv("FINANCE_WEBHOOK_SECRET", uuid.NewString())
	t.Setenv("ERP_API_URL", "")
	gin.SetMode(gin.TestMode)
	d := &shared.Deps{DB: tx, Features: featureFlags{erpFeature: true}}
	admin := gin.New()
	admin.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:admin", IsAdmin: true}) })
	if err = org.NewModule(d).RegisterRoutes(admin.Group("")); err != nil {
		t.Fatal(err)
	}
	admin.POST("/receipt", FinanceWebhook(d))
	signing, finance := uuid.NewString(), uuid.NewString()
	post := func(path, body, secret string, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest("POST", path, strings.NewReader(body))
		req.Header.Set("X-Signature", hex.EncodeToString(signature(secret, []byte(body))))
		admin.ServeHTTP(w, req)
		if w.Code != want || strings.Contains(w.Body.String(), signing) || strings.Contains(w.Body.String(), finance) {
			t.Fatalf("%s got %d want %d or leaked secret", path, w.Code, want)
		}
	}
	for code, kind := range map[string]string{"erp": "ERP 订单", "finance": "财税同步"} {
		secret := signing
		if code == "finance" {
			secret = finance
		}
		body, _ := json.Marshal(gin.H{"code": code, "name": kind, "serviceType": kind, "authType": "HMAC-SHA256", "provider": "隔离对端", "enabled": true, "endpoint": "https://service.invalid/" + code, "apiSecretPlain": secret})
		post("/admin/system/external-configs", string(body), "", 200)
	}
	exec("UPDATE com_sales_contracts SET status='已审批' WHERE id='sc10-1'")
	exec("UPDATE com_purchase_orders SET status='待入库' WHERE id='po10-3'")
	var calls atomic.Int32
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, e := io.ReadAll(r.Body)
		var row struct{ BizID string }
		if e != nil || json.Unmarshal(raw, &row) != nil || r.URL.Path != "/erp" || r.Header.Get("Idempotency-Key") == "" || r.Header.Get("X-Signature") != hex.EncodeToString(signature(signing, raw)) {
			t.Error("bad ERP request")
		}
		if calls.Add(1) <= 2 {
			fmt.Fprint(w, `{"success":false}`)
			return
		}
		fmt.Fprintf(w, `{"success":true,"bizId":%q}`, row.BizID)
	}))
	defer peer.Close()
	old := erpTransport
	erpTransport = erpLoopback{peer.Listener.Addr().String()}
	defer func() { erpTransport = old }()
	poll := func(want int32) {
		t.Helper()
		(module{d}).dispatch(context.Background(), "")
		if calls.Load() != want {
			t.Fatalf("ERP calls %d want %d", calls.Load(), want)
		}
	}
	poll(2)
	poll(2)
	exec("UPDATE int_erp_sync_outbox SET next_retry_at=now() WHERE status='failed' AND retry_count=1")
	exec("UPDATE sys_external_configs SET enabled=false")
	poll(2)
	receipt := `{"contractId":"sc10-1","receivedAmount":80.03,"invoicedAmount":52.08}`
	post("/receipt", receipt, finance, 401)
	exec("UPDATE sys_external_configs SET enabled=true")
	poll(4)
	poll(4)
	post("/receipt", receipt, os.Getenv("FINANCE_WEBHOOK_SECRET"), 401)
	post("/receipt", receipt, finance, 200)
	post("/receipt", receipt, finance, 200)
	post("/receipt", `{"purchaseOrderId":"po10-3","paidAmount":51.37,"invoicedAmount":44.91}`, finance, 200)
	var ok bool
	if err = tx.Raw(`SELECT (SELECT erp_synced AND finance_synced AND received_amount=80.03 AND invoiced_amount=52.08 FROM com_sales_contracts WHERE id='sc10-1')
 AND (SELECT erp_synced AND finance_synced AND paid_amount=51.37 AND invoiced_amount=44.91 FROM com_purchase_orders WHERE id='po10-3')`).Row().Scan(&ok); err != nil || !ok {
		t.Fatal("order or receipt not applied", err)
	}

	// 全额核销只结束已完成交付、处于核销阶段的合同。
	post("/receipt", `{"contractId":"sc10-1","receivedAmount":186000}`, finance, 200)
	exec("UPDATE com_sales_contracts SET erp_synced=true WHERE id='sc10-6'")
	post("/receipt", `{"contractId":"sc10-6","receivedAmount":328000}`, finance, 200)
	post("/receipt", `{"contractId":"sc10-6","receivedAmount":128000}`, finance, 200)
	if err = tx.Raw(`SELECT (SELECT status<>'已完成' AND received_amount=186000 FROM com_sales_contracts WHERE id='sc10-1')
 AND (SELECT status='已完成' AND fulfillment_node='已完成' AND progress_pct=100 AND received_amount=328000 FROM com_sales_contracts WHERE id='sc10-6')`).Row().Scan(&ok); err != nil || !ok {
		t.Fatal("unexpected fulfillment progress", err)
	}
}
