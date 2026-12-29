package delivery

import (
	"strings"

	"github.com/gin-gonic/gin"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type handler struct{ *shared.Deps }

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	h := handler{deps}
	RegisterPublicPortalRoutes(nil, r, deps)
	g := r.Group("/delivery", func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || strings.TrimSpace(u.ID) == "" {
			c.Abort()
			response.Unauthorized(c, "请先登录")
			return
		}
		if deps.Features != nil && !deps.Features.IsEnabled(c.Request.Context(), "consign.pmpDelivery") {
			c.Abort()
			response.Forbidden(c, "未开通项目交付")
		}
	})
	g.GET("/orders", h.list)
	g.GET("/orders/:id", h.list)
	g.POST("/orders", h.create)
	g.PUT("/orders/:id", h.edit)
	g.PUT("/orders/:id/man-days", h.manDays)
	g.DELETE("/orders/:id", h.remove)
	g.POST("/orders/:id/checklist", h.checklist)
	g.PATCH("/orders/:id/checklist", h.checklist)
	g.PATCH("/orders/:id/checklist/:key", h.checklist)
	g.POST("/orders/:id/kcp", h.kcp)
	g.PATCH("/orders/:id/kcp", h.kcp)
	g.PATCH("/orders/:id/kcp/:kcpCode", h.kcp)
	g.POST("/orders/:id/advance", h.advance)
	g.POST("/orders/:id/notify-stakeholders", h.notify)
	g.POST("/orders/:id/stakeholders/notify", h.notify)
	g.POST("/orders/:id/risks", h.risks)
	g.PUT("/orders/:id/assign", h.assign)
	g.PATCH("/orders/:id/tech-lead", h.assign)
	g.POST("/orders/:id/reviews", h.reviews)
	g.POST("/orders/:id/review", h.reviews)
	g.GET("/portal-overview", h.portalOverview)
	g.GET("/stage-templates", h.templates)
	g.PUT("/stage-templates", h.templates)
	g.GET("/analytics", h.stats)
}
