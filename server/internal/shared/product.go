package shared

import (
	"context"
	"github.com/gin-gonic/gin"
)

type productScope struct{ line, mode string }

// Only the authenticated session can grant distributor access. Headers are client hints.
func WithProduct(ctx context.Context, line, mode string) context.Context {
	if line != "dmp" {
		line = "ecp"
		mode = "reseller"
	}
	if mode != "distributor" {
		mode = "reseller"
	}
	return context.WithValue(ctx, productScope{}, productScope{line, mode})
}

func Distributor(ctx context.Context) bool {
	s, _ := ctx.Value(productScope{}).(productScope)
	return s.line == "dmp" && s.mode == "distributor"
}

func OrgMode(c *gin.Context) string {
	if Distributor(c.Request.Context()) {
		return "distributor"
	}
	return "reseller"
}
func ProductLine(c *gin.Context) string { return ContextProductLine(c.Request.Context()) }
func ContextProductLine(ctx context.Context) string {
	s, _ := ctx.Value(productScope{}).(productScope)
	if s.line == "dmp" {
		return "dmp"
	}
	return "ecp"
}

func ContextOrgMode(ctx context.Context) string {
	s, _ := ctx.Value(productScope{}).(productScope)
	return s.mode
}
