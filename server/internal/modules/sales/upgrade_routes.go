package sales

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (s service) registerUpgradeRoutes(r, leads, projects *gin.RouterGroup, auth gin.HandlerFunc, access func(string, string) gin.HandlerFunc) {
	leads.POST("/collision-check", access("sales.leads", "view"), s.collisionCheck)
	projects.GET("/weekly-delta", access("sales.projects", "view"), s.weeklyDelta)
	projects.GET("/:id/bidding", access("sales.projects", "view"), s.bidding)
	projects.PUT("/:id/bidding", access("sales.projects", "update"), s.bidding)
	finance := r.Group("/finance/bid-deposits", auth, func(c *gin.Context) {
		ctx, u := c.Request.Context(), shared.CurrentUser(c)
		if !s.deps.Features.IsEnabled(ctx, "commerce.finance") || !s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount") {
			response.Forbidden(c, "无权查看保证金")
			c.Abort()
			return
		}
		action := "verify"
		if c.Request.Method == "GET" {
			action = "view"
		}
		if !s.deps.Perm.HasAction(ctx, u, "commerce.payment", action) {
			if c.Param("id") != "" {
				response.Forbidden(c, "无权核销保证金退款")
				c.Abort()
				return
			}
			projectAction := "update"
			if action == "view" {
				projectAction = "view"
			}
			access("sales.projects", projectAction)(c)
		}
	})
	finance.GET("", s.listDeposits)
	finance.POST("", s.createDeposit)
	finance.POST("/:id/refund", s.refundDeposit)
}
