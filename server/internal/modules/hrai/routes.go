package hrai

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func guard(allowed func(*shared.AuthUser) bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := shared.CurrentUser(c)
		if u == nil || u.ID == "" {
			c.Abort()
			response.Unauthorized(c, "请先登录")
			return
		}
		if allowed != nil && !allowed(u) {
			c.Abort()
			response.Forbidden(c, "无权查看或操作")
			return
		}
		c.Next()
	}
}
func (m module) feature(key string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if m.Features == nil || !m.Features.IsEnabled(c.Request.Context(), key) {
			c.Abort()
			response.Forbidden(c, "此功能未开通")
			return
		}
		c.Next()
	}
}

// RegisterRoutes accepts a group carrying the authenticated user. The signed
// callback can also be mounted separately on a public group via FinanceWebhook.
func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	m := module{deps}
	auth := r.Group("", guard(nil))
	core := auth.Group("/hr", m.feature("hr.core"))
	talent := core.Group("", m.feature("hr.talent"))
	hr := guard(isHR)
	admin := guard(func(u *shared.AuthUser) bool { return u.IsAdmin })
	for _, spec := range resources {
		group := core
		if spec.talent {
			group = talent
		}
		if spec.private {
			group = group.Group("", hr)
		}
		path := "/" + spec.path
		h := m.resource(spec)
		group.GET(path, h)
		group.GET(path+"/:id", h)
		group.POST(path, h)
		group.PUT(path+"/:id", h)
		group.DELETE(path+"/:id", h)
	}
	core.GET("/employees/:id/360", m.employee360)
	core.POST("/candidates/:id/onboard", hr, m.onboard)
	core.POST("/employees/:id/offboard-handover", hr, m.offboard)
	core.GET("/salary-adjust", hr, m.salaryHistory)
	core.POST("/salary-adjust", hr, m.adjust)
	talent.GET("/talent-grid", hr, m.grid)
	talent.GET("/roi", hr, m.roi)
	talent.GET("/ai/org-roi", hr, m.roi)
	core.GET("/ai/vendor-cert-radar", m.radar)
	for _, kind := range []string{"iron-triangle-recommend", "delivery-dispatch-recommend", "offboard-successor-recommend"} {
		core.GET("/ai/"+kind, m.recommend(kind))
	}
	ai := auth.Group("/ai", m.feature("synergy.portal"))
	ai.GET("/agents", m.agents)
	ai.POST("/agents", admin, m.saveAgent)
	ai.PUT("/agents", admin, m.saveAgent)
	ai.PUT("/agents/:id", admin, m.saveAgent)
	ai.GET("/knowledge", m.knowledge)
	ai.POST("/knowledge", m.addKnowledge)
	ai.POST("/chat", m.chat)
	ai.POST("/rag-search", m.chat)
	erp := auth.Group("/integrations/erp", guard(func(u *shared.AuthUser) bool { return u.IsAdmin || hasRole(u, "finance") }))
	erp.GET("/outbox", m.outbox)
	erp.POST("/retry/:id", m.feature(erpFeature), m.retry)
	r.POST("/integrations/finance/webhook", FinanceWebhook(deps))
	m.startERP()
}
