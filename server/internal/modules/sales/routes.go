package sales

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type service struct{ deps *shared.Deps }

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	s := service{deps}
	auth := func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
			return
		}
		if deps.Perm == nil || deps.Features == nil {
			response.Forbidden(c, "权限服务不可用")
			c.Abort()
		}
	}
	sales := r.Group("/sales", auth)
	access := func(feature, action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			if !deps.Features.IsEnabled(c.Request.Context(), feature) || !deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), feature, action) {
				response.Forbidden(c, "无权执行此操作")
				c.Abort()
			}
		}
	}
	leads := sales.Group("/leads", rbac.RequireMenu(deps, "sales", "sales-core", "projectClueManage"))
	leads.GET("", access("sales.leads", "view"), s.listLeads)
	leads.POST("", access("sales.leads", "create"), s.addLead)
	leads.POST("/:id/comments", access("sales.leads", "comment"), s.addComment)
	leads.POST("/:id/claim", access("sales.leads", "claim"), s.claimLead)
	leads.POST("/:id/return", access("sales.leads", "claim"), s.returnLead)
	leads.POST("/:id/convert", rbac.RequireMenu(deps, "projectManage"), access("sales.leads", "convert"), access("sales.projects", "create"), s.addProject)
	projects := sales.Group("/projects", rbac.RequireMenu(deps, "sales", "sales-core", "projectManage"))
	s.registerUpgradeRoutes(r, leads, projects, auth, access)
	s.registerNextgenRoutes(projects, access)
	projects.GET("/board", access("sales.projects", "view"), s.board)
	projects.POST("", access("sales.projects", "create"), s.addProject)
	projects.PATCH("/:id/quick-strategy", access("sales.projects", "update"), s.quickStrategy)
	projects.PATCH("/:id", access("sales.projects", "update"), s.quickStrategy)
	sales.GET("/funnel", rbac.RequireMenu(deps, "sales", "sales-insight", "projectTargetStep"), access("sales.projects", "view"), s.getFunnel)
	sales.GET("/warnings", rbac.RequireMenu(deps, "sales", "sales-insight", "productDistributionWarn"), access("sales.projects", "view"), s.warnings)
}
