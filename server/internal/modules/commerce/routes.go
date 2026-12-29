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
		restrictCollectionAccess(c)
		c.Next()
	})
	admin := authed.Group("/admin/rules", RuleAccess(true))
	admin.GET("/numbering", m.numbering)
	admin.PUT("/numbering/:bizType", m.numbering)
	admin.POST("/numbering/:bizType/preview", m.numbering)
	admin.GET("/contract-templates", m.templates)
	admin.POST("/contract-templates", m.templates)
	admin.PUT("/contract-templates/:id", m.templates)
	admin.DELETE("/contract-templates/:id", m.templates)
	authed.GET("/commerce/contract-templates", m.templates)
	require := deps.Features.RequireFeature
	action := deps.Perm.RequireAction
	sales := authed.Group("/commerce/sales-contracts", require("commerce.salesContract"))
	m.loanRoutes(authed)
	sales.GET("", m.saleView(false))
	sales.GET("/:id/returns", require("commerce.purchase"), m.salesReturns)
	sales.POST("/:id/review-decision", m.reviewSale)
	sales.PUT("/:id/address", action("commerce.salesContract", "edit"), m.changeAddress)
	authed.GET("/commerce/analytics-board", require("commerce.salesContract"), m.commerceBoard)
	sales.POST("", action("commerce.salesContract", "edit"), m.createDocument("wf_sales_contract"))
	sales.PUT("/:id", action("commerce.salesContract", "edit"), m.saveSale)
	sales.GET("/:id/pdf", deps.Perm.RequireAction("data", "download"), m.pdf)
	sales.POST("/:id/returns", require("commerce.purchase"), action("commerce.purchase", "return"), m.addReturn)
	sales.GET("/:id/fulfillment", m.saleView(true))
	sales.POST("/:id/seal", action("commerce.salesContract", "sign"), m.sign)
	sales.POST("/:id/sign", action("commerce.salesContract", "sign"), m.sign)
	sales.POST("/:id/urge", m.urge)

	purchase := authed.Group("/commerce", require("commerce.purchase"))
	purchase.GET("/purchase-orders", m.purchases)
	purchase.POST("/purchase-orders", action("commerce.purchase", "edit"), action("field", "unmaskAmount"), m.createDocument("wf_purchase_contract"))
	purchase.POST("/purchase-orders/:id/returns", action("commerce.purchase", "return"), m.addReturn)
	purchase.POST("/returns", action("commerce.purchase", "return"), m.addReturn)
	purchase.POST("/inbound", action("commerce.purchase", "stockIn"), m.move(false))
	purchase.POST("/outbound", action("commerce.purchase", "stockOut"), m.move(true))
	purchase.POST("/inbound-orders", action("commerce.purchase", "stockIn"), m.move(false))
	purchase.POST("/outbound-orders", action("commerce.purchase", "stockOut"), m.move(true))

	finance := authed.Group("/finance", require("commerce.finance"))
	finance.GET("/cash-flows", m.cashFlows)
	finance.POST("/cash-flows", action("commerce.receipt", "edit"), m.addFlow)
	finance.POST("/receipt-verifications", action("commerce.receivable", "verify"), m.book("收款核销"))
	finance.POST("/payment-verifications", require("commerce.purchase"), deps.Perm.RequireAction("field", "unmaskAmount"), action("commerce.payment", "verify"), m.book("付款核销"))
	finance.POST("/invoices", action("commerce.invoice", "issue"), m.book("开票"))
	sales.POST("/:id/redline-review", action("commerce.salesContract", "edit"), m.redlineReview)
	sales.GET("/:id/redline-reviews/latest", m.latestReview)
	sales.POST("/:id/redline-reviews/:reviewId/ack", action("commerce.salesContract", "sign"), m.ackReview)
	sales.GET("/:id/true-profitability", m.profitability(false))
	authed.GET("/sales/projects/:id/true-profitability", require("sales.projects"), action("sales.projects", "view"), m.profitability(true))
	for _, method := range []string{"GET", "PUT"} {
		authed.Handle(method, "/rules/legal_redlines", require("commerce.salesContract"), RuleAccess(true), m.legalRules)
		authed.Handle(method, "/rules/labor-cost-rates", require("commerce.salesContract"), action("field", "unmaskAmount"), m.laborRates)
	}
	purchase.POST("/purchase-orders/:id/apply-rebate", require("commerce.finance"), action("commerce.payment", "verify"), action("field", "unmaskAmount"), m.applyRebate)
	purchase.GET("/suppliers/credit-waterline", m.creditWaterline)
	m.upgradeRoutes(sales, purchase, finance)
	authed.GET("/commerce/finance/ar-aging", require("commerce.finance"), m.aging)
	authed.GET("/commerce/bank-pool", require("commerce.finance"), action("commerce.receivable", "verify"), m.bankList)
}
