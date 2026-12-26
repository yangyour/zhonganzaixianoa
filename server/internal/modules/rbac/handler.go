package rbac

import (
	"errors"
	"maps"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func respond(c *gin.Context, data any, err error) {
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在")
	default:
		response.ServerError(c, "权限配置读写失败")
	}
}

func (m *Module) getEdition(c *gin.Context) {
	cfg, err := m.activeEdition(c.Request.Context())
	respond(c, cfg, err)
}

func (m *Module) putEdition(c *gin.Context) {
	var req struct {
		EditionID string `json:"editionId"`
	}
	if c.ShouldBindJSON(&req) != nil || presets[req.EditionID] == nil {
		response.BadRequest(c, "请选择有效套餐")
		return
	}
	cfg, err := m.changeEdition(c.Request.Context(), shared.CurrentUser(c).ID, func(cfg *EditionConfig) {
		cfg.EditionID = req.EditionID
		cfg.EnabledFeatures = maps.Clone(presets[req.EditionID])
	})
	respond(c, cfg, err)
}

func (m *Module) putFeature(c *gin.Context) {
	var req struct {
		Key     string `json:"key" binding:"required"`
		Enabled *bool  `json:"enabled" binding:"required"`
	}
	if c.ShouldBindJSON(&req) != nil {
		response.BadRequest(c, "请指定功能和开关状态")
		return
	}
	if _, known := presets["enterprise"][req.Key]; !known {
		response.BadRequest(c, "功能不存在")
		return
	}
	cfg, err := m.changeEdition(c.Request.Context(), shared.CurrentUser(c).ID, func(cfg *EditionConfig) {
		cfg.EnabledFeatures[req.Key] = *req.Enabled
	})
	respond(c, cfg, err)
}

func (m *Module) matrix(c *gin.Context) {
	var overrides []UserActionOverride
	db := m.deps.DB.WithContext(c.Request.Context())
	roles, err := listRoles(db)
	if err == nil {
		err = db.Order("id").Find(&overrides).Error
	}
	if err != nil {
		respond(c, nil, err)
		return
	}
	edition, err := m.activeEdition(c.Request.Context())
	scopes := make(map[string]shared.DataScopeMode)
	menus := make(map[string][]string)
	for _, role := range roles {
		key := strings.TrimPrefix(role.RoleID, "role:")
		scopes[key] = role.DataScope
		menus[key] = role.DeniedMenuKeys
		if role.alias != "" {
			alias := strings.TrimPrefix(role.alias, "role:")
			scopes[alias], menus[alias] = role.DataScope, role.DeniedMenuKeys
		}
	}
	for i, o := range overrides {
		overrides[i].Permission = o.ResourceCode + ":" + o.ActionCode
	}
	respond(c, gin.H{"edition": edition, "roles": roles, "roleDataScopes": scopes, "roleDeniedMenus": menus, "userActionOverrides": overrides}, err)
}

func (m *Module) putMenus(c *gin.Context) {
	var req struct {
		Keys  []string `json:"deniedMenuKeys" binding:"dive,required,max=100"`
		Menus []string `json:"deniedMenus" binding:"dive,required,max=100"`
	}
	if c.ShouldBindJSON(&req) != nil || (req.Keys == nil && req.Menus == nil) {
		response.BadRequest(c, "请提供禁用菜单列表")
		return
	}
	if req.Keys == nil {
		req.Keys = req.Menus
	}
	err := m.updateRole(c, "denied_menu_keys", func(role *RolePermission) { role.DeniedMenuKeys = req.Keys })
	respond(c, gin.H{"deniedMenuKeys": req.Keys}, err)
}

func (m *Module) updateRole(c *gin.Context, field string, change func(*RolePermission)) error {
	id := c.Param("roleId")
	return m.refresh(c.Request.Context(), func(tx *gorm.DB) error {
		roles, err := listRoles(tx)
		if err != nil {
			return err
		}
		for _, role := range roles {
			if !role.matches(id) {
				continue
			}
			change(&role)
			role.UpdatedAt = tx.NowFunc()
			return tx.Clauses(clause.OnConflict{
				Columns:   []clause.Column{{Name: "role_id"}},
				DoUpdates: clause.AssignmentColumns([]string{field, "updated_at"}),
			}).Create(&role).Error
		}
		return gorm.ErrRecordNotFound
	})
}

func checkRow(result *gorm.DB) error {
	if result.Error == nil && result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return result.Error
}

func (m *Module) putScope(c *gin.Context) {
	var req struct {
		DataScope shared.DataScopeMode `json:"dataScope"`
		Scope     shared.DataScopeMode `json:"scope"`
	}
	if c.ShouldBindJSON(&req) != nil {
		response.BadRequest(c, "请选择有效的数据范围")
		return
	}
	if req.DataScope != "" {
		req.Scope = req.DataScope
	}
	switch req.Scope {
	case shared.ScopeAll, shared.ScopeDeptAndSub, shared.ScopeBusinessRelated, shared.ScopeSelfOnly:
	default:
		response.BadRequest(c, "请选择有效的数据范围")
		return
	}
	err := m.updateRole(c, "data_scope", func(role *RolePermission) { role.DataScope = req.Scope })
	respond(c, gin.H{"dataScope": req.Scope}, err)
}

func (m *Module) putOverride(c *gin.Context) {
	var req struct {
		UserID     string `json:"userId" binding:"required,max=90"`
		UserName   string `json:"userName" binding:"required,max=100"`
		Resource   string `json:"resourceCode" binding:"max=100"`
		Action     string `json:"actionCode" binding:"max=100"`
		Permission string `json:"permission" binding:"max=201"`
		Effect     string `json:"effect" binding:"oneof=ALLOW DENY CLEAR"`
	}
	if c.ShouldBindJSON(&req) != nil || (req.Effect == "CLEAR" && c.Request.Method != "PUT") {
		response.BadRequest(c, "请检查用户、操作和授权方式")
		return
	}
	if req.Resource == "" && req.Action == "" {
		req.Resource, req.Action, _ = strings.Cut(req.Permission, ":")
	}
	o := UserActionOverride{UserID: userSubject(strings.TrimSpace(req.UserID)), UserName: strings.TrimSpace(req.UserName),
		ResourceCode: strings.TrimSpace(req.Resource), ActionCode: strings.TrimSpace(req.Action), Effect: req.Effect, UpdatedBy: shared.CurrentUser(c).ID}
	if o.UserID == "user:" || len([]rune(o.UserID)) > 90 || o.UserName == "" || o.ResourceCode == "" || o.ActionCode == "" || len([]rune(o.ResourceCode)) > 100 || len([]rune(o.ActionCode)) > 100 {
		response.BadRequest(c, "请检查用户和操作")
		return
	}
	o.Permission = o.ResourceCode + ":" + o.ActionCode
	err := m.refresh(c.Request.Context(), func(tx *gorm.DB) error {
		if o.Effect == "CLEAR" {
			return tx.Where("user_id = ? AND resource_code = ? AND action_code = ?", o.UserID, o.ResourceCode, o.ActionCode).Delete(&UserActionOverride{}).Error
		}
		o.UpdatedAt = tx.NowFunc()
		return tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "user_id"}, {Name: "resource_code"}, {Name: "action_code"}},
			DoUpdates: clause.AssignmentColumns([]string{"user_name", "effect", "updated_by", "updated_at"}),
		}, clause.Returning{}).Create(&o).Error
	})
	respond(c, o, err)
}

func (m *Module) deleteOverride(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		response.BadRequest(c, "授权编号无效")
		return
	}
	err = m.refresh(c.Request.Context(), func(tx *gorm.DB) error {
		return checkRow(tx.Delete(&UserActionOverride{}, id))
	})
	respond(c, gin.H{"id": id}, err)
}
