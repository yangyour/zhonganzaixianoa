package analytics

import (
	"github.com/gin-gonic/gin"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	m := module{deps}
	r.GET("/rules/public/calendar", m.calendar)
	r.PUT("/admin/rules/calendar", m.calendar)
	group := func(prefix, feature string) *gin.RouterGroup {
		return r.Group(prefix, func(c *gin.Context) {
			u := shared.CurrentUser(c)
			if u == nil || u.ID == "" {
				response.Unauthorized(c, "请先登录")
				c.Abort()
				return
			}
			if deps.Features != nil && !deps.Features.IsEnabled(c.Request.Context(), feature) {
				response.Forbidden(c, "此功能未开通")
				c.Abort()
				return
			}
			c.Next()
		})
	}
	require := func(resource, action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			u := shared.CurrentUser(c)
			if !u.IsAdmin && (deps.Perm == nil || !deps.Perm.HasAction(c.Request.Context(), u, resource, action)) {
				response.Forbidden(c, "无操作权限")
				c.Abort()
				return
			}
			c.Next()
		}
	}
	manage := require("kpi", "manage")
	custom := group("/analytics", "target.management")
	custom.GET("/target-product-lines", m.productLines)
	custom.POST("/target-product-lines", manage, m.productLines)
	custom.PUT("/target-product-lines", manage, m.reorderLines)
	custom.PUT("/target-product-lines/:id", manage, m.productLines)
	custom.DELETE("/target-product-lines/:id", manage, m.productLines)
	custom.GET("/target-tree", m.targetTree)
	custom.PUT("/target-tree", manage, m.targetTree)
	grades := group("/analytics/kpi", "kpi.builder")
	grades.GET("/metrics", m.gradeMetrics)
	grades.POST("/metrics", manage, m.gradeMetrics)
	grades.PUT("/metrics/:id", manage, m.gradeMetrics)
	grades.DELETE("/metrics/:id", manage, m.gradeMetrics)
	grades.GET("/graded-evaluations", m.grades)
	grades.POST("/graded-evaluations", manage, m.grades)
	targets := group("/targets", "target.management")
	targets.GET("/sales-sandbox", m.sandbox)
	targets.PUT("/sales-sandbox", manage, m.putSales)
	targets.GET("/sales", m.sandbox)
	targets.POST("/sales", manage, m.putSales)
	targets.PUT("/sales", manage, m.putSales)
	targets.DELETE("/sales/:id", manage, m.deleteSales)
	targets.GET("/ka-clients", m.kaClients)
	targets.POST("/ka-clients", manage, m.putKA)
	targets.PUT("/ka-clients", manage, m.putKA)
	targets.PUT("/ka-clients/:id", manage, m.putKA)
	targets.DELETE("/ka-clients/:id", manage, m.deleteKA)
	targets.GET("/quarter-ratios", m.quarters)
	targets.PUT("/quarter-ratios", manage, m.quarters)
	bi := group("/analytics", "analysis.bi")
	bi.GET("/bi-matrix", m.matrix)
	bi.GET("/business-matrix", m.matrix)
	bi.GET("/realtime-progress", m.realtime)
	bi.GET("/staff-business-reports", m.staffReport)
	bi.GET("/distributor-sales-screen", require("screen", "view"), m.distributorScreen)
	bi.GET("/command-screen", require("screen", "view"), m.command)
	kpi := group("/kpi", "kpi.builder")
	kpi.GET("/metrics", m.metrics)
	kpi.POST("/metrics", manage, m.metrics)
	kpi.GET("/indicators", m.metrics)
	kpi.POST("/indicators", manage, m.metrics)
	for _, path := range []string{"/metrics/:code", "/indicators/:code"} {
		kpi.GET(path, m.metrics)
		kpi.PUT(path, manage, m.metrics)
		kpi.DELETE(path, manage, m.metrics)
	}
	kpi.GET("/templates", m.templates)
	kpi.POST("/templates", manage, m.templates)
	kpi.PUT("/templates", manage, m.templates)
	kpi.GET("/templates/:id", m.templates)
	kpi.PUT("/templates/:id", manage, m.templates)
	kpi.DELETE("/templates/:id", manage, m.deleteTemplate)
	kpi.POST("/templates/:id/dispatch", manage, m.dispatch)
	kpi.GET("/assignees", manage, m.assignees)
	kpi.GET("/evaluations", m.evaluations)
	kpi.GET("/evaluations/evidence", m.evaluations)
	kpi.GET("/evaluations/:id/evidence", m.evaluations)
	kpi.POST("/evaluations/:id/calibrate", manage, m.calibrate)
}
