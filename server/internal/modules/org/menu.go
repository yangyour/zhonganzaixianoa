package org

import (
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func (m *Module) registerMenus(admin *gin.RouterGroup) {
	admin.GET("/menus", m.read(listMenus))
	admin.POST("/menus", m.write("menus", "create", saveMenu))
	admin.PUT("/menus/:id", m.write("menus", "update", saveMenu))
	admin.DELETE("/menus/:id", m.write("menus", "delete", saveMenu))
}

// MenuFields contains only client-editable fields. Decode into the current
// values for partial PUTs, so null clears parentId and omission preserves it.
type MenuFields struct {
	ParentID   *string `json:"parentId"`
	MenuKey    string  `json:"menuKey"`
	MenuType   string  `json:"menuType"`
	Title      string  `json:"title"`
	Path       string  `json:"path"`
	Component  string  `json:"component"`
	Icon       string  `json:"icon"`
	Perms      string  `json:"perms"`
	FeatureKey string  `json:"featureKey"`
	SortOrder  int     `json:"sortOrder"`
	Visible    bool    `json:"visible"`
	Status     string  `json:"status"`
}

type menuNode struct {
	ID string `json:"id"`
	MenuFields
	IsSystem  bool       `json:"isSystem"`
	CreatedAt time.Time  `json:"-"`
	UpdatedAt time.Time  `json:"updatedAt"`
	Children  []menuNode `gorm:"-" json:"children,omitempty"`
}

func (menuNode) TableName() string { return "sys_menus" }

type menuList struct {
	Tree  []menuNode `json:"tree"`
	Flat  []menuNode `json:"flat"`
	Total int        `json:"total"`
}

func listMenus(db *gorm.DB, c *gin.Context) (any, error) {
	kind, status := c.Query("menuType"), c.Query("status")
	if kind != "" && kind != "ALL" && !validMenuType(kind) {
		return nil, bad("请选择有效的菜单类型")
	}
	if status != "" && status != "ALL" && !validMenuStatus(status) {
		return nil, bad("请选择有效的菜单状态")
	}
	var rows []menuNode
	if err := db.Order("sort_order, id").Find(&rows).Error; err != nil {
		return nil, err
	}
	keyword := strings.ToLower(strings.TrimSpace(c.Query("keyword")))
	matches := func(n menuNode) bool {
		if kind != "" && kind != "ALL" && kind != n.MenuType || status != "" && status != "ALL" && status != n.Status {
			return false
		}
		if keyword == "" {
			return true
		}
		for _, s := range []string{n.Title, n.MenuKey, n.Path, n.Perms, n.FeatureKey} {
			if strings.Contains(strings.ToLower(s), keyword) {
				return true
			}
		}
		return false
	}

	// Keep ancestors in the tree for context, but count only actual matches.
	byParent := make(map[string][]menuNode)
	for _, n := range rows {
		parent := ""
		if n.ParentID != nil {
			parent = *n.ParentID
		}
		byParent[parent] = append(byParent[parent], n)
	}
	flat := make([]menuNode, 0, len(rows))
	var walk func(string) []menuNode
	walk = func(parent string) []menuNode {
		tree := []menuNode{}
		for _, n := range byParent[parent] {
			hit := matches(n)
			if hit {
				flat = append(flat, n)
			}
			n.Children = walk(n.ID)
			if hit || len(n.Children) > 0 {
				tree = append(tree, n)
			}
		}
		return tree
	}
	tree := walk("")
	return menuList{Tree: tree, Flat: flat, Total: len(flat)}, nil
}

func validMenuType(s string) bool   { return s == "M" || s == "C" || s == "F" }
func validMenuStatus(s string) bool { return s == "active" || s == "disabled" }

var menuPermission = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,100}:[a-zA-Z0-9_.-]{1,100}$`)

func (n *menuNode) validate() error {
	n.MenuKey = strings.TrimSpace(n.MenuKey)
	n.Title = strings.TrimSpace(n.Title)
	n.Path = strings.TrimSpace(n.Path)
	n.Perms = strings.TrimSpace(n.Perms)
	n.FeatureKey = strings.TrimSpace(n.FeatureKey)
	if n.Title == "" || n.MenuKey == "" {
		return bad("请填写菜单名称和标识")
	}
	if !validMenuType(n.MenuType) || !validMenuStatus(n.Status) {
		return bad("请选择有效的菜单类型和状态")
	}
	if n.MenuType == "C" && n.Path == "" {
		return bad("请填写页面路由")
	}
	if (n.MenuType == "F" || n.Perms != "") && !menuPermission.MatchString(n.Perms) {
		return bad("请按“资源:操作”填写权限标识")
	}
	return nil
}

func checkMenuParent(tx *gorm.DB, n *menuNode) error {
	if n.ParentID == nil {
		if n.MenuType == "F" {
			return bad("请为按钮权限选择上级页面")
		}
		return nil
	}
	// UNION also terminates if the existing ancestor chain already contains a loop.
	var ancestors []menuNode
	if err := tx.Raw(`WITH RECURSIVE parents AS (
        SELECT id, parent_id, menu_type FROM sys_menus WHERE id = ?
        UNION
        SELECT m.id, m.parent_id, m.menu_type FROM sys_menus m JOIN parents p ON m.id = p.parent_id
    ) SELECT * FROM parents`, *n.ParentID).Scan(&ancestors).Error; err != nil {
		return err
	}
	var parentType string
	for _, a := range ancestors {
		if a.ID == n.ID {
			return bad("不能将菜单移到自身或下级菜单")
		}
		if a.ID == *n.ParentID {
			parentType = a.MenuType
		}
	}
	if parentType == "" {
		return bad("上级菜单不存在")
	}
	if n.MenuType == "F" && parentType != "C" {
		return bad("请为按钮权限选择上级页面")
	}
	if n.MenuType != "F" && parentType != "M" {
		return bad("请选择目录作为上级菜单")
	}
	return nil
}

func saveMenu(tx *gorm.DB, r *mutation) (any, error) {
	// Serialize moves and child checks, as in saveDept. Reads remain concurrent.
	if tx.Dialector.Name() == "postgres" {
		if err := tx.Exec("LOCK TABLE sys_menus IN SHARE ROW EXCLUSIVE MODE").Error; err != nil {
			return nil, err
		}
	}
	n := menuNode{ID: r.id, MenuFields: MenuFields{Status: "active", Visible: true}}
	r.detail = map[string]any{}
	if !r.create {
		if err := locked(tx).First(&n, "id = ?", r.id).Error; err != nil {
			return nil, err
		}
		r.detail["beforeData"] = n
	}
	oldType := n.MenuType
	if r.remove {
		if n.IsSystem {
			return nil, bad("内置菜单不能删除")
		}
	} else {
		fields := n.MenuFields
		// A non-null JSON string would otherwise mutate the audit snapshot's pointer.
		if fields.ParentID != nil {
			parent := *fields.ParentID
			fields.ParentID = &parent
		}
		if err := r.decode(&fields); err != nil {
			return nil, err
		}
		n.MenuFields = fields
		if err := n.validate(); err != nil {
			return nil, err
		}
		if err := checkMenuParent(tx, &n); err != nil {
			return nil, err
		}
	}
	if !r.create && (r.remove || oldType != n.MenuType) {
		var count int64
		if err := tx.Model(&menuNode{}).Where("parent_id = ?", r.id).Count(&count).Error; err != nil {
			return nil, err
		}
		if count > 0 {
			return nil, bad("请先移出或删除下级菜单")
		}
	}
	if r.remove {
		r.detail["summary"] = "删除菜单 " + n.Title
		return n, tx.Delete(&n).Error
	}
	if err := r.persist(tx, &n); err != nil {
		return nil, err
	}
	r.detail["summary"] = "维护菜单 " + n.Title
	r.detail["afterData"] = n
	return n, nil
}
