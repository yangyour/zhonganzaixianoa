package serviceticket

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// RegisterRoutes 接入带用户上下文的路由组。外部网关回调还必须单独验签。
func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	RegisterRoutesWithWebhooks(r, r, deps)
}

// RegisterRoutesWithWebhooks 只有验签回调使用网关入口，员工接口仍须通过登录校验。
func RegisterRoutesWithWebhooks(authed, public *gin.RouterGroup, deps *shared.Deps) {
	s := service{deps}
	group := func(r *gin.RouterGroup) *gin.RouterGroup {
		return r.Group("/service-tickets", func(c *gin.Context) {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 12<<20)
		}, s.feature("consign.ticket400", "400 工单"))
	}
	callbacks := group(public)
	g := group(authed)
	wecom := s.feature("integration.wecomTicket", "企微工单")
	msp := s.feature("integration.msp", "MSP 服务")
	callbacks.POST("/alerts/webhook", s.signed("alert_webhook", "ALERT_WEBHOOK_SECRET"), s.alert)
	callbacks.POST("/wecom/webhook", wecom, s.signed(wecomService, "WECOM_WEBHOOK_SECRET"), s.webhook)
	callbacks.POST("/wecom/receipt", wecom, s.signed(wecomService, "WECOM_WEBHOOK_SECRET"), s.receipt)
	callbacks.POST("/msp/webhook", msp, s.signed(mspService, "MSP_WEBHOOK_SECRET"), s.mspWebhook)
	g.Use(func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
		} else if deps.Perm == nil {
			response.Forbidden(c, "无法核对客户权限")
			c.Abort()
		}
	})
	g.POST("/alerts/simulate", s.alert)
	g.GET("/entitlements", s.entitlements)
	g.POST("/entitlements", s.createEntitlement)
	g.POST("/entitlements/:id/consume", s.consume)
	g.POST("/entitlements/:id/convert-upsell", s.feature("sales.leads", "销售线索"), s.convertUpsell)
	g.GET("/400", list[Ticket](s, "created_at DESC, id"))
	g.POST("/400", s.create)
	g.GET("/400/:id", list[Ticket](s, "id"))
	g.PUT("/400", s.advance)
	g.PUT("/400/:id", s.advance)
	g.POST("/400/:id/reply-wecom", wecom, s.replyWecom)
	g.POST("/wecom/parse-screenshot", wecom, s.preview)
	g.GET("/wecom/bindings", wecom, list[binding](s, "group_name, id"))
	g.POST("/wecom/bindings", wecom, s.bind)
	g.GET("/inspections", list[inspection](s, "scheduled_date DESC, id"))
	g.POST("/inspections", s.saveInspection)
	g.GET("/inspections/:id", list[inspection](s, "id"))
	g.PUT("/inspections/:id", s.saveInspection)
	g.DELETE("/inspections/:id", s.deleteInspection)
	g.GET("/msp", msp, list[mspTicket](s, "synced_at DESC, id"))
	g.POST("/msp/dispatch", msp, s.dispatch)
	g.POST("/msp/:id/retry", msp, s.retryMSP)
}

func (s service) feature(key, label string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if s.deps.Features == nil || !s.deps.Features.IsEnabled(c.Request.Context(), key) {
			response.Forbidden(c, label+"未启用")
			c.Abort()
		}
	}
}

// 对接网关转发的 JSON。X-Signature = hex(HMAC-SHA256(secret, X-Timestamp+"."+原始请求体))。
func (s service) signed(kind, secretName string) gin.HandlerFunc {
	return func(c *gin.Context) {
		key := os.Getenv(secretName)
		if cfg, err := org.LoadExternalGateway(s.db(c), kind); err != nil {
			key = ""
		} else if cfg != nil {
			key = cfg.Secret
		}
		if key == "" {
			response.Fail(c, 503, 50301, "回调尚未配置")
			c.Abort()
			return
		}
		ts := c.GetHeader("X-Timestamp")
		sec, err := strconv.ParseInt(ts, 10, 64)
		now := time.Now().Unix()
		if err != nil || sec < now-300 || sec > now+300 {
			response.Unauthorized(c, "回调时间无效")
			c.Abort()
			return
		}
		raw, err := io.ReadAll(c.Request.Body)
		if err != nil {
			response.BadRequest(c, "无法读取回调")
			c.Abort()
			return
		}
		mac := hmac.New(sha256.New, []byte(key))
		mac.Write([]byte(ts + "."))
		mac.Write(raw)
		sig, err := hex.DecodeString(c.GetHeader("X-Signature"))
		if err != nil || !hmac.Equal(sig, mac.Sum(nil)) {
			response.Unauthorized(c, "回调签名无效")
			c.Abort()
			return
		}
		c.Request.Body = io.NopCloser(bytes.NewReader(raw))
	}
}
