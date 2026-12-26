package hrai

import (
	"context"
	"crypto/hmac"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

// 使用实际审批节点，禁用工作流消息发布。业务单据、审批记录和订单全部在外层事务回滚。
func testOrderApproval(t *testing.T, d *shared.Deps) {
	t.Helper()
	db := d.DB
	exec := func(sql string, args ...any) {
		t.Helper()
		if err := db.Exec(sql, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	check := func(sql string, args ...any) {
		t.Helper()
		var ok bool
		if err := db.Raw("SELECT "+sql, args...).Row().Scan(&ok); err != nil || !ok {
			t.Fatal(sql, err)
		}
	}
	exec("SAVEPOINT approvals")
	defer exec("ROLLBACK TO SAVEPOINT approvals")
	flags := featureFlags{"commerce.salesContract": true, "commerce.purchase": true}
	deps := &shared.Deps{DB: db, Features: flags}
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:admin", IsAdmin: true, Name: "测试审批"})
	})
	workflow.NewModule(deps).RegisterRoutes(r.Group(""))
	applicant := &shared.AuthUser{ID: "user:wanghy", Name: "测试申请"}
	exec("UPDATE com_purchase_orders SET status='待审批',total_amount=100 WHERE id='po10-3'")
	for _, tc := range []struct {
		kind, template, docType, id, table, amount string
		steps                                      int
	}{
		{"sales", "wf_sales_contract", "salesContract", "sc10-1", "com_sales_contracts", "186000", 4},
		{"purchase", "wf_purchase_contract", "purchaseContract", "po10-3", "com_purchase_orders", "100", 2},
	} {
		inst, err := workflow.StartInTx(db, deps, applicant, workflow.StartRequest{TemplateCode: tc.template, Title: "订单审批测试", RelatedBizType: tc.docType, RelatedBizID: tc.id, Amount: json.Number(tc.amount)})
		if err != nil {
			t.Fatal(err)
		}
		for step := 1; step <= tc.steps; step++ {
			var task string
			if err := db.Raw("SELECT id FROM wf_tasks WHERE instance_id=? AND task_type='APPROVE' AND state='PENDING' ORDER BY id LIMIT 1", inst.ID).Row().Scan(&task); err != nil {
				t.Fatal(err)
			}
			approve := func(want int) {
				t.Helper()
				req := httptest.NewRequest("POST", "/workflows/tasks/"+task+"/action", strings.NewReader(`{"action":"approve"}`))
				w := httptest.NewRecorder()
				r.ServeHTTP(w, req)
				if w.Code != want {
					t.Fatalf("%s step %d: status %d want %d", tc.kind, step, w.Code, want)
				}
			}
			check("NOT EXISTS(SELECT FROM int_erp_sync_outbox WHERE biz_id=?)", tc.id)
			if step == tc.steps {
				exec("ALTER TABLE wf_writeback_events ADD CONSTRAINT reject_event CHECK(false) NOT VALID")
				approve(500)
				check("NOT EXISTS(SELECT FROM int_erp_sync_outbox WHERE biz_id=?) AND (SELECT status='待审批' FROM "+tc.table+" WHERE id=?)", tc.id, tc.id)
				exec("ALTER TABLE wf_writeback_events DROP CONSTRAINT reject_event")
			}
			approve(200)
		}
		check("(SELECT count(*)=1 FROM int_erp_sync_outbox WHERE biz_type=? AND biz_id=? AND status='pending' AND payload_json->>'bizId'=? AND (payload_json->>'totalAmount')::numeric=?::numeric) AND (SELECT count(*)=1 FROM wf_writeback_events WHERE instance_id=?)", tc.kind, tc.id, tc.id, tc.amount, inst.ID)
	}
	testOrderRecovery(t, deps, exec, check)
}

func testOrderRecovery(t *testing.T, d *shared.Deps, exec, check func(string, ...any)) {
	t.Helper()
	var calls atomic.Int32
	expected := map[string]string{}
	for _, id := range []string{"sc10-1", "po10-3"} {
		var key string
		if err := d.DB.Raw("SELECT id FROM int_erp_sync_outbox WHERE biz_id=?", id).Row().Scan(&key); err != nil {
			t.Fatal(err)
		}
		expected[id] = key
	}
	secret := uuid.NewString()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		sig, e := hex.DecodeString(r.Header.Get("X-Signature"))
		var order struct{ BizID string }
		if err != nil || e != nil || !hmac.Equal(sig, signature(secret, body)) || json.Unmarshal(body, &order) != nil || expected[order.BizID] == "" || r.Header.Get("Idempotency-Key") != expected[order.BizID] {
			t.Error("invalid order signature or idempotency key")
		}
		if calls.Add(1) <= 2 {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	}))
	defer server.Close()
	t.Setenv("ERP_API_URL", server.URL)
	t.Setenv("ERP_SIGNING_SECRET", secret)
	// 模拟重建消费者，完全从持久化的到期记录恢复，不依赖之前的进程状态或队列。
	poll := func(want int32) {
		t.Helper()
		worker := module{&shared.Deps{DB: d.DB, Features: d.Features}}
		worker.dispatch(context.Background(), "")
		if calls.Load() != want {
			t.Fatalf("requests %d, want %d", calls.Load(), want)
		}
	}
	poll(0)
	d.Features.(featureFlags)[erpFeature] = true
	poll(2)
	check("(SELECT count(*)=2 FROM int_erp_sync_outbox WHERE status='failed' AND retry_count=1 AND next_retry_at=now()+interval '15 seconds')")
	poll(2)
	exec("UPDATE int_erp_sync_outbox SET next_retry_at=now()")
	// 对端已成功但本地提交前中断，重试必须沿用同一幂等键。
	exec("SAVEPOINT accepted")
	poll(4)
	exec("ROLLBACK TO SAVEPOINT accepted")
	poll(6)
	poll(6)
	check("(SELECT count(*)=2 FROM int_erp_sync_outbox WHERE status='sent') AND (SELECT erp_synced FROM com_sales_contracts WHERE id='sc10-1') AND (SELECT erp_synced FROM com_purchase_orders WHERE id='po10-3')")
}

func testSignedCallbacks(t *testing.T, d *shared.Deps) {
	t.Helper()
	flags := featureFlags{erpFeature: true}
	deps := &shared.Deps{DB: d.DB, Features: flags}
	r := gin.New()
	public := r.Group("/api/v1")
	authed := public.Group("", func(c *gin.Context) { c.AbortWithStatus(http.StatusUnauthorized) })
	RegisterRoutesWithWebhook(authed, public, deps)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/integrations/erp/outbox", nil))
	if w.Code != 401 {
		t.Fatal("outbox must still require login")
	}
	secret := uuid.NewString()
	t.Setenv("FINANCE_WEBHOOK_SECRET", secret)
	post := func(body string, want int) {
		t.Helper()
		req := httptest.NewRequest("POST", "/api/v1/integrations/finance/webhook", strings.NewReader(body))
		signed := body
		if want == 401 {
			signed += " "
		}
		req.Header.Set("X-Signature", "sha256="+hex.EncodeToString(signature(secret, []byte(signed))))
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("callback status %d want %d", w.Code, want)
		}
	}
	po := `{"contractId":"sc10-3","purchaseOrderId":"po10-3","paidAmount":128.03,"invoicedAmount":100.01}`
	post(po, 401)
	flags[erpFeature] = false
	post(po, 403)
	flags[erpFeature] = true
	post(`{"contractId":"sc10-1","receivedAmount":10}`, 409)
	post(`{"contractId":"sc10-2","paidAmount":10}`, 400)
	post(`{"contractId":"sc10-2","receivedAmount":0.005}`, 400)
	post(`{"contractId":"sc10-2","receivedAmount":-1}`, 400)
	post(`{"purchaseOrderId":"po10-3","receivedAmount":10}`, 400)
	post(`{"purchaseOrderId":"po10-3","contractId":"sc10-2","paidAmount":100}`, 404)
	post(`{"purchaseOrderId":"po10-3","invoicedAmount":9000000,"paidAmount":10}`, 400)
	check := func(condition string) {
		t.Helper()
		var ok bool
		if err := d.DB.Raw("SELECT " + condition).Row().Scan(&ok); err != nil || !ok {
			t.Fatal("callback state", condition, err)
		}
	}
	check("(SELECT NOT finance_synced AND paid_amount=0 AND invoiced_amount=0 FROM com_purchase_orders WHERE id='po10-3')")
	post(po, 200)
	post(po, 200)
	post(`{"purchaseOrderId":"po10-3","paidAmount":10,"invoicedAmount":123.45}`, 200)
	post(`{"contractId":"sc10-3","receivedAmount":65.02,"invoicedAmount":89.99}`, 200)
	post(`{"contractId":"sc10-3","receivedAmount":42.06,"invoicedAmount":89.99}`, 200)
	check("(SELECT finance_synced AND paid_amount=128.03 AND invoiced_amount=123.45 FROM com_purchase_orders WHERE id='po10-3')")
	check("(SELECT finance_synced AND received_amount=65.02 AND invoiced_amount=89.99 FROM com_sales_contracts WHERE id='sc10-3')")
}
