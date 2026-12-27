package hrai

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/delivery"
)

func (m module) registerUpgrade(auth, core, ai, public *gin.RouterGroup) {
	// 复用主入口已分离的免登组，单组注册时不向受保护的组添加公开链接。
	if public != nil {
		delivery.RegisterPublicPortalRoutes(public, nil, m.Deps)
	}
	hr := guard(isHR)
	core.GET("/employees/oa-metrics", m.oaMetrics)
	core.GET("/employees/:id/handover-preview", hr, m.handoverPreview)
	core.POST("/employees/:id/offboard-atomic", hr, m.offboardAtomic)
	core.POST("/employees/:id/probation-convert", hr, m.probationConvert)
	finance := auth.Group("/finance/commissions", m.feature("commerce.finance"))
	finance.GET("", m.commissions)
	privileged := guard(financeUser)
	finance.POST("/generate", privileged, m.generateCommissions)
	finance.POST("/:id/sync-payroll", privileged, m.feature("hr.core"), m.syncPayroll)
	ai.POST("/knowledge/ingest-case", m.ingestCase)
	ai.POST("/knowledge/recommend", m.recommendCases)
	ai.GET("/cases/recommend", m.recommendCases)
	ai.POST("/cases/index", m.ingestCase)
}
