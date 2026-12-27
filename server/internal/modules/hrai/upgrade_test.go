package hrai

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"github.com/minio/minio-go/v7"
	"image"
	"image/color"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"zhonganoa-server/internal/infra"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/delivery"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/shared"
)

func TestUpgradeGuards(t *testing.T) {
	d := &shared.Deps{Features: featureFlags{"hr.core": true, "commerce.finance": true, "synergy.portal": true}}
	call := testAPI(t, d, &shared.AuthUser{ID: "user:a", Role: "sales"})
	call("GET", "/hr/employees/u/handover-preview", "", 403)
	call("POST", "/hr/employees/u/offboard-atomic", "{}", 403)
	call("POST", "/hr/employees/u/probation-convert", "{}", 403)
	call("POST", "/finance/commissions/generate", "{}", 403)
	call("POST", "/finance/commissions/u/sync-payroll", "{}", 403)
	call("GET", "/finance/commissions?month=2026-13", "", 400)
	call("POST", "/ai/knowledge/ingest-case", "{}", 400)
	if !validMonth("2026-12") || validMonth("2026-2") {
		t.Fatal("period")
	}
	totals := handoverTotals{CustomerCount: 1, PendingTaskCount: 1}
	if totals.covered([]string{"customers"}) || !totals.covered([]string{"customers", "tasks"}) || totals.covered([]string{"customers", "tasks", "abc"}) {
		t.Fatal("handover scopes")
	}
}
func TestUpgradeSanitize(t *testing.T) {
	s := sanitizeCase("甲方 138-0000-0000 13912345678 底价：￥85,000。方案保留；costPrice:9999", "甲方")
	if !strings.Contains(s, "方案保留") || strings.ContainsAny(s, "0123456789") || strings.Contains(s, "甲方") {
		t.Fatal(s)
	}
	var items []caseItem
	if err := json.Unmarshal([]byte(`[{"brand":"品牌","model":"M","qty":2,"costPrice":500,"snCode":"secret","spec":"采购价 150"}]`), &items); err != nil {
		t.Fatal(err)
	}
	raw := asJSON(caseBOM(items, ""))
	for _, k := range []string{"costPrice", "500", "secret", "150"} {
		if strings.Contains(raw, k) {
			t.Fatal(raw)
		}
	}
}

// 所有建表和写入都限定在回滚事务内。先隐藏 public 验证无 vector 的安装，再测试向量列。
func TestUpgradePostgres(t *testing.T) {
	if os.Getenv("P4_TEST_PG") != "1" {
		t.Skip("set P4_TEST_PG=1 for isolated PostgreSQL")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected target")
	}
	db, e := database.ConnectPostgres(cfg)
	if e != nil {
		t.Fatal("database unavailable")
	}
	pool, _ := db.DB()
	defer pool.Close()
	tx := db.Session(&gorm.Session{Logger: logger.Discard}).Begin()
	defer tx.Rollback()
	exec := func(q string) {
		t.Helper()
		if e := tx.Exec(q).Error; e != nil {
			t.Fatal(e)
		}
	}
	check := func(q string) {
		t.Helper()
		var ok bool
		if e := tx.Raw("SELECT " + q).Row().Scan(&ok); e != nil || !ok {
			t.Fatal(q, e)
		}
	}
	schema := "p4_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	exec("CREATE SCHEMA " + schema + "; SET LOCAL search_path TO " + schema)
	migrate := func(prefix string) {
		t.Helper()
		names, _ := filepath.Glob("../../../migrations/" + prefix + "_*.sql")
		if len(names) != 1 {
			t.Fatal(prefix)
		}
		b, e := os.ReadFile(names[0])
		if e != nil {
			t.Fatal(e)
		}
		exec(string(b))
	}
	for _, p := range strings.Fields("001 003 004 005 006 007 008 009 010 011 012 013 015 023 024 025 030 041 052 053 055 057 058 059 060 060") {
		migrate(p)
	}
	check("EXISTS(SELECT FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='ai_knowledge_chunks' AND column_name='embedding_json')")
	exec(`INSERT INTO sys_users(id,username,name,password_hash) VALUES('user:p4a','p4a','甲','test'),('user:p4b','p4b','乙','test'),('user:p4c','p4c','丙','test');
 INSERT INTO hr_employee_archives(id,name,dept_id,track) VALUES('user:p4a','甲','d','销售序列'),('user:p4b','乙','d','销售序列'),('user:p4c','丙','d','其他');
 INSERT INTO hr_payroll_slips(id,employee_id,month,base_salary,perf_bonus) VALUES('slip','user:p4a','2030-04-01',9000,20);
 INSERT INTO crm_customers(id,code,name,normalized_name,owner_id) VALUES ('cus','p4cus','甲方','p4cus','user:p4a');
 INSERT INTO crm_customer_contacts(id,customer_id,name,phone) VALUES('con','cus','客户','13800001234');
 INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,vendor_brands_json,stage)
 SELECT 'pr'||n,'p4pr'||n,'项目','cus','甲方','user:p4a','甲','d','部',1000,'常规','["产品"]',CASE WHEN n=1 THEN '4-1' ELSE '2-1' END FROM generate_series(1,2) n;
 INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,contract_mode,total_amount,status)
 VALUES ('sale','p4sale','合同','pr1','cus','甲方','user:p4a','甲','d','自产',1000,'履约中');
 INSERT INTO com_purchase_orders(id,order_no,contract_id,title,supplier_name,brand,total_amount) VALUES ('po','p4po','sale','采购','供方','产品',400);
 INSERT INTO syn_expense_accounts(id,owner_id,owner_name,dept_id,dept_name,date,customer,category,amount,status,project_id) VALUES ('exp','user:p4a','甲','d','部',current_date,'甲方','交通',100,'已审批','pr1');
 INSERT INTO fin_receipt_verifications(id,contract_id,amount,operator_id,created_at) VALUES('rv','sale',500,'user:p4a','2030-04-05');
 INSERT INTO op_renewal_projects(id,renewal_no,asset_id,target_year,customer_id,customer_name,vendor_brand,service_end,owner_id,owner_name,dept_id,estimated_amount)
 SELECT 'r'||n,'p4r'||n,'a'||n,2030,'cus','甲方','品牌','2030-01-01','user:p4a','甲','d',365 FROM generate_series(1,4) n;
 INSERT INTO chn_partners(id,code,name,level,region,owner_id,dept_id) VALUES('partner','p4partner','渠道','认证伙伴','区','user:p4a','d');
 INSERT INTO srv_wecom_group_bindings(id,chat_id,group_name,customer_id,customer_name,default_assignee_id) VALUES('group','p4chat','客户群','cus','甲方','user:p4a');
 INSERT INTO del_pmp_orders(id,order_no,order_type,customer_id,customer_name,grade_level,service_provider_type,owner_id,dept_id,checklist_json,pmp_stage,tech_lead_id)
 SELECT 'order'||n,'p4order'||n,'POC_TEST','cus','甲方','标准','我司服务','user:p4a','d','{}',stage,'user:p4b' FROM (VALUES (1,'收尾'),(2,'评价')) v(n,stage);`)
	flags := featureFlags{"consign.ticket400": true, "basics.asset": true, "commerce.purchase": true, "hr.core": true, "commerce.finance": true, "synergy.portal": true, "commerce.salesContract": true, "operation.renewal": true, "consign.pmpDelivery": true, "sales.projects": true, "basics.customer": true}
	d := &shared.Deps{DB: tx, Features: flags, Perm: adminAllOrSelfScope{}}
	u := &shared.AuthUser{ID: "user:p4a", Name: "甲", IsAdmin: true}
	gin.SetMode(gin.TestMode)
	r := gin.New()
	public := r.Group("")
	a := r.Group("", func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	operation.RegisterRoutes(a, d)
	delivery.RegisterRoutes(a, d)
	RegisterRoutesWithWebhook(a, public, d)
	call := func(method, path, body string, want int) string {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s got %d want %d: %s", path, w.Code, want, w.Body.String())
		}
		return w.Body.String()
	}
	const merge = `{"renewalIds":["r1","r2"],"targetAlignDate":"2030-01-11"}`
	call("POST", "/operations/renewals/coterm-preview", `{"renewalIds":["r1","r1"],"targetAlignDate":"2030-01-11"}`, 400)
	call("POST", "/operations/renewals/coterm-preview", merge, 200)
	call("POST", "/operations/renewals/coterm-merge", merge, 200)
	call("POST", "/operations/renewals/coterm-merge", merge, 404)
	call("POST", "/operations/renewals/r1/confirm-win", `{"renewalChecks":[true,true]}`, 404)
	call("POST", "/operations/renewals/r3/mark-lost", `{"lostReason":"预算削减"}`, 200)
	check("EXISTS(SELECT FROM com_sales_contracts WHERE fulfillment_mode='pure_service' AND total_amount=20)")
	check("(SELECT count(*)=1 FROM op_renewal_merge_records WHERE merged_total_amount=20)")
	call("PUT", "/delivery/orders/order1/poc-loans", `{"pocLoanItems":[{"snCode":"SN","expiryDate":"2020-01-01"}]}`, 200)
	check("EXISTS(SELECT FROM sys_notifications WHERE biz_id='order1')")
	issue := func(scene, id string) string {
		t.Helper()
		body := call("POST", "/public-tokens", asJSON(gin.H{"scene": scene, "bizId": id}), 200)
		var v struct{ Data struct{ Token string } }
		if json.Unmarshal([]byte(body), &v) != nil || len(v.Data.Token) != 43 {
			t.Fatal("issue")
		}
		return "/public/portal/" + v.Data.Token
	}
	expired := issue("pmp_accept", "order1")
	exec("UPDATE pub_portal_tokens SET expires_at=now()-interval '1 minute' WHERE biz_id='order1'")
	call("GET", expired, "", 404)
	call("POST", expired, `{"signerName":"客户","phoneTail":"1234"}`, 404)
	exec(`UPDATE del_pmp_orders SET order_type='DELIVERY',contract_id='sale' WHERE id='order1';
 INSERT INTO com_contract_payment_milestones(id,contract_id,seq_no,stage_name,ratio_pct,planned_amount,trigger_event,grace_days)
 VALUES('ms','sale',1,'验收款',100,1000,'on_pmp_final',10)`)
	path := issue("pmp_accept", "order1")
	if strings.Contains(call("GET", path, "", 200), "1234") {
		t.Fatal("phone leak")
	}
	call("POST", path, `{"signerName":"客户","phoneTail":"0000"}`, 403)
	exec(`INSERT INTO crm_customer_assets(id,customer_id,customer_name,contract_no,vendor_brand,product_model,sn_code,quantity,service_start,service_end,owner_id,dept_id)
 VALUES('asset','cus','甲方','p4sale','品牌','M','SN',1,current_date,current_date+1,'user:p4a','d');
 INSERT INTO com_outbound_orders(id,contract_id,purchase_order_id,product_name,sn_codes_json,warranty_months,operator_name)
 VALUES('out','sale','po','设备','["SN"]',12,'甲')`)
	repair := issue("asset_repair", "asset")
	call("POST", repair, `{"signerName":"客户","faultDesc":"断网","urgency":"特急"}`, 200)
	check("EXISTS(SELECT FROM srv_tickets_400 WHERE customer_id='cus' AND response_deadline_at IS NOT NULL)")
	outbound := issue("outbound_sign", "out")
	if !strings.Contains(call("GET", outbound, "", 200), "SN") {
		t.Fatal("outbound detail")
	}
	if os.Getenv("P4_TEST_STORAGE") == "1" {
		if cfg.MinioBucket != "zhonganoa-files" || cfg.RedisKeyPrefix != "zhonganoa:" || cfg.RedisDB != 6 {
			t.Fatal("unexpected storage target")
		}
		d.Cfg = cfg
		d.MinIO, e = infra.ConnectMinIO(cfg)
		if e != nil {
			t.Fatal("MinIO unavailable")
		}
		d.Redis, e = infra.ConnectRedis(cfg)
		if e != nil {
			t.Fatal("Redis unavailable")
		}
		defer d.Redis.Close()
		ctx := context.Background()
		img := image.NewNRGBA(image.Rect(0, 0, 80, 60))
		for n := 0; n < 40; n++ {
			img.Set(n, n, color.Black)
		}
		var buf bytes.Buffer
		if e = png.Encode(&buf, img); e != nil {
			t.Fatal(e)
		}
		sig := asJSON(gin.H{"signerName": "测试", "phoneTail": "1234", "signatureDataUrl": "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())})
		for biz, url := range map[string]string{"order1": path, "out": outbound} {
			call("POST", url, sig, 200)
			var key string
			if e = tx.Raw("SELECT signature_pdf_key FROM pub_portal_tokens WHERE biz_id=? AND used_at IS NOT NULL", biz).Row().Scan(&key); e != nil || !strings.HasPrefix(key, "portal/RCP-") {
				t.Fatal("missing PDF")
			}
			defer func() {
				if e := d.MinIO.RemoveObject(ctx, cfg.MinioBucket, key, minio.RemoveObjectOptions{}); e != nil {
					t.Error("test receipt cleanup failed")
				}
			}()
			stat, e := d.MinIO.StatObject(ctx, cfg.MinioBucket, key, minio.StatObjectOptions{})
			if e != nil || stat.Size < 500 || stat.ContentType != "application/pdf" {
				t.Fatal("receipt storage")
			}
			call("POST", url, sig, 409)
		}
		check("EXISTS(SELECT FROM del_pmp_orders WHERE id='order1' AND checklist_json->>'acceptanceSigned'='true')")
		check("EXISTS(SELECT FROM com_contract_payment_milestones WHERE id='ms' AND status='triggered_due')")
		check("EXISTS(SELECT FROM com_outbound_orders WHERE id='out' AND signed_at IS NOT NULL)")
		session := uuid.NewString()
		if e = tx.Exec(`INSERT INTO sys_auth_sessions(id,user_id,username,display_name,role_name,auth_method,ip,device,expires_at)
 VALUES(?,'user:p4a','p4a','甲','销售','test','','',now()+interval '10 minutes')`, session).Error; e != nil {
			t.Fatal(e)
		}
		key := d.RedisKey("session:" + session)
		if e = d.Redis.Set(ctx, key, "test", time.Minute).Err(); e != nil {
			t.Fatal(e)
		}
		defer func() {
			if n, e := d.Redis.Exists(ctx, key).Result(); e != nil || n != 0 {
				d.Redis.Del(ctx, key)
				if !t.Failed() {
					t.Error("session not revoked")
				}
			}
		}()
	}
	path = issue("csat_review", "order2")
	const rating = `{"signerName":"客户","ratings":{"responseSpeed":5,"techSkill":4,"deliveryQuality":5,"serviceAttitude":5,"overallValue":5}}`
	call("POST", path, rating, 200)
	call("POST", path, rating, 409)
	check("EXISTS(SELECT FROM del_customer_reviews WHERE order_id='order2' AND avg_score=4.8)")
	u.ID = "user:admin"
	exec(`UPDATE sal_projects SET pre_sales_owner_id='user:p4b',delivery_owner_id='user:p4b' WHERE id='pr1'`)
	metrics := call("GET", "/hr/employees/oa-metrics", "", 200)
	var got struct{ Data map[string]employeeMetrics }
	if json.Unmarshal([]byte(metrics), &got) != nil || got.Data["user:p4b"].ProjectCount != 1 || got.Data["user:p4a"].ProjectCount != 2 {
		t.Fatal("duplicate or missing projects")
	}
	call("POST", "/hr/employees/user:p4c/offboard-atomic", `{"reason":"离职","successorId":"","syncScopes":[]}`, 200)
	call("POST", "/hr/employees/user:p4b/probation-convert", `{"comment":"同意申请"}`, 200)
	call("POST", "/hr/employees/user:p4b/probation-convert", `{"comment":"重复"}`, 409)
	call("POST", "/finance/commissions/generate", `{"month":"2030-03"}`, 200)
	exec(`INSERT INTO fin_bank_receipt_pool(id,bank_flow_no,trade_date,payer_name,bank_account_name,total_amount,imported_by) VALUES('pool','bank-p4','2030-04-01','甲方','公司',500,'user:admin');
 UPDATE com_sales_contracts SET due_date='2030-04-02' WHERE id='sale';
 UPDATE fin_receipt_verifications SET bank_pool_id='pool',created_at='2030-05-01' WHERE id='rv'`)
	const gen = `{"month":"2030-04"}`
	call("POST", "/finance/commissions/generate", gen, 200)
	check("EXISTS(SELECT FROM fin_commission_statements WHERE employee_id='user:p4a' AND realized_net_profit=250 AND commission_amount=30 AND evidence_json->0->>'receiptFlowNo'='bank-p4')")
	var sid string
	if e = tx.Raw("SELECT id FROM fin_commission_statements WHERE employee_id='user:p4a'").Row().Scan(&sid); e != nil {
		t.Fatal(e)
	}
	sync := "/finance/commissions/" + sid + "/sync-payroll"
	call("POST", sync, "", 200)
	call("POST", sync, "", 409)
	call("POST", "/finance/commissions/generate", gen, 200)
	check("EXISTS(SELECT FROM hr_payroll_slips WHERE id='slip' AND perf_bonus=50)")
	exec("UPDATE wf_tasks SET assignee_id='user:p4a' WHERE instance_id IN (SELECT id FROM wf_instances WHERE template_code='wf_probation_convert') AND state='PENDING'")
	preview := call("GET", "/hr/employees/user:p4a/handover-preview", "", 200)
	var h struct{ Data handoverTotals }
	if json.Unmarshal([]byte(preview), &h) != nil || h.Data.UnpaidContractCount != 1 || h.Data.RenewalCount != 1 || h.Data.PendingTaskCount != 1 || h.Data.WecomGroupCount != 1 || h.Data.ChannelCount != 1 || h.Data.CustomerCount != 1 || h.Data.ProjectCount != 1 {
		t.Fatal("handover mismatch", h.Data)
	}
	call("POST", "/hr/employees/user:p4a/offboard-atomic", `{"successorId":"user:p4b","reason":"离职","syncScopes":["customers"]}`, 400)
	call("POST", "/hr/employees/user:p4a/offboard-atomic", `{"successorId":"user:p4b","reason":"离职","syncScopes":["customers","projects","contracts","renewals","tasks","channels","wecom_groups"]}`, 200)
	check("EXISTS(SELECT FROM com_sales_contracts WHERE id='sale' AND collection_owner_id='user:p4b' AND owner_id='user:p4a')")
	const ingest = `{"projectId":"pr1","summary":"网关升级 13800001234 底价6000"}`
	call("POST", "/ai/knowledge/ingest-case", ingest, 200)
	search := func() {
		t.Helper()
		body := call("POST", "/ai/knowledge/recommend", `{"query":"网关升级"}`, 200)
		if !strings.Contains(body, "网关升级") || strings.Contains(body, "13800001234") || strings.Contains(body, "6000") {
			t.Fatal("retrieval")
		}
	}
	search()
	exec("SET LOCAL search_path TO " + schema + ",public")
	migrate("060")
	migrate("060")
	if hasVector(tx) {
		call("POST", "/ai/knowledge/ingest-case", ingest, 200)
		search()
		var live bool
		if e := tx.Raw("SELECT embedding IS NOT NULL FROM ai_knowledge_chunks WHERE source_biz_id='pr1'").Row().Scan(&live); e != nil {
			t.Fatal(e)
		}
		t.Log("local embedding present:", live)
	}
}
