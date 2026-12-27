package synergy

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m *Module) registerUpgrades(authed, daily *gin.RouterGroup) {
	global := authed.Group("", func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			c.Abort()
			response.Unauthorized(c, "请先登录")
		}
	})
	global.GET("/search/palette", m.palette)
	views := global.Group("/user-preferences/saved-views")
	views.GET("", m.savedViews)
	global.GET("/user/saved-views", m.savedViews)
	views.POST("", m.savedViews)
	views.DELETE("/:id", m.deleteView)
	daily.POST("/field-memo/extract", m.extractMemo)
	daily.POST("/field-memo/commit", m.commitMemo)
	expenses := daily.Group("", rbac.RequireMenu(m.deps, "syn-daily", "lx_expense_account"))
	if m.deps.Features != nil {
		expenses.Use(m.deps.Features.RequireFeature("synergy.expense"))
	}
	expenses.GET("/daily-reports/reimbursable", m.reimbursable)
	expenses.POST("/expenses/from-daily-reports", m.fromReports)
}
