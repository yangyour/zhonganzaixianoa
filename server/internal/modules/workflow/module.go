package workflow

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type Module struct{ service *Service }

func NewModule(deps *shared.Deps) *Module { return &Module{service: &Service{deps: deps}} }

func (m *Module) RegisterRoutes(authed *gin.RouterGroup) {
	m.ensureDemoCompatibility()
	if db := m.service.deps.DB; db != nil {
		slaOnce.Do(func() { go watchSLA(db) })
	}
	admin := authed.Group("/admin/workflows/templates", func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
		} else if !u.IsAdmin {
			response.Forbidden(c, "仅管理员可管理流程模板")
			c.Abort()
		}
	})
	admin.GET("", m.adminTemplates)
	admin.POST("", m.saveTemplate("create"))
	admin.PUT("/:code", m.saveTemplate("update"))
	admin.DELETE("/:code", m.saveTemplate("delete"))
	admin.POST("/:code/clone", m.saveTemplate("clone"))
	admin.POST("/:code/preview-route", m.previewRoute)
	g := authed.Group("/workflows", func(c *gin.Context) {
		if u := shared.CurrentUser(c); u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
		}
	})
	deps := m.service.deps
	g.Use(rbac.RequireMenu(deps, "workflow-center"))
	g.GET("/templates", m.templates)
	g.GET("/tasks", m.tasks)
	g.GET("/instances/:id", m.detail)
	g.GET("/delivery-orders/:id/approval", m.deliveryApproval)
	g.POST("/instances", rbac.RequireMenu(deps, "wf-core", "wf-start"), m.start)
	g.POST("/instances/:id/retry-events", m.retry)
	g.POST("/tasks/:id/action", m.action)
	g.POST("/tasks/batch-read", rbac.RequireMenu(deps, "wf-core", "wf-unread"), m.batch("read"))
	g.POST("/tasks/batch-approve", rbac.RequireMenu(deps, "wf-core", "wf-todo"), m.batch("approve"))
	g.Use(rbac.RequireMenu(deps, "wf-manage", "wf-delegation"))
	g.GET("/delegations", m.delegations)
	g.POST("/delegations", m.delegate)
	g.PUT("/delegations/:id", m.delegate)
	g.DELETE("/delegations/:id", m.revoke)
	g.DELETE("/delegations", m.revoke)
}

func (m *Module) ensureDemoCompatibility() {
	if m.service == nil || m.service.deps == nil || m.service.deps.DB == nil {
		return
	}
	// 兼容已迁移存量数据库，确保方明账号可查到自身发起的演示流程，同时保持 20 实例 / 36 任务总量不变。
	_ = m.service.deps.DB.Exec(
		`UPDATE wf_instances SET initiator_id='user:fangm', initiator_name='方明', dept_name='销售一部'
		 WHERE id='demo-XSJC-202612-0044' AND initiator_id='liusy'`,
	).Error
}
