package hrai

import (
	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func guard(allowed func(*shared.AuthUser) bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := shared.CurrentUser(c)
		if u == nil || u.ID == "" {
			c.Abort()
			response.Unauthorized(c, "请先登录")
			return
		}
		if allowed != nil && !allowed(u) {
			c.Abort()
			response.Forbidden(c, "无权查看或操作")
			return
		}
		c.Next()
	}
}
func (m module) feature(key string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if m.Features == nil || !m.Features.IsEnabled(c.Request.Context(), key) {
			c.Abort()
			response.Forbidden(c, "此功能未开通")
			return
		}
		c.Next()
	}
}

// RegisterRoutes retains the single-group entry point for existing callers.
func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	RegisterRoutesWithWebhook(r, r, deps)
}

// RegisterRoutesWithWebhook mounts only the HMAC-authenticated callback outside OA login.
func RegisterRoutesWithWebhook(r, public *gin.RouterGroup, deps *shared.Deps) {
	m := module{deps}
	auth := r.Group("", guard(nil))
	core := auth.Group("/hr", m.feature("hr.core"))
	talent := core.Group("", m.feature("hr.talent"))
	hr := guard(isHR)
	admin := guard(func(u *shared.AuthUser) bool { return u.IsAdmin })
	for _, spec := range resources {
		group := core
		if spec.talent {
			group = talent
		}
		if spec.private {
			group = group.Group("", hr)
		}
		path := "/" + spec.path
		h := m.resource(spec)
		group.GET(path, h)
		group.GET(path+"/:id", h)
		group.POST(path, h)
		group.PUT(path+"/:id", h)
		group.DELETE(path+"/:id", h)
	}
	core.GET("/bootstrap", m.hrBootstrap)
	m.registerOriginals(core)
	core.POST("/employees/:id/certificates", hr, m.employeeCertificate)
	core.PUT("/employees/:id/certificates/:certId/renew", hr, m.renewCertificate)
	core.POST("/employees/:id/lifecycle", hr, m.lifecycle)
	core.PUT("/candidates/:id/interview", hr, m.interview)
	core.POST("/candidates/:id/advance", hr, m.interview)
	core.POST("/leaves/:id/decision", hr, m.decideLeave)
	talent.POST("/performance/:id/calibrate", hr, m.calibrate)
	talent.POST("/performance/archive", hr, m.archivePerformance)
	talent.POST("/contributions/:id", hr, m.addContribution)
	talent.PUT("/employees/:id/idp", hr, m.saveIDP)
	talent.POST("/portrait-molds/:id/sync-recruitment", hr, m.syncMold)
	core.GET("/employees/:id/360", m.employee360)
	core.POST("/candidates/:id/onboard", hr, m.onboard)
	core.POST("/employees/:id/offboard-handover", hr, m.offboard)
	core.GET("/salary-adjust", hr, m.salaryHistory)
	core.POST("/salary-adjust", hr, m.adjust)
	core.GET("/salary-honors", hr, m.salaryHistory)
	core.POST("/salary-honors", hr, m.recordSalaryOrHonor)
	core.POST("/payroll/release-all", hr, m.releaseAllPayrolls)
	core.POST("/payroll/:id/release", hr, m.releaseSinglePayroll)
	talent.GET("/talent-grid", hr, m.grid)
	talent.GET("/roi", hr, m.roi)
	talent.GET("/ai/org-roi", hr, m.roi)
	talent.GET("/ai/talent-roi", hr, m.roi)
	var portraitMoldSpec resourceSpec
	for _, spec := range resources {
		if spec.path == "portraits" {
			portraitMoldSpec = spec
		}
	}
	portraitHandler := m.resource(portraitMoldSpec)
	talentHR := talent.Group("", hr)
	talentHR.GET("/portrait-molds", portraitHandler)
	talentHR.GET("/portrait-molds/:id", portraitHandler)
	talentHR.POST("/portrait-molds", portraitHandler)
	talentHR.PUT("/portrait-molds/:id", portraitHandler)
	talentHR.DELETE("/portrait-molds/:id", portraitHandler)
	core.GET("/ai/vendor-cert-radar", m.radar)
	core.GET("/ai/vendor-cert-readiness", m.radar)
	for _, kind := range []string{"iron-triangle-recommend", "delivery-dispatch-recommend", "offboard-successor-recommend"} {
		core.GET("/ai/"+kind, m.recommend(kind))
	}
	core.POST("/ai/iron-triangle", m.recommend("iron-triangle-recommend"))
	core.POST("/ai/tech-dispatch", m.recommend("delivery-dispatch-recommend"))
	core.POST("/ai/handover-successor", hr, m.recommend("offboard-successor-recommend"))
	core.POST("/ai/vendor-cert-readiness", m.vendorReadiness)
	core.GET("/ai/credential-audit", hr, m.credentialAudit)
	core.POST("/ai/leave-conflict", m.leaveConflict)
	core.POST("/ai/resume-parse", hr, m.parseResume)
	core.POST("/ai/interview-copilot", hr, m.interviewAdvice)
	talentHR.POST("/ai/talent-roi", m.roi)
	talentHR.POST("/ai/discover-contributions", m.discoverContributions)
	talentHR.POST("/ai/portrait-mine", m.minePortrait)
	for _, kind := range []string{"perf-calibration", "competency-anchor", "retention-merit", "idp-draft"} {
		talentHR.POST("/ai/"+kind, m.talentAdvice(kind))
	}
	ai := auth.Group("/ai", m.feature("synergy.portal"))
	if public == r {
		m.registerUpgrade(auth, core, ai, nil)
	} else {
		m.registerUpgrade(auth, core, ai, public)
	}
	ai.GET("/llm-config", admin, m.getLLMConfig)
	ai.POST("/llm-config", admin, m.saveLLMConfig)
	ai.PUT("/llm-config", admin, m.saveLLMConfig)
	ai.DELETE("/llm-config", admin, m.resetLLMConfig)
	ai.GET("/agents", m.agents)
	ai.POST("/agents", admin, m.saveAgent)
	ai.PUT("/agents", admin, m.saveAgent)
	ai.PUT("/agents/:id", admin, m.saveAgent)
	ai.DELETE("/agents/:id", admin, m.deleteAgent)
	ai.GET("/knowledge", m.knowledge)
	ai.POST("/knowledge", admin, m.addKnowledge)
	ai.PUT("/knowledge", admin, m.updateKnowledge)
	ai.PUT("/knowledge/:id", admin, m.updateKnowledge)
	ai.POST("/knowledge/reindex", admin, m.reindexKnowledge)
	ai.DELETE("/knowledge/:id", admin, m.deleteKnowledge)
	ai.POST("/chat", m.chat)
	ai.POST("/chat/stream", m.stream)
	ai.POST("/mcp", m.mcp)
	ai.GET("/usage-summary", m.usageSummary)
	ai.POST("/tool-audit/:id/adopt", m.adopt)
	ai.POST("/rag-search", m.ragSearch)
	erp := auth.Group("/integrations/erp", guard(func(u *shared.AuthUser) bool { return u.IsAdmin || hasRole(u, "finance") }))
	erp.GET("/outbox", m.feature(erpFeature), m.outbox)
	erp.POST("/retry/:id", m.feature(erpFeature), m.retry)
	public.POST("/integrations/finance/webhook", FinanceWebhook(deps))
	if gin.Mode() != gin.TestMode {
		m.startERP()
	}
	// 仅服务主入口注册后启动。测试路由与隔离事务不会生成后台写任务。
	if gin.Mode() != gin.TestMode && r.BasePath() == "/api/v1" && deps.Cfg != nil && deps.DB != nil && deps.DB.Dialector.Name() == "postgres" {
		knowledgeBackfillOnce.Do(func() { go m.backfillLocalKnowledge() })
	}
}
