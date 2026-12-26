package synergy

import (
	"context"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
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
	group := func(key string) *gin.RouterGroup {
		if m.deps.Features == nil {
			return g
		}
		return g.Group("", m.deps.Features.RequireFeature("synergy."+key))
	}
	portal := group("portal")
	portal.GET("/portal/overview", m.overview)
	portal.GET("/articles", m.listArticles)
	portal.POST("/articles", m.createArticle)
	portal.POST("/articles/:id/read", m.readArticle)
	group("roleDashboards").GET("/dashboards/:role", m.dashboard)
	daily := group("dailyReport")
	daily.GET("/daily-reports/matrix", m.getMatrix)
	daily.POST("/daily-reports", m.createReport)
	daily.PATCH("/daily-reports/:id/status", m.changeStatus)
	daily.POST("/daily-reports/:id/review", m.postReview)
	daily.POST("/daily-reports/:id/read-receipt", m.readReceipt)
	daily.GET("/work-plans", m.plans)
	daily.POST("/work-plans", m.plans)
	office := group("expense")
	office.GET("/expenses", m.expenses)
	office.POST("/expenses", m.expenses)
	office.GET("/trainings", m.trainings)
	office.POST("/trainings", m.trainings)
}
