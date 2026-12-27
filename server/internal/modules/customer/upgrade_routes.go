package customer

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (h handler) registerUpgrades(r, g *gin.RouterGroup) {
	archive := g.Group("", rbac.RequireMenu(h.Deps, "basics", "bas-crm", "clientArchive"))
	archive.POST("/parse-license-text", h.parseLicense)
	archive.GET("/:id/annual-service-report-pdf", h.annualReport)
	archive.GET("/public-sea", h.publicSea)
	archive.POST("/public-sea/:id/claim", h.claimSea)
	archive.POST("/:id/claim-public-sea", h.claimSea)

	admin := r.Group("/admin/crm", func(c *gin.Context) {
		u := shared.CurrentUser(c)
		if u == nil || u.ID == "" {
			c.Abort()
			response.Unauthorized(c, "请先登录")
			return
		}
		if !u.IsAdmin || !h.enabled(c, "basics.customer") {
			c.Abort()
			response.Forbidden(c, "无权管理公海策略")
		}
	})
	admin.GET("/public-sea-policies", h.seaPolicies)
	admin.PUT("/public-sea-policies", h.seaPolicies)
}
