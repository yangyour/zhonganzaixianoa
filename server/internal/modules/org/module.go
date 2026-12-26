package org

import (
	"os"
	"path/filepath"
	"strconv"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type Module struct {
	deps *shared.Deps
	*AuditService
}

func NewModule(deps *shared.Deps) *Module {
	m := &Module{deps, NewAuditService(deps.DB)}
	deps.Audit = m.AuditService
	return m
}

// RegisterRoutes runs after migrations. Return seed errors to the startup coordinator.
func (m *Module) RegisterRoutes(authed *gin.RouterGroup) error {
	dir := os.Getenv("OA_LEGACY_DIR")
	if dir == "" {
		dir = filepath.Join("docs", "legacy-raw-data")
		if _, err := os.Stat(dir); os.IsNotExist(err) {
			dir = filepath.Join("..", dir)
		}
	}
	if err := SeedFromLegacyJSON(m.deps.DB, dir); err != nil {
		return err
	}
	admin := authed.Group("/admin", func(c *gin.Context) {
		user := shared.CurrentUser(c)
		if user == nil {
			response.Unauthorized(c, "请先登录")
			c.Abort()
			return
		}
		if !user.IsAdmin {
			response.Forbidden(c, "需要管理员权限")
			c.Abort()
			return
		}
		c.Next()
	})
	m.registerMenus(admin)
	m.registerPosts(admin)
	m.registerConfigs(admin)
	org := admin.Group("/org")
	org.GET("/depts", m.read(func(db *gorm.DB, c *gin.Context) (any, error) { return listDepts(db) }))
	org.GET("/users", m.read(listUsers))
	org.GET("/roles", m.read(func(db *gorm.DB, c *gin.Context) (any, error) { return listRoles(db) }))
	for _, route := range []struct {
		path string
		save writeFunc
	}{{"depts", saveDept}, {"users", saveUser}, {"roles", saveRole}} {
		org.POST("/"+route.path, m.write(route.path, "create", route.save))
		org.PUT("/"+route.path, m.write(route.path, "update", route.save))
		org.PUT("/"+route.path+"/:id", m.write(route.path, "update", route.save))
	}
	org.DELETE("/depts", m.write("depts", "delete", saveDept))
	org.DELETE("/depts/:id", m.write("depts", "delete", saveDept))
	org.POST("/users/:id/reset-password", m.write("users", "reset-password", resetPassword))
	org.POST("/users/:id/handover", m.write("users", "handover", handover))
	org.PUT("/roles/:id/members", m.write("roles", "members", assignMembers))

	sys := admin.Group("/system")
	m.registerExternal(sys)
	sys.GET("/dictionaries", m.read(func(db *gorm.DB, c *gin.Context) (any, error) {
		if kw := c.Query("keyword"); kw != "" {
			term := "%" + kw + "%"
			db = db.Where("code ILIKE ? OR name ILIKE ? OR category ILIKE ? OR code IN (SELECT dictionary_code FROM sys_dictionary_items WHERE code ILIKE ? OR name ILIKE ?)", term, term, term, term, term)
		}
		if status := c.Query("status"); status != "" {
			db = db.Where("status=?", status)
		}
		return listDictionaries(db, c.Query("code"), c.Query("category"))
	}))
	sys.POST("/dictionaries", m.write("dictionaries", "create", createDictionary))
	sys.PUT("/dictionaries/:code", m.write("dictionaries", "update", updateDictionary))
	const items = "/dictionaries/:code/items"
	sys.POST(items, m.write("dictionary-items", "create", saveItem))
	for _, path := range []string{items, items + "/:id"} {
		sys.PUT(path, m.write("dictionary-items", "update", saveItem))
		sys.DELETE(path, m.write("dictionary-items", "delete", saveItem))
	}
	sys.GET("/settings", m.read(func(db *gorm.DB, c *gin.Context) (any, error) {
		var v Settings
		return &v, db.First(&v, 1).Error
	}))
	sys.PUT("/settings", m.write("settings", "update", saveSettings))
	sys.POST("/admins", m.write("admins", "create", saveAdmin))
	for _, path := range []string{"/admins", "/admins/:id"} {
		sys.GET(path, m.read(func(db *gorm.DB, c *gin.Context) (any, error) {
			return listAdmins(db, c.Param("id"))
		}))
		sys.PUT(path, m.write("admins", "update", saveAdmin))
		sys.DELETE(path, m.write("admins", "delete", saveAdmin))
	}
	registerCRUD[OAuthClient](sys, m, "oauth-clients", saveClient)
	sys.POST("/oauth-clients/:id/rotate-secret", m.write("oauth-clients", "rotate-secret", rotateClientSecret))
	sys.GET("/audit-logs", m.read(func(db *gorm.DB, c *gin.Context) (any, error) {
		page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
		size, _ := strconv.Atoi(c.DefaultQuery("pageSize", "50"))
		if page < 1 || size < 1 || size > 500 {
			return nil, bad("分页参数无效")
		}
		return auditPage(db, page, size, auditQueryFilter{
			StartDate: c.Query("startDate"),
			EndDate:   c.Query("endDate"),
			Module:    c.Query("module"),
			Operator:  c.Query("operator"),
			Keyword:   c.Query("keyword"),
		})
	}))
	sys.GET("/runtime", m.runtime)
	return nil
}

func registerCRUD[T any](group *gin.RouterGroup, m *Module, name string, save writeFunc) {
	group.POST("/"+name, m.write(name, "create", save))
	for _, path := range []string{"/" + name, "/" + name + "/:id"} {
		group.GET(path, m.read(func(db *gorm.DB, c *gin.Context) (any, error) {
			if id := c.Param("id"); id != "" {
				var one T
				return &one, db.First(&one, "id=?", id).Error
			}
			var list []T
			err := db.Order("id").Find(&list).Error
			return list, err
		}))
		group.PUT(path, m.write(name, "update", save))
		group.DELETE(path, m.write(name, "delete", save))
	}
}
