package delivery

import (
	"github.com/gin-gonic/gin"
	"sync"
	"zhonganoa-server/internal/shared"
)

// 主入口可在 RegisterRoutes 前后挂载匿名路由，内部路由只挂一次。
var portalGroups, publicGroups sync.Map

func RegisterPublicPortalRoutes(public, authed *gin.RouterGroup, deps *shared.Deps) {
	h := handler{deps}
	if authed != nil {
		if _, loaded := portalGroups.LoadOrStore(authed, true); !loaded {
			authed.POST("/public-tokens", h.issuePortal)
			authed.PUT("/delivery/orders/:id/poc-loans", h.saveLoans)
			authed.GET("/delivery/orders/:id/poc-loans", h.readLoans)
			if gin.Mode() != gin.TestMode && deps.DB != nil && deps.DB.Dialector.Name() == "postgres" {
				go h.loanReminders()
			}
		}
	}
	if public != nil {
		if _, loaded := publicGroups.LoadOrStore(public, true); loaded {
			return
		}
		public.GET("/public/portal/:token", h.portal)
		public.POST("/public/portal/:token", h.portal)
	}
}

func (h handler) allowed(c *gin.Context, feature, action string) bool {
	u := shared.CurrentUser(c)
	ctx := c.Request.Context()
	return u != nil && u.ID != "" && h.Perm != nil && h.Features != nil && h.Features.IsEnabled(ctx, feature) && h.Perm.HasAction(ctx, u, feature, action)
}
