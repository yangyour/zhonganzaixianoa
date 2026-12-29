package org

import (
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

// go-admin SetDeptPage/deptPageCall: bucket by parent once, retaining SQL sort order.
func buildDeptTree(list []Dept) []Dept {
	byParent := make(map[string][]Dept)
	for _, d := range list {
		parent := ""
		if d.ParentID != nil {
			parent = *d.ParentID
		}
		d.DirectMemberCount = d.MemberCount
		byParent[parent] = append(byParent[parent], d)
	}
	var deptPageCall func(string) []Dept
	deptPageCall = func(parent string) []Dept {
		children := byParent[parent]
		if children == nil {
			return []Dept{}
		}
		for i := range children {
			d := &children[i]
			d.Children = deptPageCall(d.ID)
			for _, sub := range d.Children {
				d.MemberCount += sub.MemberCount
			}
		}
		return children
	}
	return deptPageCall("")
}

func listDepts(db *gorm.DB, c *gin.Context) (any, error) {
	mode := c.Query("orgMode")
	memberTable := "sys_users"
	if db.Migrator().HasTable("sys_org_secondary_postings") {
		if shared.ProductLine(c) == "ecp" {
			if mode == "distributor" {
				return []Dept{}, nil
			}
			mode = "reseller"
		} else {
			memberTable = "(" + PostingRows + ")"
		}
		if mode != "" {
			if !validOrgMode(mode) {
				return nil, bad("组织类型无效")
			}
			db = db.Where("sys_depts.org_mode=?", mode)
		}
	}
	var list []Dept
	err := db.Model(&Dept{}).Select("sys_depts.*, count(u.id) AS member_count").
		Joins("LEFT JOIN " + memberTable + " u ON u.dept_id=sys_depts.id AND u.status='active'").
		Group("sys_depts.id").Order("sort_order, sys_depts.id").Find(&list).Error
	return buildDeptTree(list), err
}

func deptPath(id, parentPath string) (string, error) {
	if parentPath == "" {
		parentPath = "/0/"
	}
	if id == "" || id == "0" || strings.Contains(id, "/") || strings.Contains(parentPath, "/"+id+"/") {
		return "", bad("部门不能移到自身或下级部门")
	}
	return parentPath + id + "/", nil
}

func saveDept(tx *gorm.DB, r *mutation) (any, error) {
	// Serialize hierarchy edits so two concurrent moves cannot create a cycle.
	if err := tx.Exec("LOCK TABLE sys_depts IN SHARE ROW EXCLUSIVE MODE").Error; err != nil {
		return nil, err
	}
	d := Dept{Status: "active"}
	if !r.create {
		if err := locked(tx).First(&d, "id = ?", r.id).Error; err != nil {
			return nil, err
		}
	}
	if !r.create && r.ecp && d.OrgMode == "distributor" {
		return nil, gorm.ErrRecordNotFound
	}
	oldMode := d.OrgMode
	if r.remove {
		var n int64
		if err := tx.Model(&User{}).Where("dept_id = ?", r.id).Count(&n).Error; err != nil {
			return nil, err
		}
		if n != 0 {
			return nil, bad("请先移出部门成员")
		}
		return d, tx.Delete(&d).Error
	}
	oldPath, created := d.AncestorsPath, d.CreatedAt
	if err := r.decode(&d); err != nil {
		return nil, err
	}
	d.ID, d.CreatedAt, d.Children, d.MemberCount = r.id, created, []Dept{}, 0
	if r.create && d.Code == "" {
		d.Code = d.ID
	}
	if strings.TrimSpace(d.Name) == "" || strings.TrimSpace(d.Code) == "" {
		return nil, bad("请填写部门名称和编码")
	}
	parentPath := ""
	if d.ParentID != nil && *d.ParentID != "" && *d.ParentID != "0" {
		var p Dept
		if err := tx.First(&p, "id = ?", *d.ParentID).Error; err != nil {
			return nil, err
		}
		if d.OrgMode == "" {
			d.OrgMode = p.OrgMode
		}
		if p.OrgMode != d.OrgMode {
			return nil, bad("上级部门必须属于同一组织")
		}
		parentPath = p.AncestorsPath
	} else {
		d.ParentID = nil
	}
	if d.OrgMode == "" {
		d.OrgMode = "reseller"
	}
	if !validOrgMode(d.OrgMode) || (oldMode != "" && d.OrgMode != oldMode) || (r.ecp && d.OrgMode != "reseller") {
		return nil, bad("部门所属组织无效")
	}
	path, err := deptPath(d.ID, parentPath)
	if err != nil {
		return nil, err
	}
	d.AncestorsPath = path
	if d.LeaderID != "" {
		var leader User
		if err := tx.Select("name").First(&leader, "id=? AND status='active'", d.LeaderID).Error; err != nil {
			return nil, err
		}
		d.LeaderName = leader.Name
	}
	if r.create {
		if !tx.Migrator().HasTable("sys_org_secondary_postings") {
			return &d, tx.Omit("OrgMode").Create(&d).Error
		}
		return &d, tx.Create(&d).Error
	}
	if err := tx.Model(&d).Select("*").Omit("id", "created_at", "OrgMode").Updates(&d).Error; err != nil {
		return nil, err
	}
	if oldPath != path {
		// Replace the leading segment only. A sibling such as /0/11/ must not match /0/1/.
		if err := tx.Exec(`UPDATE sys_depts SET ancestors_path = ? || substr(ancestors_path, length(?::text)+1),
 updated_at=now() WHERE starts_with(ancestors_path, ?) AND id <> ?`, path, oldPath, oldPath, d.ID).Error; err != nil {
			return nil, err
		}
		r.detail = map[string]any{"from": oldPath, "to": path}
	}
	return d, tx.Model(&User{}).Where("dept_id=? AND dept_name<>?", d.ID, d.Name).Update("dept_name", d.Name).Error
}
