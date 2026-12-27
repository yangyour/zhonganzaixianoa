package operation

import "github.com/gin-gonic/gin"

func (s service) registerUpgrade(op *gin.RouterGroup, access func(string, string) gin.HandlerFunc) {
	op.POST("/renewals/coterm-preview", access(renewalFeature, "view"), s.coterm(false))
	op.POST("/renewals/coterm-merge", access(renewalFeature, "confirm"), s.coterm(true))
	op.POST("/renewals/:id/mark-lost", access(renewalFeature, "update"), s.markLost)
}
