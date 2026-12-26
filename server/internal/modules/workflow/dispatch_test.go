package workflow

import (
	"context"
	"errors"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"

	"zhonganoa-server/internal/shared"
)

func TestActionReplayAndNotifications(t *testing.T) {
	db := testDB(t)
	s := NewModule(&shared.Deps{DB: db}).service
	ctx := context.Background()
	owner := &shared.AuthUser{ID: "wanghy"}
	actor := &shared.AuthUser{ID: "admin"}
	i, err := s.start(ctx, owner, StartRequest{TemplateCode: "wf_expense", Title: "回归"})
	if err != nil {
		t.Fatal(err)
	}
	var task Task
	if err := db.Where("instance_id=?", i.ID).Take(&task).Error; err != nil {
		t.Fatal(err)
	}
	replay := func(u *shared.AuthUser, id string, r ActionRequest) {
		t.Helper()
		for range 2 {
			if err := s.act(ctx, u, []string{id}, r, r.Action); err != nil {
				t.Fatal(r.Action, err)
			}
		}
		assertCount(t, db, "wf_approval_logs", "instance_id=? AND action=?", 1, i.ID, r.Action)
		r.Comment = "changed"
		if err := s.act(ctx, u, []string{id}, r, r.Action); !errors.Is(err, errConflict) {
			t.Fatal("unexpected replay", r.Action, err)
		}
	}
	replay(owner, i.ID, ActionRequest{Action: "urge", Version: 1})
	replay(actor, task.ID, ActionRequest{Action: "add_sign", TargetID: "lijh", Version: 2})
	replay(actor, task.ID, ActionRequest{Action: "transfer", TargetID: "wusq", Version: 3})
	replay(owner, i.ID, ActionRequest{Action: "forward_read", TargetID: "chenzy"})
	assertCount(t, db, "wf_tasks", "instance_id=? AND state='PENDING' AND task_type='APPROVE'", 2, i.ID)
	assertCount(t, db, "wf_event_outbox", "instance_id=?", 2, i.ID)
	n, err := s.dispatchPending(ctx, i.ID, func(_ context.Context, e workflowEvent) error {
		if e.RoutingKey != "zhonganoa.workflow.cc" {
			t.Fatal("stale reminder sent")
		}
		return nil
	})
	if n != 1 || err != nil {
		t.Fatal(n, err)
	}
	assertCount(t, db, "wf_event_outbox", "instance_id=? AND discarded_at IS NOT NULL", 1, i.ID)
	// 同实例里某一路由暂不可用时，另一路仍应收到消息。
	if err := s.act(ctx, owner, []string{i.ID}, ActionRequest{Action: "urge"}, "retry-urge"); err != nil {
		t.Fatal(err)
	}
	if err := s.act(ctx, owner, []string{i.ID}, ActionRequest{Action: "forward_read", TargetID: "admin"}, "cc2"); err != nil {
		t.Fatal(err)
	}
	unavailable := errors.New("unroutable")
	n, err = s.dispatchPending(ctx, i.ID, func(_ context.Context, e workflowEvent) error {
		if e.RoutingKey == "zhonganoa.workflow.urge" {
			return unavailable
		}
		return nil
	})
	if n != 1 || !errors.Is(err, unavailable) {
		t.Fatal(n, err)
	}
	replay(owner, i.ID, ActionRequest{Action: "withdraw", Version: 1})
	assertCount(t, db, "wf_tasks", "instance_id=? AND state='PENDING'", 0, i.ID)
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, i.ID)
}

func TestDelegationIdempotency(t *testing.T) {
	db := testDB(t)
	rule := func() Delegation {
		return Delegation{DelegatorID: "wusq", DelegateeID: "admin", StartDate: time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC), EndDate: time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC)}
	}
	results := make(chan error, 6)
	for range cap(results) {
		go func() { d := rule(); results <- saveDelegation(db, &d, "one") }()
	}
	for range cap(results) {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	assertCount(t, db, "wf_delegations", "delegator_id='user:wusq'", 1)
	d := rule()
	d.DelegateeID = "chenzy"
	if err := saveDelegation(db, &d, "one"); !errors.Is(err, errConflict) {
		t.Fatal(err)
	}
	s := NewModule(&shared.Deps{DB: db}).service
	ctx := context.Background()
	i, err := s.start(ctx, &shared.AuthUser{ID: "wanghy"}, StartRequest{TemplateCode: "wf_expense", Title: "回归"})
	if err != nil {
		t.Fatal(err)
	}
	var task Task
	if err := db.Where("instance_id=?", i.ID).Take(&task).Error; err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"transfer", "add_sign"} {
		if err := s.act(ctx, &shared.AuthUser{ID: "admin"}, []string{task.ID}, ActionRequest{Action: action, TargetID: "wusq"}, action); !errors.Is(err, errInvalid) {
			t.Fatal(action, err)
		}
	}
	assertCount(t, db, "wf_tasks", "instance_id=? AND state='PENDING' AND version=1", 1, i.ID)
	assertCount(t, db, "wf_approval_logs", "instance_id=?", 1, i.ID)
}

type deliveryGate struct {
	shared.FeatureChecker
	enabled bool
}

func (g deliveryGate) IsEnabled(_ context.Context, key string) bool {
	return key != "consign.pmpDelivery" || g.enabled
}

func TestFinalApprovalOutbox(t *testing.T) {
	db := testDB(t)
	sql, err := os.ReadFile("../../../migrations/010_commerce_contracts_finance.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(string(sql)).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("CREATE TABLE test_dispatch(contract_id text PRIMARY KEY)").Error; err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	admin := &shared.AuthUser{ID: "admin", IsAdmin: true}
	s := NewModule(&shared.Deps{DB: db, Features: deliveryGate{enabled: true}}).service
	// 这里只验证事务内派单和重试次数，实际交付单由 delivery 包负责。
	s.deps.DispatchDelivery = func(tx *gorm.DB, id string) error {
		if !s.deps.Features.IsEnabled(tx.Statement.Context, "consign.pmpDelivery") {
			return nil
		}
		return tx.Exec("INSERT INTO test_dispatch SELECT id FROM com_sales_contracts WHERE id=? AND status='履约中'", id).Error
	}
	complete := func(r StartRequest) *Instance {
		t.Helper()
		i, err := s.start(ctx, &shared.AuthUser{ID: "wanghy"}, r)
		if err != nil {
			t.Fatal(err)
		}
		for range 2 {
			if err := s.act(ctx, admin, []string{i.ID}, ActionRequest{Action: "force_complete"}, "final"); err != nil {
				t.Fatal(err)
			}
		}
		assertCount(t, db, "wf_event_outbox", "instance_id=? AND published_at IS NULL", 1, i.ID)
		return i
	}
	sale := StartRequest{TemplateCode: "wf_sales_contract", Title: "终审", RelatedBizType: "salesContract", RelatedBizID: "sc10-1", Amount: "186000"}
	i := complete(sale)
	assertCount(t, db, "test_dispatch", "contract_id='sc10-1'", 1)
	var first workflowEvent
	unavailable := errors.New("broker unavailable")
	n, err := s.dispatchPending(ctx, i.ID, func(_ context.Context, e workflowEvent) error { first = e; return unavailable })
	if n != 0 || !errors.Is(err, unavailable) || first.MessageID != i.ID || first.RoutingKey != "zhonganoa.workflow.approved" {
		t.Fatal(n, err)
	}
	assertCount(t, db, "wf_event_outbox", "instance_id=? AND attempts=1 AND attempted_at IS NOT NULL AND published_at IS NULL", 1, i.ID)
	assertCount(t, db, "wf_writeback_events", "instance_id=? AND published_at IS NULL", 1, i.ID)
	var sent atomic.Int32
	retry := func(_ context.Context, e workflowEvent) error {
		if e.MessageID != first.MessageID || string(e.Body) != string(first.Body) {
			return errors.New("changed event")
		}
		sent.Add(1)
		return nil
	}
	results := make(chan error, 8)
	for range cap(results) {
		go func() { _, err := s.dispatchPending(ctx, i.ID, retry); results <- err }()
	}
	for range cap(results) {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	if sent.Load() != 1 {
		t.Fatal("duplicates", sent.Load())
	}
	assertCount(t, db, "wf_writeback_events", "instance_id=? AND published_at IS NOT NULL", 1, i.ID)
	assertCount(t, db, "wf_event_outbox", "instance_id=? AND attempts=2 AND published_at IS NOT NULL", 1, i.ID)
	assertCount(t, db, "test_dispatch", "contract_id='sc10-1'", 1)
	assertCount(t, db, "wf_approval_logs", "instance_id=? AND action='force_complete'", 1, i.ID)
	s.deps.Features = deliveryGate{}
	if err := db.Exec("UPDATE com_sales_contracts SET status='待审批',total_amount=186000 WHERE id='sc10-5'").Error; err != nil {
		t.Fatal(err)
	}
	sale.RelatedBizID = "sc10-5"
	complete(sale)
	assertCount(t, db, "test_dispatch", "contract_id='sc10-5'", 0)
	assertCount(t, db, "com_sales_contracts", "id='sc10-5' AND status='履约中'", 1)
	snapshot := func() string {
		var snapshot string
		if err := db.Raw(`SELECT jsonb_build_array(
        (SELECT count(*) FROM com_inbound_orders),(SELECT count(*) FROM com_outbound_orders),
        (SELECT count(*) FROM fin_cash_flows),(SELECT count(*) FROM fin_receipt_verifications),
        (SELECT count(*) FROM fin_payment_verifications),(SELECT sum(received_amount) FROM com_sales_contracts),
        (SELECT sum(paid_amount) FROM com_purchase_orders))::text`).Row().Scan(&snapshot); err != nil {
			t.Fatal(err)
		}
		return snapshot
	}
	before := snapshot()
	for _, code := range []string{"wf_stock_in", "wf_stock_out", "wf_receipt_flow", "wf_receipt_check", "wf_pay_check", "wf_pay_apply", "wf_sales_return", "wf_sales_purchase_return"} {
		i := complete(StartRequest{TemplateCode: code, Title: "已记账", Amount: "100", FormData: []byte(`{"contractId":"sc10-2","amount":100}`)})
		assertCount(t, db, "wf_writeback_events", "instance_id=? AND payload->'operations'='[]'::jsonb", 1, i.ID)
	}
	if before != snapshot() {
		t.Fatal("ledger changed")
	}
}

// 按销售合同真正的会签、复核、传阅、终审顺序走完，退回后旧的传阅不能替代新一轮。
func TestBoundContractRework(t *testing.T) {
	db := testDB(t)
	script, err := os.ReadFile("../../../migrations/010_commerce_contracts_finance.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(string(script)).Error; err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	applicant := &shared.AuthUser{ID: "user:wanghy"}
	service := NewModule(&shared.Deps{DB: db}).service
	start := func(key string) *Instance {
		t.Helper()
		i, err := service.start(ctx, applicant, StartRequest{TemplateCode: "wf_sales_contract", Title: "合同复核", RelatedBizType: "salesContract", RelatedBizID: "sc10-1", Amount: "186000", IdempotencyKey: key})
		if err != nil {
			t.Fatal(err)
		}
		return i
	}
	act := func(i *Instance, who, action, target string) {
		t.Helper()
		var task Task
		actor := &shared.AuthUser{ID: "user:" + who}
		if err := db.Take(&task, "instance_id=? AND state='PENDING' AND task_type='APPROVE' AND assignee_id=?", i.ID, actor.ID).Error; err != nil {
			t.Fatal(err)
		}
		for range 2 {
			if err := service.act(ctx, actor, []string{task.ID}, ActionRequest{Action: action, Version: task.Version, RejectNodeName: target}, task.ID); err != nil {
				t.Fatal(action, err)
			}
		}
	}
	discarded := start("withdraw")
	act(discarded, "admin", "approve", "")
	for range 2 {
		if err := service.act(ctx, applicant, []string{discarded.ID}, ActionRequest{Action: "withdraw"}, "withdraw-once"); err != nil {
			t.Fatal(err)
		}
	}
	assertCount(t, db, "wf_instances", "id=? AND status='WITHDRAWN'", 1, discarded.ID)
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, discarded.ID)
	assertCount(t, db, "wf_tasks", "instance_id=? AND state='PENDING'", 0, discarded.ID)
	rejected := start("reject")
	act(rejected, "wusq", "reject", rejected.Nodes[1].Label)
	assertCount(t, db, "wf_instances", "id=? AND status='REJECTED'", 1, rejected.ID)
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, rejected.ID)
	current := start("resubmit")
	for round := 0; round < 2; round++ {
		act(current, "admin", "approve", "")
		act(current, "wusq", "approve", "")
		act(current, "chenzy", "approve", "")
		assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC' AND state='PENDING'", 2, current.ID)
		assertCount(t, db, "com_sales_contracts", "id='sc10-1' AND status='待审批'", 1)
		if round == 0 {
			act(current, "wusq", "reject", current.Nodes[2].Label)
			assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC' AND state='CANCELLED'", 2, current.ID)
			assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, current.ID)
		}
	}
	act(current, "wusq", "approve", "")
	assertCount(t, db, "com_sales_contracts", "id='sc10-1' AND status='履约中' AND fulfillment_node='待采购'", 1)
	assertCount(t, db, "wf_writeback_events", `instance_id=? AND payload->'operations'='["commerce.salesContractApproved"]'::jsonb`, 1, current.ID)
	assertCount(t, db, "wf_event_outbox", "instance_id=? AND payload->>'event'='workflow.approved'", 1, current.ID)
	delivered, err := service.dispatchPending(ctx, current.ID, func(context.Context, workflowEvent) error { return nil })
	if err != nil || delivered != 3 {
		t.Fatal("expected approval and two new CCs", delivered, err)
	}
	assertCount(t, db, "wf_event_outbox", "instance_id=? AND discarded_at IS NOT NULL AND payload->>'event'='workflow.cc'", 2, current.ID)
}
