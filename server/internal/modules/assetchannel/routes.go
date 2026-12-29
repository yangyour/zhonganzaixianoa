package assetchannel

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// RegisterRoutes 接入已认证的 /api/v1 路由组。
func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	s := service{deps}
	group := func(path, key string) *gin.RouterGroup {
		return r.Group(path, func(c *gin.Context) {
			// 客户交接或权限收回后，浏览器不得重用旧设备或主数据响应。
			c.Header("Cache-Control", "no-store")
			u := shared.CurrentUser(c)
			if u == nil || u.ID == "" {
				response.Unauthorized(c, "请先登录")
				c.Abort()
				return
			}
			if deps.Perm == nil || deps.Features == nil || !deps.Features.IsEnabled(c.Request.Context(), key) {
				response.Forbidden(c, "无权使用此功能")
				c.Abort()
			}
		})
	}
	require := func(resource, action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			if !deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), resource, action) {
				response.Forbidden(c, "无权执行此操作")
				c.Abort()
			}
		}
	}
	assets := group("/assets", "basics.asset")
	assets.Use(rbac.RequireMenu(deps, "basics", "bas-crm", "lx_client_property"))
	assets.GET("/grouped-by-customer", s.grouped)
	assets.GET("/export", require("data", "export"), s.exportAssets)
	assets.GET("/sn-lookup", s.lookup)
	assets.POST("", s.saveAsset)
	assets.PUT("/:id", s.saveAsset)

	channels := group("/channels", "basics.channel")
	manage := require("channel", "manage")
	channels.GET("", s.listChannels)
	channels.POST("", manage, s.savePartner)
	channels.PUT("/:id", manage, s.savePartner)
	channels.PUT("", manage, s.savePartner)
	channels.POST("/:id/follow-ups", s.addFollow)
	channels.POST("/handover", manage, s.transfer)
	channels.GET("/operations-board", s.operationsBoard)
	channels.GET("/lifecycle-matrix-rules", s.lifecycle)
	channels.PUT("/lifecycle-matrix-rules", manage, s.lifecycle)
	channels.GET("/custom-dicts", s.options)
	channels.PUT("/custom-dicts", manage, s.options)
	channels.POST("/custom-dicts", manage, s.options)
	channels.DELETE("/custom-dicts/:option", manage, s.options)
	channels.POST("/:id/contracts/:contract/to-renewal", require("operation.renewal", "create"), s.records)
	channels.GET("/:id/360", s.records)
	channels.POST("/:id/ai-lifecycle-evaluate", s.records)
	channels.GET("/:id/tab-records", s.records)
	channels.GET("/:id/related-customers", s.records)
	channels.GET("/:id/related-customers/:cid/contracts", s.records)
	channels.PUT("/:id/customer-relation", manage, s.partnerAction)
	channels.POST("/:id/contacts", manage, s.partnerAction)
	channels.POST("/:id/follow", s.partnerAction)
	channels.POST("/:id/briefings", s.partnerAction)
	channels.PUT("/:id/briefings/:bid", manage, s.partnerAction)
	channels.GET("/tree-facets", s.facets)
	channels.PUT("/:id/targets", manage, s.saveTarget)
	channels.POST("/batch-action", manage, s.batchChannels)
	channels.GET("/analytics", s.analytics)
	channels.GET("/export", require("data", "export"), s.export)

	suppliers := group("/master/suppliers", "commerce.purchase")
	suppliers.Use(rbac.RequireMenu(deps, "basics", "bas-master", "lx_supplier_info"))
	suppliers.GET("", s.suppliers)
	suppliers.DELETE("/:id", require("commerce.supplier", "delete"), s.deleteMaster(&supplier{}, "supplier"))
	suppliers.Use(require("commerce.supplier", "edit"))
	suppliers.POST("", s.saveSupplier)
	suppliers.PUT("/:id", s.saveSupplier)
	suppliers.PUT("", s.saveSupplier)
	products := group("/master/products", "basics.customer")
	products.Use(rbac.RequireMenu(deps, "basics", "bas-master", "lx_product_info"))
	products.GET("", s.products)
	products.DELETE("/:id", require("commerce.product", "delete"), s.deleteMaster(&product{}, "product"))
	products.Use(require("commerce.product", "edit"))
	products.POST("", s.saveProduct)
	products.PUT("/:id", s.saveProduct)
	products.PUT("", s.saveProduct)
}
