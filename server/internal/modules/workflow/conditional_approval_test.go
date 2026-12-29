package workflow

import (
	"context"
	"encoding/json"
	"testing"
	"zhonganoa-server/internal/shared"
)

func TestDiscountAndAbnormalRoute(t *testing.T) {
	var input routeInput
	if err := json.Unmarshal([]byte(`{"isAbnormal":true,"discountBelowPct":73.25}`), &input); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		field, op, value string
		match, valid     bool
	}{
		{"discountBelowPct", "<=", "73.25", true, true},
		{"discountBelowPct", "<", "73.25", false, true},
		{"discountBelowPct", "<=", "100.01", false, false},
		{"discountBelowPct", "<=", "-1", false, false},
		{"isAbnormal", "==", "true", true, true},
		{"isAbnormal", "==", "false", false, true},
		{"isAbnormal", "==", "4", false, false},
	} {
		got, err := matches(&NodeCondition{Field: tc.field, Operator: tc.op, Value: json.RawMessage(tc.value)}, input)
		if got != tc.match || (err == nil) != tc.valid {
			t.Fatal(tc, got, err)
		}
	}
	got, err := matches(&NodeCondition{Field: "discountBelowPct", Operator: "<", Value: json.RawMessage("100")}, routeInput{})
	if got || err != nil {
		t.Fatal("absent discount should default to 100")
	}
}

func TestApprovalDocumentFacts(t *testing.T) {
	db := testDB(t)
	svc := NewModule(&shared.Deps{DB: db}).service
	actor := &shared.AuthUser{ID: "user:wanghy", Name: "申请人"}
	if err := db.Exec(`CREATE TABLE com_sales_contracts(id text primary key,owner_id text,total_amount numeric,status text,overall_discount_pct numeric,is_abnormal boolean);
 INSERT INTO com_sales_contracts VALUES('s','user:wanghy',100,'审批中',65,true);
 UPDATE wf_templates SET nodes_json='[
 {"label":"开始","type":"START"},{"label":"提交","type":"SUBMIT"},
 {"label":"风控","type":"APPROVE","assignees":[{"id":"user:admin","name":"管理员"}],"condition":{"field":"isAbnormal","operator":"==","value":true}},
 {"label":"折扣","type":"APPROVE","assignees":[{"id":"user:admin","name":"管理员"}],"condition":{"field":"discountBelowPct","operator":"<","value":75}},
 {"label":"终审","type":"APPROVE","assignees":[{"id":"user:admin","name":"管理员"}]},{"label":"结束","type":"END"}
 ]' WHERE code='wf_sales_contract';
 CREATE TABLE com_project_loans(id text primary key,owner_id text,deposit_required numeric,workflow_id text,approval_status text,updated_at timestamptz);
 INSERT INTO com_project_loans VALUES('l','user:wanghy',100,'','审批中',now());
 INSERT INTO wf_templates(code,name,category,description,sla_hours,nodes_json,sort_order,feature_key)
 VALUES ('wf_project_loan','借测','商务管理','借测',24,'[
 {"label":"开始","type":"START"},{"label":"提交","type":"SUBMIT"},
 {"label":"复核","type":"APPROVE","condition":{"field":"amount","operator":">","value":100}},
 {"label":"结束","type":"END"}]',40,'commerce.loan')`).Error; err != nil {
		t.Fatal(err)
	}
	i, err := svc.start(context.Background(), actor, StartRequest{TemplateCode: "wf_sales_contract", Title: "合同", RelatedBizType: "salesContract", RelatedBizID: "s", Amount: "100", FormData: json.RawMessage(`{"discountBelowPct":100,"isAbnormal":false}`)})
	if err != nil {
		t.Fatal(err)
	}
	if i.Nodes[2].Status == "skipped" || i.Nodes[3].Status == "skipped" {
		t.Fatal("client bypassed review")
	}
	i, err = svc.start(context.Background(), actor, StartRequest{TemplateCode: "wf_project_loan", Title: "借测", RelatedBizType: "projectLoan", RelatedBizID: "l", Amount: "100"})
	if err != nil {
		t.Fatal(err)
	}
	assertCount(t, db, "com_project_loans", "approval_status='已通过' AND workflow_id=?", 1, i.ID)
}
