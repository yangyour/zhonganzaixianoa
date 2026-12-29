package auth

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type Module struct {
	deps *shared.Deps
}

func NewModule(deps *shared.Deps) *Module { return &Module{deps: deps} }

// RegisterRoutes expects authed to be protected by AuthMiddleware.
func (m *Module) RegisterRoutes(public *gin.RouterGroup, authed *gin.RouterGroup) {
	public.POST("/auth/login", m.login)
	group := authed.Group("/auth")
	group.GET("/license/status", m.licenseStatus)
	group.POST("/license/activate", adminOnly, m.activateLicense)
	authed.GET("/admin/local-update/status", adminOnly, m.localUpdate)
	authed.POST("/admin/local-update/trigger", adminOnly, m.localUpdate)
	group.POST("/logout", m.logout)
	group.GET("/me", m.me)
	group.POST("/switch-org-mode", m.switchOrgMode)
	group.PUT("/password", m.password)
	group.GET("/sessions", adminOnly, m.sessions)
	group.DELETE("/sessions/:id", adminOnly, m.forceLogout)
	group.GET("/login-logs", m.auditAccess, m.loginLogs)
	authed.GET("/admin/system/login-logs", m.auditAccess, m.loginLogs)
}

func (m *Module) auditAccess(c *gin.Context) {
	u := shared.CurrentUser(c)
	if u != nil && u.IsAdmin {
		c.Next()
		return
	}
	if u != nil {
		allowed, err := org.HasAdminModule(m.deps.DB.WithContext(c.Request.Context()), u.ID, "audit-logs")
		if err != nil {
			unavailable(c)
			return
		}
		if allowed {
			c.Next()
			return
		}
	}
	c.Abort()
	response.Forbidden(c, "需要审计权限")
}
