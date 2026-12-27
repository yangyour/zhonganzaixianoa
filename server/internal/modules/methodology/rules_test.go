package methodology

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/shared"
)

func TestRuleValidationAndDiscount(t *testing.T) {
	for _, tc := range []struct {
		key, raw string
		ok       bool
	}{
		{"pricing", `{"defaultMarginRedlinePct":100.01}`, false},
		{"pricing", `{"specialDiscountThresholdPct":0}`, true},
		{"commerce", `{"invoiceTypeOptions":[{"label":"专票","taxRate":-1}]}`, false},
		{"delivery", `{"kcpRequiredGrades":"S"}`, false},
		{"crm", `{"customerSilenceDays":-1}`, false},
	} {
		if validRule(tc.key, []byte(tc.raw)) != tc.ok {
			t.Error(tc)
		}
	}
	items := []PriceItem{{Quantity: 1, ListPrice: "100", SalesUnitPrice: "85", PurchaseUnitPrice: "61", TaxRate: "0.13"}}
	for _, calc := range []func([]PriceItem, json.Number, json.Number, ...json.Number) (Financials, error){CalculatePriceFinancials, CalculateTaxExcludedFinancials} {
		for pct, want := range map[json.Number]bool{"80": false, "85": false, "85.01": true} {
			got, err := calc(items, "0", "0.18", pct)
			if err != nil || got.IsSpecial != want {
				t.Fatal(pct, got, err)
			}
		}
	}
}

// 复用报价路由测试的独立 schema，回滚到 009 以继续验证旧库兼容。
func testRuleRoutes(t *testing.T, tx *gorm.DB, u *shared.AuthUser, call func(string, string, string, int) string, run func(string)) {
	run("SAVEPOINT rules_center")
	defer run("ROLLBACK TO SAVEPOINT rules_center")
	defer func() { u.IsAdmin = true }()
	migrate := func(file string) {
		raw, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(raw))
	}
	migrate("013_operation_renewal_brands")
	run(`CREATE TABLE sys_configs(config_key text PRIMARY KEY,config_value text,updated_by text,updated_at timestamptz);
 INSERT INTO sys_configs(config_key,config_value) VALUES ('sales.margin.redline_pct','18'),('sales.pool.recycle_days','30'),
 ('consign.kcp.required_grades','[]'),('operation.renewal.notice_days','365'),('commerce.contract.prefix','ZA-XS');
 INSERT INTO sys_margin_redlines VALUES ('旧产品','旧品牌',0.2145);`)
	migrate("054_business_rules_center")
	check := func(query string) {
		t.Helper()
		var ok bool
		if err := tx.Raw(query).Row().Scan(&ok); err != nil || !ok {
			t.Fatal(query, err)
		}
	}
	check("SELECT count(*)=5 FROM sys_upstream_vendors WHERE is_strategic")
	check("SELECT min_margin_rate=0.2145 AND enabled FROM sys_margin_redlines WHERE product_line='旧产品'")
	check("SELECT count(*)=9 FROM sys_numbering_rules")
	call("POST", "sales/price-approvals", `{"projectId":"p","items":[{"quantity":1,"listPrice":100,"salesUnitPrice":70,"purchaseUnitPrice":50}]}`, 400)
	u.IsAdmin = false
	for _, path := range []string{"sets/pricing", "vendors", "numbering", "margin-redlines", "contract-templates"} {
		call("GET", "admin/rules/"+path, "", 403)
	}
	for _, path := range []string{"vendors", "margin-redlines", "contract-templates", "numbering/sales_contract/preview"} {
		call("POST", "admin/rules/"+path, "{}", 403)
	}
	call("PUT", "admin/rules/sets/pricing", "{}", 403)
	for _, path := range []string{"rules/public/pricing", "rules/public/vendors", "sales/margin-redlines", "commerce/contract-templates"} {
		call("GET", path, "", 200)
	}
	u.IsAdmin = true
	base := "admin/rules/"
	call("PUT", base+"sets/pricing", `{"defaultMarginRedlinePct":101}`, 400)
	call("PUT", base+"sets/pricing", `{"defaultMarginRedlinePct":22.5,"specialDiscountThresholdPct":90,"requireVoucherForSpecial":false}`, 200)
	call("PUT", base+"sets/crm", `{"leadRecycleDays":42,"customerSilenceDays":15,"channelInactiveWarnDays":8}`, 200)
	call("PUT", base+"sets/delivery", `{"kcpRequiredGrades":["SS","A"]}`, 200)
	check("SELECT config_value='22.5' FROM sys_configs WHERE config_key='sales.margin.redline_pct'")
	check("SELECT config_value='42' FROM sys_configs WHERE config_key='sales.pool.recycle_days'")
	check(`SELECT config_value::jsonb='["SS","A"]'::jsonb FROM sys_configs WHERE config_key='consign.kcp.required_grades'`)
	if r, err := operation.ReadCRM(tx); err != nil || r.LeadRecycleDays != 42 || r.CustomerSilenceDays != 15 || r.ChannelInactiveWarnDays != 8 {
		t.Fatal(r, err)
	}
	if n, err := operation.RenewalNoticeDays(tx); err != nil || n != 365 {
		t.Fatal(n, err)
	}
	path := base + "margin-redlines"
	var v marginItem
	raw := call("POST", path, `{"vendorBrand":"样例","minMarginPct":27.25}`, 200)
	if json.Unmarshal([]byte(raw), &v) != nil || v.ID == "" {
		t.Fatal(raw)
	}
	check("SELECT min_margin_rate=0.2725 FROM sys_margin_redlines WHERE vendor_brand='样例'")
	preview := func(want json.Number) {
		t.Helper()
		raw := call("POST", "sales/price-approvals/calculate", `{"redlineRate":0,"items":[{"brand":"样例","qty":1,"unitPrice":85,"costPrice":61,"listPrice":100}]}`, 200)
		var p struct{ Incl, Excl Financials }
		if json.Unmarshal([]byte(raw), &p) != nil || p.Incl.RedlineRate != want || !p.Incl.IsSpecial || !p.Excl.IsSpecial {
			t.Fatal(raw)
		}
	}
	preview("0.2725")
	call("PUT", path+"/"+v.ID, `{"enabled":false,"minMarginPct":0}`, 200)
	preview("0.2250")
	run("UPDATE sys_configs SET config_value='31' WHERE config_key='sales.margin.redline_pct'")
	preview("0.3100")
	run("UPDATE sys_configs SET config_value='22.5' WHERE config_key='sales.margin.redline_pct'")
	if strings.Contains(call("GET", "sales/margin-redlines", "", 200), v.ID) {
		t.Fatal("公开列表包含停用红线")
	}
	call("DELETE", path+"/"+v.ID, "", 200)
	call("DELETE", path+"/"+v.ID, "", 404)
	path = base + "vendors"
	call("POST", path, `{"vendorCode":"test","displayName":"样例","aliases":["example"],"tierTargetAmount":1000,"requiredCertsCount":3}`, 200)
	call("PUT", path+"/test", `{"enabled":false,"tierTargetAmount":0}`, 200)
	if strings.Contains(call("GET", "rules/public/vendors", "", 200), "example") {
		t.Fatal("公开列表包含停用品牌")
	}
	call("DELETE", path+"/test", "", 200)
	call("PUT", path+"/huawei", `{"isStrategic":false}`, 200)
	path = base + "contract-templates"
	raw = call("POST", path, `{"code":"sample","name":"样例","companyName":"签约主体","templateType":"custom","paymentMilestones":[{"name":"全款","ratio":100,"trigger":"验收"}],"clauses":[{"title":"服务","content":"巡检"}]}`, 200)
	var tmpl struct{ ID string }
	if json.Unmarshal([]byte(raw), &tmpl) != nil || tmpl.ID == "" {
		t.Fatal(raw)
	}
	call("PUT", path+"/"+tmpl.ID, `{"enabled":false}`, 200)
	if strings.Contains(call("GET", "commerce/contract-templates", "", 200), tmpl.ID) {
		t.Fatal("公开列表包含停用模板")
	}
	call("DELETE", path+"/"+tmpl.ID, "", 200)
	path = base + "numbering/sales_contract"
	draft := `{"prefix":"B3","dateFormat":"NONE","separator":"_","seqDigits":4}`
	if !strings.Contains(call("POST", path+"/preview", draft, 200), "B3_0001") {
		t.Fatal("预览格式错误")
	}
	call("PUT", path, `{"seqDigits":3}`, 400)
	call("PUT", path, draft, 200)
	check("SELECT config_value='B3' FROM sys_configs WHERE config_key='commerce.contract.prefix'")
	for _, want := range []string{"B3_0001", "B3_0002"} {
		got, err := commerce.NextNumber(tx, "sales_contract", time.Now(), "")
		if err != nil || got != want {
			t.Fatal(got, err)
		}
	}
	migrate("054_business_rules_center")
	check("SELECT NOT is_strategic FROM sys_upstream_vendors WHERE vendor_code='huawei'")
	check("SELECT version=2 AND payload->>'defaultMarginRedlinePct'='22.5' FROM sys_business_rule_sets WHERE rule_key='pricing'")
	check("SELECT prefix='B3' FROM sys_numbering_rules WHERE biz_type='sales_contract'")
	run(`INSERT INTO wf_delegations(id,delegator_id,delegator_name,delegatee_id,delegatee_name,delegation_type,scope_templates,start_date,end_date,active)
 SELECT id,regexp_replace(nodes_json->2->'assignees'->0->>'id','^user:',''),'审批人',id,'受托人','ALL',scope::jsonb,current_date-2,current_date+delta,enabled
 FROM wf_templates CROSS JOIN (VALUES ('z-valid','["wf_price_approval"]',0,true),('bad-scope','["other"]',1,true),
 ('bad-date','[]',-1,true),('disabled','[]',1,false)) d(id,scope,delta,enabled) WHERE code='wf_price_approval'`)
	call("POST", "sales/price-approvals", `{"projectId":"p","items":[{"vendorBrand":"样例","quantity":1,"salesUnitPrice":85,"purchaseUnitPrice":61,"listPrice":100}]}`, 200)
	check("SELECT EXISTS(SELECT FROM wf_tasks WHERE delegated_from<>'' AND assignee_id='user:z-valid')")
	check("SELECT is_special AND redline_rate=0.225 FROM sal_price_approvals WHERE project_id='p' ORDER BY created_at DESC LIMIT 1")
	delegate := &shared.AuthUser{ID: "user:z-valid", DataScope: shared.ScopeAll}
	s := service{&shared.Deps{Perm: &testPerm{}}}
	for _, active := range []bool{true, false} {
		if !active {
			run("UPDATE wf_delegations SET active=false WHERE id='z-valid'")
		}
		var row Approval
		if err := s.visibleApprovals(tx, delegate).Where("a.project_id='p'").Take(&row).Error; err != nil || row.Reviewer != active {
			t.Fatal("委托状态不符", active, row.Reviewer, err)
		}
	}
}
