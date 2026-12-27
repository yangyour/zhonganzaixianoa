package methodology

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
)

func (s service) registerUpgradeRoutes(sales, p *gin.RouterGroup, feature func(string) gin.HandlerFunc, action func(string, string) gin.HandlerFunc) {
	amounts := action("field", "unmaskAmount")
	view := action("sales.projects", "view")
	edit := action("sales.projects", "update")
	pricing := feature("sales.priceApproval")
	sales.POST("/price-approvals/historical-anchors", pricing, rbac.RequireMenu(s.deps, "sales", "sales-core", "priceApprovalAnalysis"), amounts, s.historicalAnchors)
	p.GET("/expense-budget-summary", view, pricing, amounts, s.withProject(s.expenseSummary))
	p.POST("/quotes/parse-xlsx", edit, pricing, amounts, s.parseQuote)
	p.GET("/quotes/versions", view, pricing, amounts, s.withProject(s.quoteVersions))
	p.POST("/quotes/versions", edit, pricing, amounts, s.withProject(s.saveQuoteVersion))
	p.GET("/sow-export", view, action("data", "export"), s.sowExport)
}
