package synergy

import (
	"context"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type Module struct{ deps *shared.Deps }

func NewModule(deps *shared.Deps) *Module         { return &Module{deps} }
func (m *Module) db(ctx context.Context) *gorm.DB { return m.deps.DB.WithContext(ctx) }

func (m *Module) RegisterRoutes(authed *gin.RouterGroup) {
	g := authed.Group("/synergy", func(c *gin.Context) {
		u := shared.CurrentUser(c)
		if u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
			return
		}
		if m.deps.Perm == nil {
			response.Forbidden(c, "权限服务不可用")
			c.Abort()
			return
		}
	})
	g.Use(rbac.RequireMenu(m.deps, "synergy"))
	group := func(key string) *gin.RouterGroup {
		if m.deps.Features == nil {
			return g
		}
		return g.Group("", m.deps.Features.RequireFeature("synergy."+key))
	}
	portal := group("portal")
	portal.GET("/portal/overview", rbac.RequireMenu(m.deps, "syn-portals", "enterprisePortal"), m.overview)
	portal.Use(rbac.RequireMenu(m.deps, "syn-daily", "lx_info_release"))
	portal.GET("/articles", m.listArticles)
	portal.POST("/articles", m.createArticle)
	portal.GET("/articles/:id", m.listArticles)
	portal.PUT("/articles/:id", m.editArticle)
	portal.DELETE("/articles/:id", m.editArticle)
	portal.POST("/articles/:id/read", m.readArticle)
	group("roleDashboards").GET("/dashboards/:role", rbac.RequireMenu(m.deps, "syn-portals"), m.dashboard)
	daily := group("dailyReport")
	daily.Use(rbac.RequireMenu(m.deps, "syn-portals", "workReportDashboard"))
	daily.GET("/daily-reports/matrix", m.getMatrix)
	daily.POST("/daily-reports", m.createLinkedReport)
	m.registerUpgrades(authed, daily)
	daily.GET("/daily-reports/:id", m.report)
	daily.PUT("/daily-reports/:id", m.report)
	daily.DELETE("/daily-reports/:id", m.report)
	daily.PATCH("/daily-reports/:id/status", m.changeStatus)
	daily.POST("/daily-reports/:id/review", m.postReview)
	daily.POST("/daily-reports/:id/read-receipt", m.readReceipt)
	daily.GET("/work-plans", m.plans)
	daily.POST("/work-plans", m.plans)
	daily.GET("/work-plans/:id", m.plans)
	daily.PUT("/work-plans/:id", m.plans)
	daily.DELETE("/work-plans/:id", m.plans)
	office := group("expense")
	office.Use(rbac.RequireMenu(m.deps, "syn-daily"))
	claims := office.Group("", rbac.RequireMenu(m.deps, "lx_expense_account"))
	claims.GET("/expenses", m.expenses)
	claims.POST("/expenses", m.expenses)
	claims.GET("/expenses/:id", m.expenses)
	claims.PUT("/expenses/:id", m.expenses)
	claims.DELETE("/expenses/:id", m.expenses)
	office.Use(rbac.RequireMenu(m.deps, "lx_business_cultivate"))
	office.GET("/trainings", m.trainings)
	office.POST("/trainings", m.trainings)
	office.GET("/trainings/:id", m.trainings)
	office.PUT("/trainings/:id", m.trainings)
	office.DELETE("/trainings/:id", m.trainings)
}
