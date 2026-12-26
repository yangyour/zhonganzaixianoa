package sales

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type service struct{ deps *shared.Deps }

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	s := service{deps}
	sales := r.Group("/sales", func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
			return
		}
		if deps.Perm == nil || deps.Features == nil {
			response.Forbidden(c, "权限服务不可用")
			c.Abort()
		}
	})
	access := func(feature, action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			if !deps.Features.IsEnabled(c.Request.Context(), feature) || !deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), feature, action) {
				response.Forbidden(c, "无权执行此操作")
				c.Abort()
			}
		}
	}
	leads := sales.Group("/leads")
	leads.GET("", access("sales.leads", "view"), s.listLeads)
	leads.POST("", access("sales.leads", "create"), s.addLead)
	leads.POST("/:id/comments", access("sales.leads", "comment"), s.addComment)
	leads.POST("/:id/claim", access("sales.leads", "claim"), s.claimLead)
	leads.POST("/:id/return", access("sales.leads", "claim"), s.returnLead)
	leads.POST("/:id/convert", access("sales.leads", "convert"), access("sales.projects", "create"), s.addProject)
	projects := sales.Group("/projects")
	projects.GET("/board", access("sales.projects", "view"), s.board)
	projects.POST("", access("sales.projects", "create"), s.addProject)
	projects.PATCH("/:id/quick-strategy", access("sales.projects", "update"), s.quickStrategy)
	projects.PATCH("/:id", access("sales.projects", "update"), s.quickStrategy)
	sales.GET("/funnel", access("sales.projects", "view"), s.getFunnel)
	sales.GET("/warnings", access("sales.projects", "view"), s.warnings)
}
