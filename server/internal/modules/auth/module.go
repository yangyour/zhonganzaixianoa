package auth

import (
	"github.com/gin-gonic/gin"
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
	group.POST("/logout", m.logout)
	group.GET("/me", m.me)
	group.PUT("/password", m.password)
	group.GET("/sessions", adminOnly, m.sessions)
	group.DELETE("/sessions/:id", adminOnly, m.forceLogout)
	group.GET("/login-logs", adminOnly, m.loginLogs)
	authed.GET("/admin/system/login-logs", adminOnly, m.loginLogs)
}
