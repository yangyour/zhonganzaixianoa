package org

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

const (
	orgFile  = "04_organization_depts_users_roles.json"
	dictFile = "03_data_dictionaries_all_103.json"
)

type archive struct {
	DepartmentTreeOrder []string
	Departments         []struct{ DepartmentName string }
	Roles               []struct{ RoleID, RoleName, GroupName string }
}

func readArchive(dir, file string, dest any) error {
	raw, err := os.ReadFile(filepath.Join(dir, file))
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, dest)
}

func (a archive) depts() ([]Dept, error) {
	names := map[string]bool{}
	for _, d := range a.Departments {
		names[d.DepartmentName] = true
	}
	var result []Dept
	var root, sales Dept
	for i, label := range a.DepartmentTreeOrder {
		name, _, _ := strings.Cut(label, " (")
		if !names[name] {
			return nil, fmt.Errorf("invalid department %q", name)
		}
		delete(names, name)
		id := map[string]string{"龙讯智算": "dept:office", "销售一部": "dept:sales-1", "售前部": "dept:presales", "财务部": "dept:finance"}[name]
		if id == "" {
			id = fmt.Sprintf("dept:%02d", i+1)
		}
		d := Dept{ID: id, Code: id, Name: name, SortOrder: i + 1, Status: "active"}
		// The legacy export stores display order without parent IDs.
		parent := root
		switch name {
		case "销售一部", "销售二部", "销售三部", "销售四部", "大客户商业部", "品牌事业部":
			parent = sales
		}
		if i > 0 {
			if parent.ID == "" {
				return nil, fmt.Errorf("missing parent for %s", name)
			}
			d.ParentID = &parent.ID
		}
		d.AncestorsPath, _ = deptPath(id, parent.AncestorsPath)
		if i == 0 {
			root = d
		}
		if name == "销售部" {
			sales = d
		}
		result = append(result, d)
	}
	if len(result) != 15 || len(names) > 0 {
		return nil, fmt.Errorf("incomplete department archive")
	}
	return result, nil
}

func legacyDictionaries(dir string) ([]Dictionary, error) {
	var doc struct{ Dictionaries []Dictionary }
	if err := readArchive(dir, dictFile, &doc); err != nil {
		return nil, err
	}
	if len(doc.Dictionaries) != 103 {
		return nil, fmt.Errorf("incomplete dictionary archive")
	}
	for i := range doc.Dictionaries {
		d := &doc.Dictionaries[i]
		d.ID, d.SortOrder = uuid.NewString(), i+1
		// Preserve the original blank dropdown choices and non-consecutive codes.
		for j := range d.Items {
			item := &d.Items[j]
			item.ID, item.DictionaryCode, item.SortOrder, item.Status = uuid.NewString(), d.Code, j+1, d.Status
		}
	}
	return doc.Dictionaries, nil
}

// SeedFromLegacyJSON imports each empty catalog independently. Existing account
// credentials and subsequent edits must survive a restart.
func SeedFromLegacyJSON(db *gorm.DB, legacyDir string) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("LOCK TABLE sys_depts, sys_roles, sys_users, sys_dictionaries IN SHARE ROW EXCLUSIVE MODE").Error; err != nil {
			return err
		}
		var depts []Dept
		var roles []Role
		if err := tx.Find(&depts).Error; err != nil {
			return err
		}
		if err := tx.Find(&roles).Error; err != nil {
			return err
		}
		var a archive
		if len(depts) == 0 || len(roles) == 0 {
			if err := readArchive(legacyDir, orgFile, &a); err != nil {
				return err
			}
		}
		if len(depts) == 0 {
			var err error
			if depts, err = a.depts(); err != nil {
				return err
			}
			if err = tx.Create(&depts).Error; err != nil {
				return err
			}
		}
		if len(roles) == 0 {
			if len(a.Roles) != 20 {
				return fmt.Errorf("incomplete role archive")
			}
			for i, v := range a.Roles {
				scope := shared.ScopeSelfOnly
				switch {
				case v.RoleName == "总经理":
					scope = shared.ScopeAll
				case strings.HasSuffix(v.RoleName, "组长") || strings.HasSuffix(v.RoleName, "经理") || strings.HasSuffix(v.RoleName, "总监"):
					scope = shared.ScopeDeptAndSub
				case v.RoleName == "售前职员":
					scope = shared.ScopeBusinessRelated
				}
				// Keep 001/002 role subjects stable and store the original SYS number as code.
				id := map[string]string{"总经理": "role:admin", "销售总监": "role:director", "销售职员": "role:sales", "售前职员": "role:presales", "售后职员": "role:delivery", "财务职员": "role:finance", "商务职员": "role:business-finance"}[v.RoleName]
				if id == "" {
					id = v.RoleID
				}
				roles = append(roles, Role{ID: id, Code: v.RoleID, Name: v.RoleName, GroupName: v.GroupName, DataScope: scope, SortOrder: i + 1})
			}
			if err := tx.Create(&roles).Error; err != nil {
				return err
			}
		}
		var count int64
		if err := tx.Model(&Dictionary{}).Count(&count).Error; err != nil {
			return err
		}
		if count == 0 {
			dictionaries, err := legacyDictionaries(legacyDir)
			if err != nil {
				return err
			}
			if err = tx.Create(&dictionaries).Error; err != nil {
				return err
			}
		}
		return seedDemoUsers(tx, depts, roles)
	})
}

func seedDemoUsers(tx *gorm.DB, depts []Dept, roles []Role) error {
	byDept := map[string]string{}
	byRole := map[string]string{}
	for _, d := range depts {
		byDept[d.Name] = d.ID
	}
	for _, role := range roles {
		byRole[role.Name] = role.ID
	}
	demo := []User{
		{ID: "user:admin", Username: "admin", Name: "向望俊", Role: "总经理", Title: "系统管理员", Department: "龙讯智算", IsAdmin: true, DataScope: shared.ScopeAll},
		{ID: "user:chenzy", Username: "chenzy", Name: "陈志远", Role: "销售总监", Title: "销售总监", Department: "销售一部", ManagerID: "user:admin", IsDeptLeader: true, DataScope: shared.ScopeDeptAndSub},
		{ID: "user:wanghy", Username: "wanghy", Name: "王海洋", Role: "销售职员", Title: "高级客户经理", Department: "销售一部", ManagerID: "user:chenzy", DataScope: shared.ScopeSelfOnly},
		{ID: "user:fangm", Username: "fangm", Name: "方明", Role: "销售职员", Title: "客户经理", Department: "销售一部", ManagerID: "user:chenzy", DataScope: shared.ScopeSelfOnly},
		{ID: "user:lijh", Username: "lijh", Name: "李嘉豪", Role: "售前职员", Title: "售前架构师", Department: "售前部", ManagerID: "user:admin", DataScope: shared.ScopeBusinessRelated},
		{ID: "user:wusq", Username: "wusq", Name: "吴思琪", Role: "商务职员", Title: "商务财务", Department: "财务部", DataScope: shared.ScopeBusinessRelated},
	}
	ids := map[string]string{}
	for _, u := range demo {
		var found User
		q := tx.Select("id").Where("id=? OR username=?", u.ID, u.Username).Limit(1).Find(&found)
		if q.Error != nil {
			return q.Error
		}
		if q.RowsAffected > 0 {
			ids[u.ID] = found.ID
			continue
		}
		u.DeptID, u.ManagerID, u.Status = byDept[u.Department], ids[u.ManagerID], "active"
		u.RoleIDs = []string{}
		if id := byRole[u.Role]; id != "" {
			u.RoleIDs = append(u.RoleIDs, id)
		}
		password := os.Getenv("OA_DEMO_PASSWORD")
		if password == "" {
			password = uuid.NewString()
		}
		if err := u.setPassword(password); err != nil {
			return err
		}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&u).Error; err != nil {
			return err
		}
		ids[u.ID] = u.ID
	}
	return nil
}
