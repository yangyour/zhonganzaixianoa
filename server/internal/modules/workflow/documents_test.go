package workflow

import (
	"context"
	"errors"
	"testing"

	"zhonganoa-server/internal/shared"
)

func TestDocumentTransitions(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	s := NewModule(&shared.Deps{DB: db}).service
	applicant := &shared.AuthUser{ID: "user:wanghy", Name: "王海洋"}
	admin := &shared.AuthUser{ID: "user:admin", Name: "向望俊", IsAdmin: true}
	run := func(sql string, args ...any) {
		t.Helper()
		if err := db.Exec(sql, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	run(`CREATE TABLE syn_expense_accounts(id text PRIMARY KEY,owner_id text,amount numeric,status text);
        INSERT INTO syn_expense_accounts VALUES('e','wanghy',10.01,'审批中');
        CREATE TABLE com_sales_contracts(id text PRIMARY KEY,owner_id text,total_amount numeric,status text,fulfillment_node text,progress_pct int);
        INSERT INTO com_sales_contracts VALUES('s','user:wanghy',10.01,'待审批','待审批',10);
        CREATE TABLE com_purchase_orders(id text PRIMARY KEY,contract_id text,total_amount numeric,status text);
        INSERT INTO com_purchase_orders VALUES('p','s',10.01,'待审批');
        CREATE TABLE sal_projects(id text PRIMARY KEY,price_approved bool DEFAULT false, updated_at timestamptz);
        INSERT INTO sal_projects(id) VALUES('project');
        CREATE TABLE sal_price_approvals(id text PRIMARY KEY,project_id text,workflow_id text,status text,sales_total numeric,created_at timestamptz DEFAULT clock_timestamp());`)
	begin := func(req StartRequest) *Instance {
		t.Helper()
		i, err := s.start(ctx, applicant, req)
		if err != nil {
			t.Fatal(err)
		}
		return i
	}
	finish := func(i *Instance, action string) error {
		return s.act(ctx, admin, []string{i.ID}, ActionRequest{Action: action}, "")
	}
	r := StartRequest{Title: "报销", Amount: "10.01", TemplateCode: "wf_expense", RelatedBizType: "expense", RelatedBizID: "e", IdempotencyKey: "once"}
	if _, err := s.start(ctx, &shared.AuthUser{ID: "user:other"}, r); !errors.Is(err, errForbidden) {
		t.Fatal("foreign application", err)
	}
	i := begin(r)
	if begin(r).ID != i.ID {
		t.Fatal("start replay created a second application")
	}
	r.Title = "改写"
	if _, err := s.start(ctx, applicant, r); !errors.Is(err, errConflict) {
		t.Fatal("key reuse", err)
	}
	r.IdempotencyKey = ""
	if _, err := s.start(ctx, applicant, r); !errors.Is(err, errConflict) {
		t.Fatal("duplicate active application", err)
	}
	run("UPDATE syn_expense_accounts SET amount=12")
	if err := finish(i, "force_complete"); !errors.Is(err, errConflict) {
		t.Fatal("stale amount", err)
	}
	assertCount(t, db, "wf_instances", "id=? AND status='RUNNING'", 1, i.ID)
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, i.ID)
	run("UPDATE syn_expense_accounts SET amount=10.01")
	if err := finish(i, "force_complete"); err != nil {
		t.Fatal(err)
	}
	assertCount(t, db, "syn_expense_accounts", "id='e' AND status='已审批'", 1)
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 1, i.ID)

	for _, tc := range []struct{ code, kind, id string }{{"wf_sales_contract", "salesContract", "s"}, {"wf_purchase_contract", "purchaseContract", "p"}} {
		req := StartRequest{Title: "合同", Amount: "10.01", TemplateCode: tc.code, RelatedBizType: tc.kind, RelatedBizID: tc.id}
		if err := finish(begin(req), "force_complete"); err != nil {
			t.Fatal(err)
		}
	}
	assertCount(t, db, "com_sales_contracts", "status='履约中' AND fulfillment_node='待采购' AND progress_pct=30", 1)
	assertCount(t, db, "com_purchase_orders", "status='待入库'", 1)
	quote := StartRequest{Title: "报价", Amount: "10.01", TemplateCode: "wf_price_approval"}
	forged := quote
	forged.RelatedBizType, forged.RelatedBizID = "priceApproval", "q1"
	if _, err := s.start(ctx, applicant, forged); !errors.Is(err, errInvalid) {
		t.Fatal("untrusted pricing binding accepted", err)
	}
	bind := func(id string) *Instance {
		inst := begin(quote)
		run("UPDATE wf_instances SET related_biz_type='priceApproval',related_biz_id=? WHERE id=?", id, inst.ID)
		run("INSERT INTO sal_price_approvals(id,project_id,workflow_id,status,sales_total) VALUES(?,'project',?,'pending',10.01)", id, inst.ID)
		return inst
	}
	old, latest := bind("q1"), bind("q2")
	if err := finish(old, "force_complete"); err != nil {
		t.Fatal(err)
	}
	assertCount(t, db, "sal_price_approvals", "id='q1' AND status='approved'", 1)
	assertCount(t, db, "sal_projects", "price_approved", 0)
	if err := finish(latest, "force_complete"); err != nil {
		t.Fatal(err)
	}
	assertCount(t, db, "sal_projects", "price_approved", 1)
	rejected := bind("q3")
	var task Task
	if err := db.Where("instance_id=? AND state='PENDING'", rejected.ID).Take(&task).Error; err != nil {
		t.Fatal(err)
	}
	if err := s.act(ctx, admin, []string{task.ID}, ActionRequest{Action: "reject"}, ""); err != nil {
		t.Fatal(err)
	}
	assertCount(t, db, "sal_price_approvals", "id='q3' AND status='rejected'", 1)
	assertCount(t, db, "sal_projects", "price_approved", 0)
}
