package customer

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type handler struct{ *shared.Deps }

func RegisterRoutes(r *gin.RouterGroup, deps *shared.Deps) {
	h := handler{deps}
	g := r.Group("/customers", func(c *gin.Context) {
		u := shared.CurrentUser(c)
		if u == nil || strings.TrimSpace(u.ID) == "" {
			c.Abort()
			response.Unauthorized(c, "请先登录")
			return
		}
		if !h.enabled(c, "basics.customer") {
			c.Abort()
			response.Forbidden(c, "未开通客户档案")
		}
	})
	h.registerUpgrades(r, g)
	h.registerGrants(g)
	g.GET("/directory", h.directory)
	g.GET("/staff", h.staff)
	g.GET("/transfers", h.transfers)
	g.PUT("/:id/follow", h.follow)
	g.GET("", h.list)
	g.GET("/:id/360", h.profile)
	g.POST("", h.save)
	g.PUT("/:id", h.save)
	g.GET("/qixin-lookup", h.lookup)
	g.POST("/:id/contacts", h.contact)
	g.DELETE("/:id/contacts/:cid", h.contact)
	g.GET("/claim-requests", h.listClaims)
	g.POST("/claim-requests", h.claim)
	g.POST("/claim-requests/:id/review", h.review)
	g.POST("/transfer", h.transfer)
	g.POST("/:id/iron-triangle", h.team)
}

func (h handler) enabled(c *gin.Context, key string) bool {
	return h.Features == nil || h.Features.IsEnabled(c.Request.Context(), key)
}

func (h handler) allowed(c *gin.Context, resource, action string) bool {
	u := shared.CurrentUser(c)
	if h.Perm != nil {
		return h.Perm.HasAction(c.Request.Context(), u, resource, action)
	}
	return u.IsAdmin
}

func (h handler) db(c *gin.Context) *gorm.DB { return h.DB.WithContext(c.Request.Context()) }

func (h handler) scoped(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Table("crm_customers")
	if h.Perm != nil {
		return h.Perm.ApplyDataScope(q, u, shared.ScopeColumns{
			OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id",
			PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
		})
	}
	// Without the policy service fail closed to the current owner.
	if u.IsAdmin {
		return q
	}
	return q.Where("owner_id = ?", u.ID)
}

var (
	denied  = errors.New("无权访问该客户")
	invalid = errors.New("请检查填写的信息")
	stale   = errors.New("客户归属或申请状态已变化，请刷新")
)

func fail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, denied):
		response.Fail(c, http.StatusForbidden, 40301, err.Error())
	case errors.Is(err, stale):
		response.Fail(c, http.StatusConflict, 40901, err.Error())
	case errors.Is(err, invalid):
		response.BadRequest(c, err.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "未找到记录")
	default:
		_ = c.Error(err)
		response.ServerError(c, "客户数据处理失败")
	}
}

func (h handler) audit(c *gin.Context, action, id string, detail map[string]any) {
	if h.Audit != nil {
		h.Audit.Record(c.Request.Context(), shared.CurrentUser(c), "customer", action, id, detail, c.ClientIP())
	}
}

// Lock the customer before changing any contact, team member or ownership.
func (h handler) locked(c *gin.Context, tx *gorm.DB, id string) (customer, error) {
	var row customer
	err := h.scoped(tx, shared.CurrentUser(c)).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = denied
	}
	return row, err
}

func (h handler) canEdit(c *gin.Context, row customer) bool {
	u := shared.CurrentUser(c)
	return row.OwnerID == u.ID || u.IsAdmin || u.IsDeptLead || h.allowed(c, "customer", "edit")
}
