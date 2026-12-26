package rbac

import (
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type menuGrantInput struct {
	DataScope      *shared.DataScopeMode `json:"dataScope" binding:"omitempty,oneof=ALL DEPT_AND_SUB BUSINESS_RELATED SELF_ONLY"`
	MenuIDs        []string              `json:"menuIds" binding:"required,dive,required"`
	DeniedMenuKeys []string              `json:"deniedMenuKeys" binding:"dive,required"`
	ActionPerms    []string              `json:"actionPerms" binding:"dive,required"`
}

type menuGrantSnapshot struct {
	RoleID         string               `json:"roleId"`
	RoleCode       string               `json:"roleCode"`
	RoleName       string               `json:"roleName"`
	DataScope      shared.DataScopeMode `json:"dataScope"`
	MenuIDs        []string             `json:"menuIds"`
	DeniedMenuKeys []string             `json:"deniedMenuKeys"`
	ActionPerms    []string             `json:"actionPerms"`
	UpdatedAt      *time.Time           `json:"updatedAt,omitempty"`
}

type roleMenu struct {
	RoleID string
	MenuID string
}

func (roleMenu) TableName() string { return "sys_role_menus" }

var (
	errInvalidGrant = errors.New("菜单不存在、已停用或权限编码无效")
	actionPattern   = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,100}:[a-zA-Z0-9_.-]{1,100}$`)
)

func (m *Module) getMenuGrants(c *gin.Context) {
	var snapshot menuGrantSnapshot
	err := m.deps.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		var err error
		_, snapshot, err = readMenuGrants(tx, c.Param("id"), "SHARE")
		return err
	})
	respond(c, snapshot, err)
}

// 先锁定组织角色，保证读取到的菜单、权限和数据范围来自同一次保存。
func readMenuGrants(tx *gorm.DB, id, lock string) (RolePermission, menuGrantSnapshot, error) {
	var role RolePermission
	var snapshot menuGrantSnapshot
	keys := []string{id, roleSubject(id), strings.TrimPrefix(id, "role:")}
	var matches []org.Role
	if err := tx.Clauses(clause.Locking{Strength: lock}).Where("id IN ? OR code IN ?", keys, keys).
		Order("id").Find(&matches).Error; err != nil {
		return role, snapshot, err
	}
	if len(matches) == 0 {
		return role, snapshot, gorm.ErrRecordNotFound
	}
	roles, err := listRoles(tx)
	if err != nil {
		return role, snapshot, err
	}
	for _, candidate := range roles {
		if candidate.matches(id) {
			role = candidate
			break
		}
	}
	index := slices.IndexFunc(matches, func(r org.Role) bool { return r.ID == role.RoleID })
	if index < 0 {
		return role, snapshot, gorm.ErrRecordNotFound
	}
	r := matches[index]
	snapshot = menuGrantSnapshot{
		RoleID: r.ID, RoleName: r.Name, RoleCode: r.Code, DataScope: role.DataScope,
		MenuIDs: []string{}, DeniedMenuKeys: role.DeniedMenuKeys, ActionPerms: role.DefaultActions,
	}
	if !role.UpdatedAt.IsZero() {
		snapshot.UpdatedAt = &role.UpdatedAt
	}
	err = tx.Model(&roleMenu{}).Where("role_id = ?", r.ID).Order("menu_id").Pluck("menu_id", &snapshot.MenuIDs).Error
	return role, snapshot, err
}

func (m *Module) putMenuGrants(c *gin.Context) {
	var in menuGrantInput
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查菜单列表和数据范围")
		return
	}
	var after menuGrantSnapshot
	err := m.refresh(c.Request.Context(), func(tx *gorm.DB) error {
		role, before, err := readMenuGrants(tx, c.Param("id"), "UPDATE")
		if err != nil {
			return err
		}
		if err = in.normalize(tx, before); err != nil {
			return err
		}
		if in.DataScope != nil {
			role.DataScope = *in.DataScope
		}
		role.DeniedMenuKeys, role.DefaultActions = in.DeniedMenuKeys, in.ActionPerms
		role.UpdatedAt = tx.NowFunc().UTC().Truncate(time.Microsecond)
		if err = replaceMenuGrants(tx, role, in.MenuIDs); err != nil {
			return err
		}
		after = before
		after.DataScope, after.MenuIDs, after.DeniedMenuKeys, after.ActionPerms = role.DataScope, in.MenuIDs, role.DeniedMenuKeys, role.DefaultActions
		after.UpdatedAt = &role.UpdatedAt
		return m.appendAudit(tx, shared.CurrentUser(c), "roles", "menu-grants", role.RoleID, map[string]any{
			"summary": "更新角色授权 " + role.RoleName, "beforeData": before, "afterData": after,
		}, c.ClientIP())
	})
	if errors.Is(err, errInvalidGrant) {
		response.BadRequest(c, err.Error())
		return
	}
	respond(c, after, err)
}

func uniqueValues(values []string) []string {
	for i := range values {
		values[i] = strings.TrimSpace(values[i])
	}
	slices.Sort(values)
	return slices.Compact(values)
}

// 仅提交 menuIds 时按按钮变化调整动作，不把菜单种子中的查看节点当成新增授权。
func (in *menuGrantInput) normalize(tx *gorm.DB, before menuGrantSnapshot) error {
	in.MenuIDs = uniqueValues(in.MenuIDs)
	selected := make(map[string]bool, len(in.MenuIDs))
	for _, id := range in.MenuIDs {
		if id == "" {
			return errInvalidGrant
		}
		selected[id] = true
	}
	var menus []struct{ ID, ParentID, MenuKey, MenuType, Perms string }
	if err := tx.Table("sys_menus").Clauses(clause.Locking{Strength: "SHARE"}).
		Select("id, parent_id, menu_key, menu_type, perms").Where("status = ?", "active").Order("id").Find(&menus).Error; err != nil {
		return err
	}
	parents := make(map[string]string, len(menus))
	for _, menu := range menus {
		parents[menu.ID] = menu.ParentID
	}
	// 允许客户端只传叶子节点；禁用父目录时子节点也不可授权。
	for _, id := range in.MenuIDs {
		seen := map[string]bool{}
		for id != "" {
			parent, active := parents[id]
			if !active || seen[id] {
				return errInvalidGrant
			}
			if !selected[id] {
				in.MenuIDs = append(in.MenuIDs, id)
				selected[id] = true
			}
			seen[id] = true
			id = parent
		}
	}
	slices.Sort(in.MenuIDs)
	if in.DeniedMenuKeys == nil && len(in.MenuIDs) > 0 && slices.Equal(in.MenuIDs, before.MenuIDs) {
		in.DeniedMenuKeys = append([]string{}, before.DeniedMenuKeys...)
	}
	if in.DeniedMenuKeys == nil {
		in.DeniedMenuKeys = []string{}
		for _, menu := range menus {
			if menu.MenuType != "F" && !selected[menu.ID] {
				in.DeniedMenuKeys = append(in.DeniedMenuKeys, menu.MenuKey)
			}
		}
	}
	if in.ActionPerms == nil {
		in.ActionPerms = []string{}
		if len(in.MenuIDs) > 0 {
			previous := make(map[string]bool, len(before.MenuIDs))
			for _, id := range before.MenuIDs {
				previous[id] = true
			}
			kept, removed := map[string]bool{}, map[string]bool{}
			for _, menu := range menus {
				if menu.MenuType != "F" || menu.Perms == "" {
					continue
				}
				if selected[menu.ID] {
					kept[menu.Perms] = true
					if !previous[menu.ID] {
						in.ActionPerms = append(in.ActionPerms, menu.Perms)
					}
				} else if previous[menu.ID] {
					removed[menu.Perms] = true
				}
			}
			// 同码按钮全部取消才撤权。未在可编辑树中出现的动作沿用原授权。
			for _, code := range before.ActionPerms {
				if !removed[code] || kept[code] {
					in.ActionPerms = append(in.ActionPerms, code)
				}
			}
		}
	}
	in.DeniedMenuKeys = uniqueValues(in.DeniedMenuKeys)
	in.ActionPerms = uniqueValues(in.ActionPerms)
	if slices.Contains(in.DeniedMenuKeys, "") {
		return errInvalidGrant
	}
	for _, action := range in.ActionPerms {
		if !actionPattern.MatchString(action) {
			return errInvalidGrant
		}
	}
	return nil
}

func replaceMenuGrants(tx *gorm.DB, role RolePermission, ids []string) error {
	if err := tx.Where("role_id = ?", role.RoleID).Delete(&roleMenu{}).Error; err != nil {
		return err
	}
	if len(ids) > 0 {
		rows := make([]roleMenu, len(ids))
		for i, id := range ids {
			rows[i] = roleMenu{RoleID: role.RoleID, MenuID: id}
		}
		if err := tx.CreateInBatches(&rows, 500).Error; err != nil {
			return err
		}
	}
	if err := checkRow(tx.Model(&org.Role{}).Where("id = ?", role.RoleID).Update("data_scope", role.DataScope)); err != nil {
		return err
	}
	rows := []RolePermission{role}
	if role.legacyID != "" {
		legacy := role
		legacy.RoleID = role.legacyID
		rows = append(rows, legacy)
	}
	return tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "role_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"role_name", "data_scope", "denied_menu_keys", "default_actions", "updated_at"}),
	}).Create(&rows).Error
}

// 目录、分组、页面任一被显式禁用都不能直接访问。与角色权限在同一事务提交后刷新。
func MenuDenied(perm shared.PermissionEnforcer, u *shared.AuthUser, keys ...string) bool {
	m, ok := perm.(*Module)
	if !ok || u == nil || u.IsAdmin {
		return false
	}
	m.policyMu.RLock()
	defer m.policyMu.RUnlock()
	for _, role := range u.RoleIDs {
		for _, key := range keys {
			if slices.Contains(m.deniedMenus[roleSubject(role)], key) {
				return true
			}
		}
	}
	return false
}

func RequireMenu(deps *shared.Deps, keys ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if MenuDenied(deps.Perm, shared.CurrentUser(c), keys...) {
			response.Forbidden(c, "无权访问此页面")
			c.Abort()
		}
	}
}
