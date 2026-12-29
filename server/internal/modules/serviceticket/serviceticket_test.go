package serviceticket

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/minio/minio-go/v7"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/shared"
)

type permissions struct{ shared.PermissionEnforcer }

func (permissions) ApplyDataScope(db *gorm.DB, u *shared.AuthUser, _ shared.ScopeColumns) *gorm.DB {
	return db.Where("owner_id = ?", u.ID)
}
func (permissions) HasAction(_ context.Context, _ *shared.AuthUser, r, a string) bool {
	return r == "integration.wecomTicket" && a == "bind"
}

type features struct {
	shared.FeatureChecker
	off string
}

func (f features) IsEnabled(_ context.Context, key string) bool { return key != f.off }

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// 默认使用内存库。远端设置 BE12_POSTGRES=1 时，所有连接仅使用本次测试的独立 schema。
func fixture(t *testing.T) *shared.Deps {
	t.Helper()
	d := &shared.Deps{Features: features{}, Perm: permissions{}}
	pg := os.Getenv("BE12_POSTGRES") == "1"
	var err error
	var schema string
	if pg {
		cfg := config.Load()
		if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.RedisKeyPrefix != "zhonganoa:" || cfg.RedisDB != 6 {
			t.Fatal("非 OA 测试环境")
		}
		schema = "be12_" + strings.ReplaceAll(uuid.NewString(), "-", "")
		conn, err := pgx.ParseConfig(fmt.Sprintf("host=%s port=%s user=%s dbname=%s sslmode=%s TimeZone=Asia/Shanghai search_path=%s", cfg.PGHost, cfg.PGPort, cfg.PGUser, cfg.PGDatabase, cfg.PGSSLMode, schema))
		must(t, err)
		conn.Password = cfg.PGPassword
		d.DB, err = gorm.Open(postgres.New(postgres.Config{Conn: stdlib.OpenDB(*conn)}), &gorm.Config{})
		must(t, err)
		d.Cfg = cfg
		d.Redis, err = infra.ConnectRedis(cfg)
		must(t, err)
		t.Cleanup(func() { d.Redis.Close() })
	} else {
		d.DB, err = gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
		must(t, err)
	}
	db := d.DB
	db.Logger = logger.Default.LogMode(logger.Silent)
	pool, err := db.DB()
	must(t, err)
	t.Cleanup(func() { pool.Close() })
	exec := func(query string, args ...any) { t.Helper(); must(t, db.Exec(query, args...).Error) }
	if pg {
		pool.SetMaxOpenConns(6)
		exec("CREATE SCHEMA " + schema)
		t.Cleanup(func() {
			if err := db.Exec("DROP SCHEMA " + schema + " CASCADE").Error; err != nil {
				t.Error(err)
			}
		})
		var current string
		must(t, db.Raw("SELECT current_schema()").Scan(&current).Error)
		if current != schema {
			t.Fatal("schema 未隔离")
		}
	} else {
		pool.SetMaxOpenConns(1)
	}
	exec("CREATE TABLE sys_users(id text PRIMARY KEY,name text,status text)")
	exec("INSERT INTO sys_users VALUES ('eng','实施人员','active'),('former','已离职','disabled')")
	exec("CREATE TABLE crm_customers(id text PRIMARY KEY,name text,owner_id text)")
	exec("INSERT INTO crm_customers VALUES ('crm:002082','思乐数据','u'),('other','其他客户','v')")
	exec("CREATE TABLE crm_customer_assets(sn_code text PRIMARY KEY,customer_id text,vendor_brand text,service_end date)")
	if pg {
		raw, err := os.ReadFile("../../../migrations/012_consign_tickets_wecom_msp.sql")
		must(t, err)
		exec(string(raw))
		exec(string(raw))
		change, e := os.ReadFile("../../../migrations/029_serviceticket_records.sql")
		must(t, e)
		exec(string(change))
		exec(string(change))
		source, e := os.ReadFile("../../../migrations/045_msp_ticket_source.sql")
		must(t, e)
		exec(string(source))
		exec(string(source))
		details, e := os.ReadFile("../../../migrations/077_msp_support_details.sql")
		must(t, e)
		exec(string(details))
		exec(string(details))
		sla, e := os.ReadFile("../../../migrations/055_delivery_sla_crm_rules.sql")
		must(t, e)
		exec(string(sla))
		exec(string(sla))
		var count int64
		must(t, db.Model(&Ticket{}).Count(&count).Error)
		if count != 1 {
			t.Fatalf("种子工单数 %d", count)
		}
	} else {
		must(t, db.AutoMigrate(&Ticket{}, &binding{}, &reply{}, &inspection{}, &mspTicket{}))
		exec("CREATE TABLE srv_webhook_idempotency(source text,msg_id text,ticket_id text,UNIQUE(source,msg_id))")
	}
	if pg {
		for _, file := range []string{"068_msp_service_entitlements", "069_aiops_alert_dedup_and_runbooks"} {
			raw, err := os.ReadFile("../../../migrations/" + file + ".sql")
			must(t, err)
			exec(string(raw))
			exec(string(raw))
		}
	} else {
		must(t, db.AutoMigrate(&entitlement{}, &usage{}))
		exec("ALTER TABLE crm_customers ADD COLUMN tenant_id text NOT NULL DEFAULT 'default'")
		exec("ALTER TABLE crm_customer_assets ADD COLUMN tenant_id text NOT NULL DEFAULT 'default'")
		exec("ALTER TABLE sys_users ADD COLUMN tenant_id text NOT NULL DEFAULT 'default'")
	}
	exec("INSERT INTO srv_wecom_group_bindings(id,chat_id,group_name,customer_id,customer_name,channel_name,default_assignee_id,active) VALUES ('b','chat','服务群','crm:002082','思乐数据','直客','eng',true)")
	return d
}

func router(d *shared.Deps) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		if !strings.HasSuffix(c.Request.URL.Path, "/webhook") {
			c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "u", Name: "工程师"})
		}
	})
	RegisterRoutes(r.Group(""), d)
	return r
}

func request(r http.Handler, method, path, body, key string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "/service-tickets"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		stamp := strconv.FormatInt(time.Now().Unix(), 10)
		mac := hmac.New(sha256.New, []byte(key))
		mac.Write([]byte(stamp + "." + body))
		req.Header.Set("X-Timestamp", stamp)
		req.Header.Set("X-Signature", hex.EncodeToString(mac.Sum(nil)))
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func result[T any](t *testing.T, w *httptest.ResponseRecorder) T {
	t.Helper()
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	var res struct{ Data T }
	must(t, json.Unmarshal(w.Body.Bytes(), &res))
	return res.Data
}

func TestExtract(t *testing.T) {
	for _, tc := range []struct{ text, sn, model, code, fault string }{
		{"Deny rule #4081 / AF-2000-FH2130B / SN 210235A1H1X17B000167", "210235A1H1X17B000167", "AF-2000-FH2130B", "4081", "Deny rule"},
		{"型号：USG6500 序列号：HW-8888 错误码：E102 连接超时", "HW-8888", "USG6500", "E102", "连接超时"},
		{"S/N: IPG-882910421 设备离线", "IPG-882910421", "", "", "离线"},
		{"普通消息", "", "", "", ""},
	} {
		x := extract(tc.text)
		if x.SNCode != tc.sn || x.Model != tc.model || x.ErrorCode != tc.code || x.Fault != tc.fault {
			t.Errorf("%q: %+v", tc.text, x)
		}
	}
}

func TestWecomWebhookIdempotency(t *testing.T) {
	d := fixture(t)
	r := router(d)
	key, msg := uuid.NewString(), uuid.NewString()
	t.Setenv("WECOM_WEBHOOK_SECRET", key)
	body := fmt.Sprintf(`{"msg_id":%q,"chat_id":"chat","text":"AF-2000-FH2130B SN: SF-AF-123 离线"}`, msg)
	send := func(data, secret string) *httptest.ResponseRecorder {
		return request(r, "POST", "/wecom/webhook", data, secret)
	}
	if send(body, "wrong").Code != 401 {
		t.Fatal("错误签名未拒绝")
	}
	if send(strings.Replace(body, `"chat"`, `"missing"`, 1), key).Code != 404 {
		t.Fatal("未绑定的群应回滚")
	}
	const n = 12
	var wg sync.WaitGroup
	responses := make([]*httptest.ResponseRecorder, n)
	for i := range responses {
		wg.Add(1)
		go func(i int) { defer wg.Done(); responses[i] = send(body, key) }(i)
	}
	wg.Wait()
	first := result[Ticket](t, responses[0])
	if first.ID == "" || first.CustomerID != "crm:002082" || first.AssigneeID != "eng" || first.ChannelName != "直客" || first.SNCode != "SF-AF-123" || first.OCRExtractedJSON.Fault != "离线" {
		t.Fatalf("%+v", first)
	}
	for _, w := range append(responses, send(body, key)) {
		if got := result[Ticket](t, w); got.ID != first.ID {
			t.Fatalf("重复建单 %s / %s", got.ID, first.ID)
		}
	}
	var count int64
	must(t, d.DB.Model(&Ticket{}).Where("wecom_msg_id = ?", msg).Count(&count).Error)
	if count != 1 {
		t.Fatalf("工单数 %d", count)
	}
	if d.Redis != nil {
		k := d.RedisKey("wecom_msg:" + msg)
		t.Cleanup(func() {
			if err := d.Redis.Del(context.Background(), k).Err(); err != nil {
				t.Error(err)
			}
		})
		if d.Redis.TTL(context.Background(), k).Val() <= 0 {
			t.Fatal("未设置 Redis 短期锁")
		}
		must(t, d.Redis.Del(context.Background(), k).Err())
		if result[Ticket](t, send(body, key)).ID != first.ID {
			t.Fatal("锁过期后重复建单")
		}
	}
	replyPath := "/service-tickets/400/" + first.ID + "/reply-wecom"
	keyReply := uuid.NewString()
	sendReply := func(content string, status int) reply {
		t.Helper()
		req := httptest.NewRequest("POST", replyPath, strings.NewReader(fmt.Sprintf(`{"text":%q}`, content)))
		req.Header.Set("Idempotency-Key", keyReply)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		var envelope struct {
			Code int
			Data reply
		}
		must(t, json.Unmarshal(w.Body.Bytes(), &envelope))
		if w.Code != status || (status >= 400) != (envelope.Code != 0) {
			t.Fatalf("企微回复状态 %d, %d", w.Code, envelope.Code)
		}
		return envelope.Data
	}
	rep := sendReply("已受理", 503)
	if rep.PushStatus != "投递失败" || rep.ID == "" || sendReply("已受理", 503).ID != rep.ID {
		t.Fatal("队列不可用时不能标记成功或重复写回复")
	}
	sendReply("修改内容", 409)
	var stored reply
	must(t, d.DB.Where("id = ?", rep.ID).Take(&stored).Error)
	if stored.PushStatus != rep.PushStatus || stored.Content != "已受理" {
		t.Fatal(stored)
	}
	listed := result[[]Ticket](t, request(r, "GET", "/400?id="+first.ID, "", ""))
	if len(listed) != 1 || listed[0].WecomGroupName != "服务群" || len(listed[0].WecomReplies) != 1 || listed[0].WecomReplies[0].Content != "已受理" {
		t.Fatalf("列表未回传企微群名与回复: %+v", listed)
	}
	// 在隔离库模拟消费者更新回执，同键重试只返回库内状态，不能再次投递。
	for _, tc := range []struct {
		status string
		code   int
	}{{"待投递", 202}, {"已入队", 202}, {"回推失败", 503}, {"已回推", 200}} {
		must(t, d.DB.Model(&reply{}).Where("id=?", rep.ID).Update("push_status", tc.status).Error)
		if got := sendReply("已受理", tc.code); got.PushStatus != tc.status || got.ID != rep.ID {
			t.Fatal("未返回实际回执")
		}
	}
	must(t, d.DB.Model(&reply{}).Where("ticket_id=?", first.ID).Count(&count).Error)
	if count != 1 {
		t.Fatal("重复回复")
	}
	manual := result[Ticket](t, request(r, "POST", "/400", `{"source":"企微群截图","customerName":"思乐数据","chatId":"unbound-chat","title":"人工截图补录","ocrText":"AF-2000-FH2130B 告警"}`, ""))
	if manual.ID == "" || manual.CustomerID != "crm:002082" || manual.WecomChatID != "" {
		t.Fatalf("人工企微截图建单异常: %+v", manual)
	}
	if got := result[[]Ticket](t, request(r, "GET", "/400?keyword=服务群&ticketSource=企业微信群截图", "", "")); len(got) != 1 || got[0].ID != first.ID {
		t.Fatal("群名查询错误")
	}
	must(t, d.DB.Model(&binding{}).Where("chat_id=?", "chat").Updates(map[string]any{"customer_id": "other", "group_name": "迁移后群名"}).Error)
	sendReply("已受理", 404)
	if send(body, key).Code != 404 {
		t.Fatal("迁移群绑定后重复回调泄露旧客户工单")
	}
	if got := result[Ticket](t, request(r, "GET", "/400/"+first.ID, "", "")); got.WecomGroupName != "" {
		t.Fatal("跨客户群名泄漏")
	}
	if d.Cfg != nil && os.Getenv("BE12_MIDDLEWARE") == "1" {
		t.Run("MinIOAndRabbitMQ", func(t *testing.T) { checkMiddleware(t, d, rep) })
	}
}

func TestWarrantyAndProgress(t *testing.T) {
	d := fixture(t)
	d.Features = features{off: "integration.wecomTicket"}
	r := router(d)
	today := time.Now().In(time.FixedZone("CST", 8*3600))
	for _, days := range []int{-1, 0, 1} {
		end := today.AddDate(0, 0, days).Format(time.DateOnly)
		sn := fmt.Sprintf("HW-%d", days)
		must(t, d.DB.Exec("INSERT INTO crm_customer_assets(sn_code,customer_id,vendor_brand,service_end) VALUES (?,'crm:002082','华为',?)", sn, end).Error)
		w := request(r, "POST", "/400", fmt.Sprintf(`{"snCode":%q,"title":"网络异常"}`, sn), "")
		row := result[Ticket](t, w)
		if row.ID == "" || row.WarrantyExpired != (days < 0) || row.SuggestRenewal != (days < 0) || row.ServiceEnd == nil || string(*row.ServiceEnd) != end || row.VendorBrand != "华为" {
			t.Fatalf("过保判断错误 %+v", row)
		}
		if days != -1 {
			continue
		}
		path := "/400/" + row.ID
		if request(r, "PUT", path, `{"assigneeId":"former"}`, "").Code != 404 {
			t.Fatal("inactive assignee")
		}
		assigned := result[Ticket](t, request(r, "PUT", path, `{"assigneeId":"eng","assigneeName":"伪造"}`, ""))
		if assigned.Status != "待受理" || assigned.AssigneeName != "实施人员" {
			t.Fatal(assigned)
		}
		if request(r, "PUT", path, `{"workHours":1.001}`, "").Code != 400 {
			t.Fatal("超精度工时")
		}
		tracked := result[Ticket](t, request(r, "PUT", path, `{"workHours":1.25}`, ""))
		if tracked.Status != "待受理" || tracked.WorkHours != 1.25 || tracked.AssigneeID != "eng" {
			t.Fatal(tracked)
		}
		if request(r, "PUT", "/400/"+row.ID, `{"status":"已关闭"}`, "").Code != 400 {
			t.Fatal("允许跳步")
		}
		for _, status := range []string{"处理中", "待客户确认", "已关闭"} {
			row = result[Ticket](t, request(r, "PUT", "/400", fmt.Sprintf(`{"id":%q,"status":%q,"workHours":2.5}`, row.ID, status), ""))
			if row.Status != status || row.WorkHours != 2.5 {
				t.Fatal(row)
			}
		}
		if row.ClosedAt == nil {
			t.Fatal("缺少关闭时间")
		}
		if request(r, "PUT", path, `{"workHours":0}`, "").Code != 400 {
			t.Fatal("closed ticket changed")
		}
		got := result[Ticket](t, request(r, "GET", path, "", ""))
		if got.AssigneeName != "实施人员" || got.ClosedAt == nil {
			t.Fatal(got)
		}
		filtered := result[[]Ticket](t, request(r, "GET", "/400?keyword=hw--1&ticketSource=400热线&status=完成&brand=华为", "", ""))
		if len(filtered) != 1 || filtered[0].ID != row.ID {
			t.Fatal(filtered)
		}
	}
	if request(r, "POST", "/400", `{"customerId":"other","title":"越权建单"}`, "").Code != 404 {
		t.Fatal("未隔离客户")
	}
	if request(r, "GET", "/wecom/bindings", "", "").Code != 403 {
		t.Fatal("企微开关失效")
	}
}

func TestBindingPreviewAndInspections(t *testing.T) {
	d := fixture(t)
	r := router(d)
	b := result[binding](t, request(r, "POST", "/wecom/bindings", `{"chatId":"new","groupName":"新群","customerId":"crm:002082"}`, ""))
	if !b.Active || b.CustomerName != "思乐数据" {
		t.Fatal(b)
	}
	if request(r, "POST", "/wecom/bindings", `{"chatId":"new","groupName":"新群","customerId":"other"}`, "").Code != 404 {
		t.Fatal("越权改绑")
	}
	mockOCR(t, d)
	preview := result[Ticket](t, request(r, "POST", "/wecom/parse-screenshot", `{"chatId":"new","imageBase64":"iVBORw0KGgo=","text":"photo.png","ocrText":"误导文字"}`, ""))
	if preview.ID != "" || preview.OCRExtractedJSON.Source != "截图辅助识别" || preview.OCRExtractedJSON.Category != "故障处理" || preview.OCRExtractedJSON.Model != "USG6500" || preview.ScreenshotKey == "" {
		t.Fatal(preview)
	}
	preview.Title = "防火墙断网"
	confirmed, err := json.Marshal(preview)
	must(t, err)
	ticket := result[Ticket](t, request(r, "POST", "/400", string(confirmed), ""))
	if ticket.ID == "" || ticket.OCRExtractedJSON != preview.OCRExtractedJSON || ticket.ScreenshotKey != preview.ScreenshotKey || ticket.Title != preview.Title || ticket.WecomChatID != "new" {
		t.Fatal(ticket)
	}
	row := result[inspection](t, request(r, "POST", "/inspections", `{"customerId":"crm:002082","title":"巡检","scheduledDate":"2026-12-26"}`, ""))
	row = result[inspection](t, request(r, "PUT", "/inspections/"+row.ID, `{"status":"巡检中","snCode":"ABC_123","brand":"华为","report":"例行检查"}`, ""))
	if row.Title != "巡检" || row.ScheduledDate != "2026-12-26" || row.CustomerID != "crm:002082" {
		t.Fatal(row)
	}
	if request(r, "PUT", "/inspections/"+row.ID, `{"customerId":"other"}`, "").Code != 404 {
		t.Fatal("cross-customer update")
	}
	if rows := result[[]inspection](t, request(r, "GET", "/inspections?keyword=ABC_&status=进行中", "", "")); len(rows) != 1 || rows[0].Brand != "华为" || rows[0].SNCode != "ABC_123" {
		t.Fatal(rows)
	}
	row.Status = "已完成"
	data, err := json.Marshal(row)
	must(t, err)
	updated := result[inspection](t, request(r, "PUT", "/inspections/"+row.ID, string(data), ""))
	if updated.Status != "已完成" {
		t.Fatal(updated)
	}
	path := "/inspections?id=" + row.ID
	if len(result[[]inspection](t, request(r, "GET", path, "", ""))) != 1 {
		t.Fatal("巡检查询失败")
	}
	result[any](t, request(r, "DELETE", "/inspections/"+row.ID, "", ""))
	if len(result[[]inspection](t, request(r, "GET", path, "", ""))) != 0 {
		t.Fatal("巡检删除失败")
	}
}

func TestMSP(t *testing.T) {
	d := fixture(t)
	d.Features = features{off: "integration.msp"}
	r := router(d)
	for _, p := range []string{"/msp", "/msp/dispatch", "/msp/webhook"} {
		method := "POST"
		if p == "/msp" {
			method = "GET"
		}
		if w := request(r, method, p, "", ""); w.Code != 403 || !strings.Contains(w.Body.String(), "未启用") {
			t.Fatal(w.Body.String())
		}
	}
	d.Features = features{}
	token := uuid.NewString()
	t.Setenv("MSP_API_TOKEN", token)
	t.Setenv("MSP_WEBHOOK_SECRET", token)
	mockGateway(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+token {
			t.Error("派单未认证")
		}
		fmt.Fprint(w, `{"externalTicketId":"msp-1"}`)
	})
	t.Setenv("MSP_DISPATCH_URL", "https://dispatch.invalid")
	out := result[mspTicket](t, request(r, "POST", "/msp/dispatch", `{"customerId":"crm:002082","eventType":"威胁处置","title":"服务器异常","engineerName":"工程师","severity":"紧急"}`, ""))
	if out.ExternalTicketID != "msp-1" || out.Direction != "outbound" {
		t.Fatal(out)
	}
	convert := func(cid string) *httptest.ResponseRecorder {
		return request(r, "POST", "/400", fmt.Sprintf(`{"mspTicketId":%q,"customerId":%q,"vendorBrand":"假品牌"}`, out.ID, cid), "")
	}
	if convert("other").Code != 400 {
		t.Fatal("跨客户转建")
	}
	first := result[Ticket](t, convert(out.CustomerID))
	if first.Source != "MSP平台联动" || first.VendorBrand != "" || first.CustomerID != out.CustomerID || result[Ticket](t, convert(out.CustomerID)).ID != first.ID {
		t.Fatal("MSP 转建来源或去重错误")
	}
	d.Features = features{off: "integration.msp"}
	if convert(out.CustomerID).Code != 403 {
		t.Fatal("MSP 关闭后仍允许转建")
	}
	d.Features = features{}
	body := `{"externalTicketId":"msp-1","customerId":"crm:002082","eventType":"威胁处置","status":"已闭环","workHours":4.25}`
	for i := 0; i < 2; i++ {
		in := result[mspTicket](t, request(r, "POST", "/msp/webhook", body, token))
		if in.ID != out.ID || in.Direction != "inbound" {
			t.Fatal(in)
		}
	}
	if request(r, "POST", "/msp/webhook", strings.Replace(body, "crm:002082", "other", 1), token).Code != 400 {
		t.Fatal("允许跨客户覆盖")
	}
	rows := result[[]mspTicket](t, request(r, "GET", "/msp?customerId=crm:002082", "", ""))
	if len(rows) != 1 || rows[0].WorkHours != 4.25 || rows[0].Status != "已闭环" || rows[0].Title != "服务器异常" || rows[0].EngineerName != "工程师" || rows[0].Severity != "紧急" {
		t.Fatal(rows)
	}
}

func TestSignedGateways(t *testing.T) {
	d := fixture(t)
	r := gin.New()
	authed := r.Group("", func(c *gin.Context) { c.AbortWithStatus(401) })
	RegisterRoutesWithWebhooks(authed, r.Group(""), d)
	token := uuid.NewString()
	t.Setenv("MSP_WEBHOOK_SECRET", token)
	t.Setenv("WECOM_WEBHOOK_SECRET", token)
	for _, path := range []string{"/400", "/inspections", "/msp", "/wecom/bindings"} {
		if request(r, "GET", path, "", token).Code != 401 {
			t.Fatalf("员工接口绕过登录 %s", path)
		}
	}
	if request(r, "POST", "/msp/dispatch", "{}", token).Code != 401 {
		t.Fatal("派发绕过登录")
	}
	for _, path := range []string{"/msp/webhook", "/wecom/webhook"} {
		if request(r, "POST", path, "{}", "invalid").Code != 401 {
			t.Fatal("未拒绝错误签名")
		}
	}
	if request(r, "POST", "/wecom/webhook", "{}", token).Code != 400 {
		t.Fatal("企微回调未通过验签")
	}
	const endpoint = "/msp/webhook"
	send := func(fields string) *httptest.ResponseRecorder {
		return request(r, "POST", endpoint, `{"externalTicketId":"t1","customerId":"crm:002082",`+fields+"}", token)
	}
	if send(`"workHours":1`).Code != 404 {
		t.Fatal("缺少原单仍写入")
	}
	first := result[mspTicket](t, send(`"eventType":"安全事件","workHours":2.5,"status":"处理中"`))
	closed := result[mspTicket](t, send(`"status":"CLOSED"`))
	if first.ID == "" || closed.ID != first.ID || closed.EventType != "安全事件" || closed.WorkHours != 2.5 || closed.Status != "已闭环" {
		t.Fatal("状态回调未保留原记录")
	}
	if send(`"workHours":0.001`).Code != 400 {
		t.Fatal("超精度工时")
	}
	late := result[mspTicket](t, send(`"status":"处理中","workHours":0.25`))
	if late.Status != "已闭环" || late.WorkHours != closed.WorkHours || !late.SyncedAt.Equal(closed.SyncedAt) {
		t.Fatal("过期回调覆盖闭环记录")
	}
	replay := result[mspTicket](t, send(`"status":"已完成"`))
	corrected := result[mspTicket](t, send(`"workHours":0`))
	if corrected.WorkHours != 0 || corrected.Status != "已闭环" || !closed.SyncedAt.Equal(replay.SyncedAt) || !closed.SyncedAt.Equal(corrected.SyncedAt) {
		t.Fatal("闭环日期或更正工时有误")
	}
	rows := result[[]mspTicket](t, request(router(d), "GET", "/msp?customerId=crm:002082&status=已闭环", "", ""))
	if len(rows) != 1 || rows[0].WorkHours != 0 || !rows[0].SyncedAt.Equal(closed.SyncedAt) {
		t.Fatal("工时与客户记录不符")
	}
}

func TestPendingMSP(t *testing.T) {
	d := fixture(t)
	r := router(d)
	t.Setenv("MSP_API_TOKEN", "")
	t.Setenv("MSP_DISPATCH_URL", "")
	key := uuid.NewString()
	create := func() mspTicket {
		req := httptest.NewRequest("POST", "/service-tickets/msp/dispatch", strings.NewReader(`{"customerId":"crm:002082","eventType":"漏洞修复","title":"核查补丁","plannedManDays":0.5,"actualManDays":0.25,"assetSn":"SN12","serviceMode":"驻场","contractNo":"c1"}`))
		req.Header.Set("Idempotency-Key", key)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return result[mspTicket](t, w)
	}
	first := create()
	if first.ID == "" || first.ExternalTicketID != "" || first.Status != "待派发" || first.ID != create().ID {
		t.Fatal(first)
	}
	rows := result[[]mspTicket](t, request(r, "GET", "/msp?keyword=核查&customerName=思乐数据", "", ""))
	if len(rows) != 1 || rows[0].ID != first.ID || rows[0].AssetSN != "SN12" || rows[0].ServiceMode != "驻场" || rows[0].ContractNo != "c1" || rows[0].PlannedManDays == nil || *rows[0].PlannedManDays != 0.5 {
		t.Fatal(rows)
	}
}

// 用随机对象和独立队列检查存储与发布确认，不向业务队列投递测试回复。
func checkMiddleware(t *testing.T, d *shared.Deps, r reply) {
	cfg := d.Cfg
	if cfg.MinioBucket != "zhonganoa-files" || cfg.RabbitMQVHost != "/zhonganoa" {
		t.Fatal("非 OA 中间件")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var err error
	d.MinIO, err = infra.ConnectMinIO(cfg)
	must(t, err)
	mockRecognition(t)
	s := service{d}
	data := []byte("\x89PNG\r\n\x1a\n" + uuid.NewString())
	preview, err := s.draft(d.DB.WithContext(ctx), nil, screenshot{ChatID: "chat", Image: data, Text: "离线"})
	must(t, err)
	defer func() {
		if err := d.MinIO.RemoveObject(ctx, cfg.MinioBucket, preview.ScreenshotKey, minio.RemoveObjectOptions{}); err != nil {
			t.Error(err)
		}
	}()
	info, err := d.MinIO.StatObject(ctx, cfg.MinioBucket, preview.ScreenshotKey, minio.StatObjectOptions{})
	must(t, err)
	confirmed, err := s.draft(d.DB.WithContext(ctx), nil, screenshot{ChatID: "chat", ScreenshotKey: preview.ScreenshotKey})
	must(t, err)
	if confirmed.OCRExtractedJSON != preview.OCRExtractedJSON || confirmed.OCRExtractedJSON.Source != "截图辅助识别" {
		t.Fatal("原图识别结果未保留")
	}
	if info.Size != int64(len(data)) {
		t.Fatal("截图长度不符")
	}
	d.RabbitMQ, err = infra.ConnectRabbitMQ(cfg)
	if err != nil {
		t.Fatal("无法连接 OA 消息队列")
	}
	defer d.RabbitMQ.Close()
	ch, err := d.RabbitMQ.Channel()
	must(t, err)
	defer ch.Close()
	queue := "zhonganoa.test.be12." + uuid.NewString()
	defer func() {
		if _, err := ch.QueueDelete(queue, false, false, false); err != nil {
			t.Error(err)
		}
	}()
	r.PushStatus = "已入队"
	must(t, s.enqueue(ctx, queue, r))
	msg, ok, err := ch.Get(queue, true)
	must(t, err)
	if !ok || msg.MessageId != r.ID {
		t.Fatal("消息未入队")
	}
	var got reply
	must(t, json.Unmarshal(msg.Body, &got))
	if got.ChatID != r.ChatID || got.Content != r.Content {
		t.Fatal("回复内容不符")
	}
}
