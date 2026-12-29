package operation

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const (
	renewalFeature = "operation.renewal"
	matrixFeature  = "operation.brandMatrix"
)

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	s := service{deps}
	admin := r.Group("/admin/rules", commerce.RuleAccess(true))
	admin.GET("/vendors", s.vendors)
	admin.POST("/vendors", s.vendors)
	admin.PUT("/vendors/:code", s.vendors)
	admin.DELETE("/vendors/:code", s.vendors)
	r.GET("/rules/public/vendors", commerce.RuleAccess(false), s.vendors)
	op := r.Group("/operations")
	access := func(feature, action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			u := shared.CurrentUser(c)
			if u == nil || u.ID == "" {
				response.Unauthorized(c, "请先登录")
				c.Abort()
				return
			}
			ctx := c.Request.Context()
			if deps.Features == nil || deps.Perm == nil || !deps.Features.IsEnabled(ctx, feature) || !deps.Perm.HasAction(ctx, u, feature, action) {
				response.Forbidden(c, "无权执行此操作")
				c.Abort()
			}
		}
	}
	featureOnly := func(feature string) gin.HandlerFunc {
		return func(c *gin.Context) {
			u := shared.CurrentUser(c)
			if u == nil || u.ID == "" {
				response.Unauthorized(c, "请先登录")
				c.Abort()
				return
			}
			ctx := c.Request.Context()
			if deps.Features == nil || !deps.Features.IsEnabled(ctx, feature) {
				response.Forbidden(c, "此功能未开通")
				c.Abort()
			}
		}
	}
	rebates := r.Group("/operation/vendor-rebates", featureOnly(matrixFeature))
	rebates.GET("/overview", s.rebateOverview)
	rebates.PUT("/policies", s.savePolicy)
	rebates.GET("/vouchers", featureOnly("commerce.purchase"), s.rebateVouchers)
	rebates.POST("/vouchers", featureOnly("commerce.purchase"), s.rebateVouchers)
	s.registerUpgrade(op, access)
	marketing := r.Group("/operation/renewals", access(renewalFeature, "view"))
	marketing.POST("/:id/push-channel-mail", access(renewalFeature, "update"), s.queueReminder)
	marketing.GET("", s.marketingList)
	marketing.GET("/:id/detail-tabs", s.marketingDetails)
	marketing.POST("/:id/sub-step", access(renewalFeature, "update"), s.marketingAction)
	marketing.POST("/:id/claim", access(renewalFeature, "update"), s.marketingAction)
	op.GET("/renewals", access(renewalFeature, "view"), s.renewals)
	op.PATCH("/renewals/:id", access(renewalFeature, "update"), s.updateRenewal)
	op.POST("/renewals/generate", access(renewalFeature, "create"), s.generateRenewals)
	// 20 原厂矩阵只读视图对已登录员工开放（handler/service 已按 field:unmaskAmount 自动脱敏金额与数据范围）
	op.GET("/vendor-matrix", featureOnly(matrixFeature), s.vendorMatrix)
	op.POST("/brand-actions", access(matrixFeature, "convert"), s.brandActions)
	op.GET("/customer-ops", access(matrixFeature, "view"), s.customerOps)
	op.POST("/customer-ops", access(matrixFeature, "create"), s.createOp)
	op.PATCH("/customer-ops/:id", access(matrixFeature, "update"), s.updateOp)
	op.PATCH("/customer-ops", access(matrixFeature, "update"), s.updateOp)

	// 兼容工作台服务层的行列表、赢单确认和阶段更新路径。
	op.GET("/renewals/:id/items", access(renewalFeature, "view"), s.renewalItems)
	op.GET("/renewals/board", access(renewalFeature, "view"), s.renewals)
	op.POST("/renewals/scan-expiring", access(renewalFeature, "create"), s.generateRenewals)
	op.POST("/renewals/:id/confirm-win", access(renewalFeature, "confirm"), s.confirmRenewalWin)
	op.GET("/customer-operations", access(matrixFeature, "view"), s.customerOps)
	op.POST("/customer-operations", access(matrixFeature, "create"), s.createOp)
	op.PATCH("/customer-operations/:id", access(matrixFeature, "update"), s.updateOp)
	op.PATCH("/customer-operations/:id/stage", access(matrixFeature, "update"), s.updateOp)
}
