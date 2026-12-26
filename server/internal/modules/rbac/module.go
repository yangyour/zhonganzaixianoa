package rbac

import (
	"context"
	"sync"

	"github.com/casbin/casbin/v2"
	gormadapter "github.com/casbin/gorm-adapter/v3"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var _ shared.FeatureChecker = (*Module)(nil)
var _ shared.PermissionEnforcer = (*Module)(nil)

type Module struct {
	deps        *shared.Deps
	editionMu   sync.RWMutex
	policyMu    sync.RWMutex
	engine      *casbin.Enforcer
	scopes      map[string]shared.DataScopeMode
	aliases     map[string]string
	deniedMenus map[string][]string
	appendAudit func(*gorm.DB, *shared.AuthUser, string, string, string, map[string]any, string) error
}

// NewModule 在 SQL 迁移完成后调用。仅在初始策略加载成功后发布共享接口。
func NewModule(deps *shared.Deps) (*Module, error) {
	if _, err := gormadapter.NewAdapterByDB(deps.DB); err != nil {
		return nil, err
	}
	m := &Module{deps: deps, appendAudit: org.AppendAudit}
	if err := m.refresh(context.Background(), nil); err != nil {
		return nil, err
	}
	deps.Features, deps.Perm = m, m
	return m, nil
}

func (m *Module) RegisterRoutes(authed *gin.RouterGroup) {
	admin := authed.Group("/admin", func(c *gin.Context) {
		user := shared.CurrentUser(c)
		if user == nil || user.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
			return
		}
		c.Next()
	})
	admin.GET("/rbac/edition", m.getEdition)
	admin.Use(func(c *gin.Context) {
		if !shared.CurrentUser(c).IsAdmin {
			response.Forbidden(c, "仅管理员可操作")
			c.Abort()
			return
		}
		c.Next()
	})
	admin.GET("/roles/:id/menu-grants", m.getMenuGrants)
	admin.PUT("/roles/:id/menu-grants", m.putMenuGrants)

	group := admin.Group("/rbac")
	group.PUT("/edition", m.RequireAction("edition", "manage"), m.putEdition)
	group.PUT("/features", m.RequireAction("edition", "manage"), m.putFeature)
	group.GET("/matrix", m.matrix)
	group.PUT("/roles/:roleId/menus", m.putMenus)
	group.PUT("/roles/:roleId/scope", m.putScope)
	group.POST("/user-overrides", m.putOverride)
	group.DELETE("/user-overrides/:id", m.deleteOverride)

	// 兼容现有前端 edition.api.ts 使用的保存路径。
	group.PUT("/roles/:roleId/data-scope", m.putScope)
	group.PUT("/user-overrides", m.putOverride)
}

// 配置、持久化策略和新引擎在同一事务内准备，提交失败时继续使用旧策略。
func (m *Module) refresh(ctx context.Context, write func(*gorm.DB) error) error {
	m.policyMu.Lock()
	defer m.policyMu.Unlock()
	var next *casbin.Enforcer
	scopes := make(map[string]shared.DataScopeMode)
	aliases := make(map[string]string)
	denied := make(map[string][]string)
	err := m.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if write != nil {
			if err := write(tx); err != nil {
				return err
			}
		}
		roles, err := listRoles(tx)
		var overrides []UserActionOverride
		if err != nil {
			return err
		}
		if err := tx.Find(&overrides).Error; err != nil {
			return err
		}
		for _, role := range roles {
			if role.alias != "" {
				subject := roleSubject(role.RoleID)
				aliases[subject], aliases[role.alias] = role.alias, subject
				alias := role
				alias.RoleID = role.alias
				roles = append(roles, alias)
				scopes[alias.RoleID] = role.DataScope
			}
			scopes[roleSubject(role.RoleID)] = role.DataScope
			denied[roleSubject(role.RoleID)] = role.DeniedMenuKeys
			if role.alias != "" {
				denied[role.alias] = role.DeniedMenuKeys
			}
		}
		next, err = loadEngine(tx, roles, overrides)
		return err
	})
	if err == nil {
		m.engine, m.scopes, m.aliases, m.deniedMenus = next, scopes, aliases, denied
	}
	return err
}

// RefreshOrgRole 将组织页修改的范围同步到既有权限记录，保留按钮与菜单配置。
func (m *Module) RefreshOrgRole(ctx context.Context, id string, write func(*gorm.DB) error) error {
	return m.refresh(ctx, func(tx *gorm.DB) error {
		if err := write(tx); err != nil {
			return err
		}
		var r org.Role
		if err := tx.First(&r, "id=?", id).Error; err != nil {
			return err
		}
		roles, err := listRoles(tx)
		if err != nil {
			return err
		}
		for _, role := range roles {
			if role.RoleID != id {
				continue
			}
			ids := []string{id}
			if role.legacyID != "" {
				ids = append(ids, role.legacyID)
			}
			return tx.Model(&RolePermission{}).Where("role_id IN ?", ids).Updates(map[string]any{"data_scope": r.DataScope, "role_name": r.Name}).Error
		}
		return gorm.ErrRecordNotFound
	})
}
