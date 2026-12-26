package rbac

import (
	"time"

	"gorm.io/gorm"

	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/shared"
)

type EditionConfig struct {
	ID              int             `gorm:"primaryKey" json:"-"`
	EditionID       string          `json:"editionId"`
	EnabledFeatures map[string]bool `gorm:"type:jsonb;serializer:json" json:"features"`
	UpdatedBy       string          `json:"updatedBy"`
	UpdatedAt       time.Time       `json:"updatedAt"`
}

func (EditionConfig) TableName() string { return "sys_edition_config" }

type RolePermission struct {
	alias          string
	legacyID       string
	RoleID         string               `gorm:"primaryKey" json:"roleId"`
	RoleName       string               `json:"roleName"`
	DataScope      shared.DataScopeMode `json:"dataScope"`
	DeniedMenuKeys []string             `gorm:"type:jsonb;serializer:json" json:"deniedMenuKeys"`
	DefaultActions []string             `gorm:"type:jsonb;serializer:json" json:"defaultActions"`
	UpdatedAt      time.Time            `json:"updatedAt"`
}

func (RolePermission) TableName() string { return "sys_role_permissions" }

type UserActionOverride struct {
	Permission   string    `gorm:"-" json:"permission"`
	ID           int64     `gorm:"primaryKey" json:"id"`
	UserID       string    `json:"userId"`
	UserName     string    `json:"userName"`
	ResourceCode string    `json:"resourceCode"`
	ActionCode   string    `json:"actionCode"`
	Effect       string    `json:"effect"`
	UpdatedBy    string    `json:"updatedBy"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

func (UserActionOverride) TableName() string { return "sys_user_action_overrides" }

// 组织模块可在 RBAC 初始化之后导入或新增角色。尚未单独配置的角色沿用组织范围。
func listRoles(db *gorm.DB) ([]RolePermission, error) {
	var roles []RolePermission
	if err := db.Order("role_id").Find(&roles).Error; err != nil {
		return nil, err
	}
	if !db.Migrator().HasTable("sys_roles") {
		return roles, nil
	}
	var orgRoles []org.Role
	if err := db.Order("id").Find(&orgRoles).Error; err != nil {
		return nil, err
	}
	// 组织 ID 优先。编码可能与另一个角色的 ID 重名，不允许借别名跨角色授权。
	ids := make(map[string]bool)
	for _, r := range orgRoles {
		ids[roleSubject(r.ID)] = true
	}
	saved := make(map[string]RolePermission)
	for _, p := range roles {
		saved[p.RoleID] = p
	}
	result := make([]RolePermission, 0, len(orgRoles))
	for _, r := range orgRoles {
		p, ok := saved[r.ID]
		delete(saved, r.ID)
		alias := roleSubject(r.Code)
		if alias != r.ID && r.Code != "" && (!ids[alias] || alias == roleSubject(r.ID)) {
			// 旧版登录和授权可能只保留 role:<code>，组织关联始终用 sys_roles.id。
			if legacy, exists := saved[alias]; exists {
				if !ok {
					p, ok = legacy, true
				}
				p.legacyID = alias
				delete(saved, alias)
			}
			if alias != roleSubject(r.ID) {
				p.alias = alias
			}
		}
		if !ok {
			p.DataScope = r.DataScope
			p.DeniedMenuKeys, p.DefaultActions = []string{}, []string{}
		}
		p.RoleID, p.RoleName = r.ID, r.Name
		result = append(result, p)
	}
	// 保留仅存在于旧版 RBAC 的主体。
	for _, p := range roles {
		if _, ok := saved[p.RoleID]; ok {
			result = append(result, p)
		}
	}
	return result, nil
}

func (p RolePermission) matches(id string) bool {
	return p.RoleID == id || roleSubject(p.RoleID) == roleSubject(id) || p.alias == roleSubject(id)
}
