package customer

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/auth"
	"zhonganoa-server/internal/shared"
)

func assertSpaceFields(t *testing.T, v any) {
	t.Helper()
	switch x := v.(type) {
	case []any:
		for _, item := range x {
			assertSpaceFields(t, item)
		}
	case map[string]any:
		for k, item := range x {
			for _, bad := range []string{"amount", "price", "cost", "margin", "salary", "profit", "commission", "phone", "mobile", "internal", "remark", "accesspin", "tokenhash", "金额", "成本", "毛利", "底价"} {
				if strings.Contains(strings.ToLower(k), bad) {
					t.Fatalf("公开字段 %s", k)
				}
			}
			assertSpaceFields(t, item)
		}
	}
}

func rejectEmployeeRoutes(t *testing.T, d *shared.Deps, token string) {
	t.Helper()
	r := gin.New()
	RegisterRoutes(r.Group("/api/v1", auth.NewModule(d).AuthMiddleware()), d)
	req := httptest.NewRequest("GET", "/api/v1/customers", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != 401 {
		t.Fatalf("访客进入内部接口 %d", w.Code)
	}
}

func TestClientSpaceSessionIsolation(t *testing.T) {
	d := &shared.Deps{Cfg: &config.Config{JWTSecret: uuid.NewString()}}
	key, err := (handler{d}).spaceKey()
	if err != nil {
		t.Fatal(err)
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{Audience: jwt.ClaimStrings{spaceAudience}, Issuer: "zhonganoa-client-space", ID: "g", Subject: "customer", ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}).SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	rejectEmployeeRoutes(t, d, token)
	out := spaceOverview{ActiveDeliveries: []spaceDelivery{{}}, CoveredAssets: []spaceAsset{{}}, Entitlements: []spaceEntitlement{{}}, RecentTickets: []spaceTicket{{}}}
	b, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	var v any
	if err = json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	assertSpaceFields(t, v)
}

type spaceFeatures struct {
	shared.FeatureChecker
	off map[string]bool
}

func (f spaceFeatures) IsEnabled(_ context.Context, key string) bool { return !f.off[key] }

func TestClientSpacePostgres(t *testing.T) {
	if os.Getenv("BE12_POSTGRES") != "1" {
		t.Skip("set BE12_POSTGRES=1 on OA host")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.RedisDB != 6 || cfg.RedisKeyPrefix != "zhonganoa:" {
		t.Fatal("wrong environment")
	}
	cfg.JWTSecret = uuid.NewString()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.ConnectPostgres(cfg)
	check(err)
	pool, err := db.DB()
	check(err)
	defer pool.Close()
	tx := db.Begin()
	check(tx.Error)
	defer tx.Rollback()
	run := func(sql string) { t.Helper(); check(tx.Exec(sql).Error) }
	run(fmt.Sprintf("CREATE SCHEMA nb4_%[1]d; SET LOCAL search_path=nb4_%[1]d", time.Now().UnixNano()))
	for _, file := range []string{"006_crm_customers_360", "007_assets_channels_master", "008_sales_leads_projects", "011_consign_pmp_delivery", "012_consign_tickets_wecom_msp", "020_asset_details", "024_customer_profile", "053_runtime_config_bridge", "055_delivery_sla_crm_rules", "068_msp_service_entitlements", "069_aiops_alert_dedup_and_runbooks", "070_ka_client_space_sessions_and_inquiries", "070_ka_client_space_sessions_and_inquiries"} {
		b, err := os.ReadFile("../../../migrations/" + file + ".sql")
		check(err)
		run(string(b))
	}
	run(`INSERT INTO srv_customer_entitlements(id,customer_id,customer_name,package_name,item_type,unit_label,total_quota,service_start,service_end,owner_id,dept_id) VALUES('test','crm:002082','思乐','巡检服务','inspection_visits','次',4,current_date-1,current_date+1,'u','d');
 UPDATE srv_tickets_400 SET title='内部成本与电话',description='内部批注';
 INSERT INTO crm_customer_assets(id,customer_id,customer_name,vendor_brand,product_model,sn_code,service_start,service_end,owner_id,dept_id) VALUES ('client-device','crm:002082','思乐','华为','A01','SN-TEST',current_date-1,current_date+2,'u','d');
 UPDATE crm_customer_assets SET tenant_id='another' WHERE id<>'client-device'`)
	cache, err := infra.ConnectRedis(cfg)
	check(err)
	defer cache.Close()
	flags := spaceFeatures{off: map[string]bool{}}
	d := &shared.Deps{DB: tx, Redis: cache, Cfg: cfg, Features: flags}
	r := gin.New()
	actor := &shared.AuthUser{ID: "user:wanghy"}
	internal := r.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) })
	RegisterRoutes(internal, d)
	RegisterClientSpaceRoutes(nil, r.Group("/api/v1"), d)
	call := func(method, path, body, token string, want int) any {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("X-Client-Space-Token", token)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %d, want %d", method, w.Code, want)
		}
		var envelope map[string]any
		check(json.Unmarshal(w.Body.Bytes(), &envelope))
		if strings.HasPrefix(path, "/public/") {
			assertSpaceFields(t, envelope)
		}
		return envelope["data"]
	}
	const grantPath = "/customers/crm:002082/client-space-grant"
	const space = "/public/client-space/"
	call("POST", "/customers/crm:002083/client-space-grant", "{}", "", 403)
	grant := call("POST", grantPath, `{"contactPhoneTail":"2082"}`, "", 200).(map[string]any)
	token := grant["token"].(string)
	if len(token) != 43 || len(grant["accessPin"].(string)) != 6 {
		t.Fatal("访问码格式")
	}
	list := call("GET", grantPath+"s", "", "", 200).([]any)
	if len(list) != 1 || list[0].(map[string]any)["accessPin"] != nil || list[0].(map[string]any)["token"] != nil {
		t.Fatal("重复展示口令")
	}
	path := space + token + "/verify"
	key := "zhonganoa:cspace:fail:" + spaceDigest(token)
	defer cache.Del(context.Background(), key)
	good := fmt.Sprintf(`{"phoneTail":"2082","accessPin":%q}`, grant["accessPin"])
	for i := 1; i <= 5; i++ {
		want := 401
		if i == 5 {
			want = 429
		}
		call("POST", path, `{"phoneTail":"0000","accessPin":"000000"}`, "", want)
	}
	call("POST", path, good, "", 429)
	ttl, err := cache.TTL(context.Background(), key).Result()
	check(err)
	if ttl < 14*time.Minute || ttl > 15*time.Minute {
		t.Fatal(ttl)
	}
	check(cache.Del(context.Background(), key).Err())
	session := call("POST", path, good, "", 200).(map[string]any)["sessionToken"].(string)
	rejectEmployeeRoutes(t, d, session)
	call("GET", space+"overview", "", token, 401)
	view := call("GET", space+"overview", "", session, 200).(map[string]any)
	if len(view) != 6 {
		t.Fatal("公开顶层字段变化")
	}
	for _, k := range []string{"activeDeliveries", "coveredAssets", "entitlements", "recentTickets"} {
		if len(view[k].([]any)) != 1 {
			t.Fatal(k)
		}
	}
	b, err := json.Marshal(view)
	check(err)
	if strings.Contains(string(b), "内部") {
		t.Fatal("泄露内部工单内容")
	}
	flags.off["consign.ticket400"], flags.off["consign.pmpDelivery"] = true, true
	view = call("GET", space+"overview", "", session, 200).(map[string]any)
	for _, k := range []string{"activeDeliveries", "entitlements", "recentTickets"} {
		if len(view[k].([]any)) != 0 {
			t.Fatal(k)
		}
	}
	const inquiry = `{"inquiryType":"expansion","assetIds":["client-device"],"contactName":"周工","requirementNote":"新增终端"}`
	call("POST", space+"inquiries", strings.Replace(inquiry, "client-device", "unknown", 1), session, 400)
	run("UPDATE crm_customers SET owner_id='new-sales' WHERE id='crm:002082'")
	submitted := call("POST", space+"inquiries", inquiry, session, 200).(map[string]any)
	var count int
	check(tx.Raw(`SELECT count(*) FROM pub_client_inquiries i JOIN sal_leads l ON i.generated_lead_id=l.id JOIN sys_notifications n ON n.biz_id=i.id
 WHERE i.id=? AND l.owner_id='new-sales' AND l.status='跟进中' AND n.user_id=l.owner_id AND l.customer_id=i.customer_id`, submitted["inquiryId"]).Row().Scan(&count))
	if count != 1 {
		t.Fatal("询价未分配给当前销售")
	}
	flags.off["sales.leads"] = true
	bypass := call("POST", space+"inquiries", inquiry, session, 200).(map[string]any)
	check(tx.Raw("SELECT count(*) FROM pub_client_inquiries i JOIN sys_notifications n ON n.biz_id=i.id WHERE i.id=? AND i.generated_lead_id='' AND n.user_id='new-sales'", bypass["inquiryId"]).Row().Scan(&count))
	if count != 1 {
		t.Fatal("关闭线索后询价或通知丢失")
	}
	run("UPDATE crm_customer_contacts SET status='离职' WHERE customer_id='crm:002082'")
	call("GET", space+"overview", "", session, 401)
	run("UPDATE crm_customer_contacts SET status='在职' WHERE customer_id='crm:002082'")
	actor.ID = "new-sales"
	call("DELETE", grantPath+"s/"+grant["grantId"].(string), "", "", 200)
	call("GET", space+"overview", "", session, 401)
	call("POST", path, good, "", 401)
}
