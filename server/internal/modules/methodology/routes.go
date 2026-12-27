package methodology

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	s := service{deps}
	admin := r.Group("/admin/rules", commerce.RuleAccess(true))
	admin.GET("/sets/:key", s.ruleSet)
	admin.PUT("/sets/:key", s.ruleSet)
	admin.GET("/margin-redlines", s.margins)
	admin.POST("/margin-redlines", s.margins)
	admin.PUT("/margin-redlines/:id", s.margins)
	admin.DELETE("/margin-redlines/:id", s.margins)
	r.GET("/rules/public/:key", commerce.RuleAccess(false), s.ruleSet)
	r.GET("/sales/margin-redlines", commerce.RuleAccess(false), s.margins)
	requireAuth := func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
		} else if deps.Perm == nil || deps.Features == nil {
			response.Forbidden(c, "权限服务不可用")
			c.Abort()
		}
	}
	sales := r.Group("/sales", requireAuth)
	feature := func(key string) gin.HandlerFunc {
		return func(c *gin.Context) {
			if !deps.Features.IsEnabled(c.Request.Context(), key) {
				response.Forbidden(c, "此功能未开通")
				c.Abort()
			}
		}
	}
	requireAction := func(resource, action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			if !deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), resource, action) {
				response.Forbidden(c, "无权操作此项目")
				c.Abort()
			}
		}
	}
	projects := sales.Group("", feature("sales.projects"))
	projects.GET("/methodology/config", s.getConfig)
	projects.PUT("/methodology/config", s.putConfig)
	p := projects.Group("/projects/:id", rbac.RequireMenu(deps, "sales", "sales-core", "projectManage"))
	p.GET("/analysis", requireAction("sales.projects", "view"), s.withProject(s.analysis))
	p.GET("/attachments", requireAction("sales.projects", "view"), s.withProject(s.attachments))
	p.GET("/attachments/:file", requireAction("sales.projects", "view"), s.downloadAttachment)
	p.GET("/daily-reports", feature("synergy.dailyReport"), requireAction("sales.projects", "view"), s.withProject(s.reports))
	s.registerUpgradeRoutes(sales, p, feature, requireAction)
	p.Use(requireAction("sales.projects", "update"))
	p.POST("/checkpoints", s.withProject(s.checkpoint))
	p.PUT("/checkpoints", s.withProject(s.checkpoint))
	p.POST("/sales-contract", feature("commerce.salesContract"), requireAction("commerce.salesContract", "edit"), s.startSalesContract)
	p.POST("/advance-stage", s.withProject(s.advanceStage))
	p.PUT("/analysis", s.withProject(s.analysis))
	p.POST("/stage-switch", s.withProject(s.stageSwitch))
	p.POST("/sync-daily-report", rbac.RequireMenu(deps, "synergy", "syn-portals", "workReportDashboard"), feature("synergy.dailyReport"), s.withProject(s.syncReport))
	p.POST("/sync-quotation", rbac.RequireMenu(deps, "priceApprovalAnalysis"), feature("sales.priceApproval"), s.withProject(s.syncQuotation))
	p.POST("/follow-logs", s.withProject(s.follow))
	p.POST("/attachments", s.uploadAttachment)
	p.POST("/closing-summary", s.withProject(s.closeProject))
	registerPriceRoutes := func(group *gin.RouterGroup) {
		group.Use(rbac.RequireMenu(deps, "sales", "sales-core", "priceApprovalAnalysis"))
		group.GET("", s.listApprovals)
		group.POST("", requireAction("sales.priceApproval", "submitPrice"), s.postApproval)
		group.POST("/calculate", s.calculatePreview)
		group.GET("/latest-by-project/:projectId", s.latestApproval)
		group.GET("/project/:projectId/latest", s.latestApproval)
		group.GET("/:id", s.getApproval)
		group.POST("/:id/action", s.actApproval)
		group.POST("/:id/payments/:payment/voucher", requireAction("sales.priceApproval", "submitPrice"), s.uploadPriceVoucher)
		group.GET("/:id/payments/:payment/voucher", requireAction("data", "download"), s.downloadPriceVoucher)
	}
	registerPriceRoutes(sales.Group("/price-approvals", feature("sales.priceApproval")))
	registerPriceRoutes(r.Group("/pricing/approvals", requireAuth, feature("sales.priceApproval")))
}
