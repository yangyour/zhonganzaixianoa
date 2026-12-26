package rbac

import (
	"time"

	"gorm.io/gorm"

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
	var others []RolePermission
	err := db.Table("sys_roles").Select("id AS role_id, name AS role_name, data_scope").
		Where("id NOT IN (SELECT role_id FROM sys_role_permissions)").Order("id").Find(&others).Error
	if err != nil {
		return nil, err
	}
	for i := range others {
		others[i].DeniedMenuKeys = []string{}
		others[i].DefaultActions = []string{}
	}
	return append(roles, others...), nil
}
