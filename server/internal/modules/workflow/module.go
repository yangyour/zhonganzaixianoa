package workflow

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type Module struct{ service *Service }

func NewModule(deps *shared.Deps) *Module { return &Module{service: &Service{deps: deps}} }

func (m *Module) RegisterRoutes(authed *gin.RouterGroup) {
	g := authed.Group("/workflows", func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
		}
	})
	g.GET("/templates", m.templates)
	g.GET("/tasks", m.tasks)
	g.GET("/instances/:id", m.detail)
	g.POST("/instances", m.start)
	g.POST("/tasks/:id/action", m.action)
	g.POST("/tasks/batch-read", m.batch("read"))
	g.POST("/tasks/batch-approve", m.batch("approve"))
	g.GET("/delegations", m.delegations)
	g.POST("/delegations", m.delegate)
	g.DELETE("/delegations/:id", m.revoke)
	g.DELETE("/delegations", m.revoke)
}
