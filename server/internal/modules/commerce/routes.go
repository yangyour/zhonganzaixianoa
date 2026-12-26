package commerce

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	m := module{deps}
	authed := r.Group("", func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
			return
		}
		c.Next()
	})
	require := deps.Features.RequireFeature
	sales := authed.Group("/commerce/sales-contracts", require("commerce.salesContract"))
	sales.GET("", m.sales)
	sales.POST("", m.saveSale)
	sales.PUT("/:id", m.saveSale)
	sales.GET("/:id/pdf", deps.Perm.RequireAction("data", "download"), m.pdf)
	sales.POST("/:id/returns", require("commerce.purchase"), m.addReturn)
	sales.GET("/:id/fulfillment", m.fulfillment)
	sales.POST("/:id/seal", m.sign)
	sales.POST("/:id/sign", m.sign)
	sales.POST("/:id/urge", m.urge)

	purchase := authed.Group("/commerce", require("commerce.purchase"))
	purchase.GET("/purchase-orders", m.purchases)
	purchase.POST("/purchase-orders", m.addPurchase)
	purchase.POST("/purchase-orders/:id/returns", m.addReturn)
	purchase.POST("/returns", m.addReturn)
	purchase.POST("/inbound", m.move(false))
	purchase.POST("/outbound", m.move(true))
	purchase.POST("/inbound-orders", m.move(false))
	purchase.POST("/outbound-orders", m.move(true))

	finance := authed.Group("/finance", require("commerce.finance"))
	finance.GET("/cash-flows", m.cashFlows)
	finance.POST("/cash-flows", m.addFlow)
	finance.POST("/receipt-verifications", m.book("收款核销"))
	finance.POST("/payment-verifications", require("commerce.purchase"), deps.Perm.RequireAction("field", "unmaskAmount"), m.book("付款核销"))
	finance.POST("/invoices", m.book("开票"))
}
