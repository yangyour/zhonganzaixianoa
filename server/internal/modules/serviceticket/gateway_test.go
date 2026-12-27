package serviceticket

import (
	"crypto/hmac"
	"crypto/sha256"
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
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/shared"
)

// 真实 HTTP 只发往进程内随机端口，配置地址不参与解析。
type loopbackTransport struct{ host string }

func (l loopbackTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	q := req.Clone(req.Context())
	q.URL.Scheme, q.URL.Host = "http", l.host
	return http.DefaultTransport.RoundTrip(q)
}

func TestConfiguredTicketGateways(t *testing.T) {
	if os.Getenv("BE12_POSTGRES") != "1" {
		t.Skip("requires isolated PostgreSQL schema")
	}
	deps := *fixture(t)
	d := &deps
	d.Redis = nil
	// fixture 的用户表仅供服务工单反查，管理模块需要完整组织表。
	must(t, d.DB.Exec("ALTER TABLE sys_users RENAME TO fixture_users").Error)
	for _, file := range []string{"003_org_dict_audit", "026_external_configs", "040_external_service_types"} {
		raw, err := os.ReadFile("../../../migrations/" + file + ".sql")
		must(t, err)
		must(t, d.DB.Exec(string(raw)).Error)
	}
	t.Setenv("OA_LEGACY_DIR", "../../../../docs/legacy-raw-data")
	t.Setenv("OA_OAUTH_KEY", uuid.NewString())
	r := router(d)
	admin := gin.New()
	admin.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:admin", IsAdmin: true}) })
	must(t, org.NewModule(&shared.Deps{DB: d.DB}).RegisterRoutes(admin.Group("")))
	token, sign := uuid.NewString(), uuid.NewString()
	t.Setenv("WECOM_WEBHOOK_SECRET", uuid.NewString())
	t.Setenv("MSP_WEBHOOK_SECRET", uuid.NewString())
	save := func(kind, code, auth string) {
		body, _ := json.Marshal(gin.H{"code": code, "name": kind, "serviceType": kind, "authType": auth, "provider": "隔离对端", "enabled": true, "endpoint": "https://service.invalid/" + code, "apiKeyPlain": token, "apiSecretPlain": sign})
		w := httptest.NewRecorder()
		admin.ServeHTTP(w, httptest.NewRequest("POST", "/admin/system/external-configs", strings.NewReader(string(body))))
		if w.Code != 200 || strings.Contains(w.Body.String(), sign) || strings.Contains(w.Body.String(), token) {
			t.Fatal("configuration not saved or secret exposed", w.Code)
		}
	}
	save(ocrService, "ocr", "API Key")
	save(wecomService, "wecom", "HMAC-SHA256")
	save(mspService, "msp", "内网令牌")
	var images, replies, dispatches atomic.Int32
	var mspID, replyID atomic.Value
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		raw, err := io.ReadAll(q.Body)
		if err != nil || q.Method != "POST" {
			t.Error("unexpected request")
		}
		key := q.Header.Get("Idempotency-Key")
		switch q.URL.Path {
		case "/ocr":
			images.Add(1)
			if q.Header.Get("X-API-Key") != token || q.Header.Get("Content-Type") != "image/png" || len(raw) != 8 {
				t.Error("invalid OCR request")
			}
			fmt.Fprint(w, `{"text":"型号：USG6500 SN: HW-999 断网"}`)
		case "/wecom":
			mac := hmac.New(sha256.New, []byte(sign))
			mac.Write([]byte(q.Header.Get("X-Timestamp") + "."))
			mac.Write(raw)
			var data struct{ ReplyID, ChatID, Text string }
			if q.Header.Get("X-Signature") != hex.EncodeToString(mac.Sum(nil)) || json.Unmarshal(raw, &data) != nil || data.ChatID != "chat" || data.Text != "已受理" || key == "" || data.ReplyID != key {
				t.Error("invalid reply")
			}
			if replies.Add(1) == 1 {
				replyID.Store(key)
				fmt.Fprint(w, `{"success":false}`)
				return
			}
			if replyID.Load() != key {
				t.Error("reply ID changed")
			}
			fmt.Fprintf(w, `{"accepted":true,"replyId":%q}`, key)
		case "/msp":
			if q.Header.Get("Authorization") != "Bearer "+token || key == "" {
				t.Error("missing MSP authentication")
			}
			if dispatches.Add(1) == 1 {
				mspID.Store(key)
				w.WriteHeader(503)
				return
			}
			if mspID.Load() != key {
				t.Error("dispatch ID changed")
			}
			fmt.Fprint(w, `{"externalTicketId":"EXT-7","customerId":"crm:002082"}`)
		default:
			t.Error("unexpected endpoint")
		}
	}))
	defer peer.Close()
	old := managedTransport
	managedTransport = loopbackTransport{peer.Listener.Addr().String()}
	defer func() { managedTransport = old }()
	mockOCR(t, d)
	send := func(path, body, key string, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := request(r, "POST", path, body, key)
		if w.Code != want {
			t.Fatalf("%s got %d want %d", path, w.Code, want)
		}
		return w
	}
	image := `{"msg_id":"image-1","chat_id":"chat","imageBase64":"iVBORw0KGgo="}`
	send("/wecom/webhook", image, os.Getenv("WECOM_WEBHOOK_SECRET"), 401)
	ticket := result[Ticket](t, send("/wecom/webhook", image, sign, 200))
	send("/wecom/webhook", image, sign, 200)
	if ticket.CustomerID != "crm:002082" || ticket.SNCode != "HW-999" || ticket.OCRExtractedJSON.Fault != "断网" || images.Load() != 1 {
		t.Fatal("duplicate OCR or incorrect ticket")
	}
	path := "/400/" + ticket.ID + "/reply-wecom"
	send(path, `{"text":"已受理"}`, "", 503)
	retry := fmt.Sprintf(`{"text":"已受理","replyId":%q}`, replyID.Load())
	send(path, retry, "", 202)
	send(path, retry, "", 202)
	var pending Ticket
	must(t, d.DB.Where("id=?", ticket.ID).Take(&pending).Error)
	if pending.FirstRespondedAt != nil {
		t.Fatal("queue acceptance was counted as delivery")
	}
	receipt := fmt.Sprintf(`{"replyId":%q,"chatId":"chat","ticketId":%q,"delivered":true}`, replyID.Load(), ticket.ID)
	send("/wecom/receipt", receipt, "wrong", 401)
	send("/wecom/receipt", strings.Replace(receipt, `"chat"`, `"other"`, 1), sign, 404)
	send("/wecom/receipt", receipt, sign, 200)
	send("/wecom/receipt", strings.Replace(receipt, "true", "false", 1), sign, 200)
	var delivered Ticket
	must(t, d.DB.Where("id=?", ticket.ID).Take(&delivered).Error)
	if delivered.FirstRespondedAt == nil {
		t.Fatal("missing first response on confirmed delivery")
	}
	if result[reply](t, send(path, retry, "", 200)).PushStatus != "已回推" || replies.Load() != 2 {
		t.Fatal("duplicate send or invalid receipt")
	}
	send("/msp/dispatch", `{"customerId":"crm:002082","eventType":"威胁处置","title":"网络告警"}`, "", 503)
	path = "/msp/" + mspID.Load().(string) + "/retry"
	out := result[mspTicket](t, send(path, "{}", "", 200))
	send(path, "{}", "", 200)
	if out.ExternalTicketID != "EXT-7" || dispatches.Load() != 2 {
		t.Fatal("duplicate dispatch")
	}
	requestBody := `{"externalTicketId":"EXT-7","customerId":"crm:002082","status":"CLOSED","workHours":3.25}`
	send("/msp/webhook", requestBody, os.Getenv("MSP_WEBHOOK_SECRET"), 401)
	in := result[mspTicket](t, send("/msp/webhook", requestBody, sign, 200))
	if in.ID != out.ID || in.Status != "已闭环" || in.WorkHours != 3.25 {
		t.Fatal("MSP callback disconnected")
	}
	must(t, d.DB.Exec("UPDATE sys_external_configs SET enabled=false").Error)
	send("/wecom/webhook", image, sign, 503)
	send("/wecom/webhook", image, os.Getenv("WECOM_WEBHOOK_SECRET"), 503)
	send("/wecom/parse-screenshot", image, "", 503)
	if images.Load() != 1 {
		t.Fatal("disabled gateway sent data")
	}
}
