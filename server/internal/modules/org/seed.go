package org

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

const (
	orgFile  = "04_organization_depts_users_roles.json"
	dictFile = "03_data_dictionaries_all_103.json"
)

func normalizeBrandName(s string) string {
	return strings.ReplaceAll(s, "龙讯智数", "龙讯智算")
}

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
	now := time.Now()
	for i := range doc.Dictionaries {
		d := &doc.Dictionaries[i]
		d.ID, d.SortOrder = uuid.NewString(), i+1
		d.CreatedAt, d.UpdatedAt = now, now
		// Filter dirty archive test options while preserving authentic POC terms and codes.
		cleaned := make([]DictionaryItem, 0, len(d.Items))
		for _, rawItem := range d.Items {
			if isDirtyTestDictItem(rawItem.Label) {
				continue
			}
			item := rawItem
			item.ID, item.DictionaryCode, item.SortOrder, item.Status = uuid.NewString(), d.Code, len(cleaned)+1, d.Status
			cleaned = append(cleaned, item)
		}
		d.Items = cleaned
	}
	return doc.Dictionaries, nil
}

func ensureOrgSchema(tx *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE sys_dictionaries
			ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
			ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`,
		`ALTER TABLE sys_sub_admins
			ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false,
			ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now()`,
		`DO $$
		BEGIN
			IF EXISTS (
				SELECT 1 FROM pg_constraint
				WHERE conrelid = 'sys_users'::regclass
				  AND conname = 'sys_users_org_status'
				  AND pg_get_constraintdef(oid) NOT LIKE '%disabled%'
			) THEN
				ALTER TABLE sys_users DROP CONSTRAINT sys_users_org_status;
				ALTER TABLE sys_users ADD CONSTRAINT sys_users_org_status CHECK (status IN ('active','disabled','resigned'));
			END IF;
		END $$`,
	}
	for _, stmt := range stmts {
		if err := tx.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

func cleanupDirtyDictionaryItems(tx *gorm.DB) error {
	keep := make([]string, 0, len(legitimateTestDictLabels))
	for label := range legitimateTestDictLabels {
		keep = append(keep, label)
	}
	if err := tx.Where("btrim(name) LIKE '测试%' AND btrim(name) NOT IN ?", keep).
		Delete(&DictionaryItem{}).Error; err != nil {
		return err
	}
	// If the business lose-reason dictionary ("reason") is empty after removing dirty
	// archive test placeholders, seed clean enterprise business options idempotently.
	var reasonDict Dictionary
	if err := tx.Where("code=?", "reason").Limit(1).Find(&reasonDict).Error; err != nil {
		return err
	}
	if reasonDict.ID != "" {
		var itemCount int64
		if err := tx.Model(&DictionaryItem{}).Where("dictionary_code=?", "reason").Count(&itemCount).Error; err != nil {
			return err
		}
		if itemCount == 0 {
			defaults := []DictionaryItem{
				{ID: uuid.NewString(), DictionaryCode: "reason", Code: "reason_1", Label: "需求不匹配", SortOrder: 1, Status: "有效"},
				{ID: uuid.NewString(), DictionaryCode: "reason", Code: "reason_2", Label: "价格因素", SortOrder: 2, Status: "有效"},
				{ID: uuid.NewString(), DictionaryCode: "reason", Code: "reason_3", Label: "客户无预算", SortOrder: 3, Status: "有效"},
				{ID: uuid.NewString(), DictionaryCode: "reason", Code: "reason_4", Label: "竞争对手中标", SortOrder: 4, Status: "有效"},
				{ID: uuid.NewString(), DictionaryCode: "reason", Code: "reason_5", Label: "项目暂缓或取消", SortOrder: 5, Status: "有效"},
			}
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&defaults).Error; err != nil {
				return err
			}
			_ = tx.Model(&Dictionary{}).Where("code=?", "reason").Update("updated_at", time.Now()).Error
		}
	}
	return nil
}

// SeedFromLegacyJSON imports each empty catalog independently. Existing account
// credentials and subsequent edits must survive a restart.
func SeedFromLegacyJSON(db *gorm.DB, legacyDir string) error {
	if err := db.Transaction(func(tx *gorm.DB) error {
		if err := ensureOrgSchema(tx); err != nil {
			return err
		}
		if err := tx.Exec("LOCK TABLE sys_depts, sys_roles, sys_users, sys_dictionaries, sys_sub_admins IN SHARE ROW EXCLUSIVE MODE").Error; err != nil {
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
			if err = tx.Omit("OrgMode").Create(&depts).Error; err != nil {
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
				roles = append(roles, Role{ID: id, Code: v.RoleID, Name: v.RoleName, GroupName: normalizeBrandName(v.GroupName), DataScope: scope, SortOrder: i + 1})
			}
			if err := tx.Create(&roles).Error; err != nil {
				return err
			}
		}
		if err := tx.Exec(`UPDATE sys_roles SET group_name = replace(group_name, '龙讯智数', '龙讯智算') WHERE group_name LIKE '%龙讯智数%'`).Error; err != nil {
			return err
		}
		if err := tx.Exec(`UPDATE sys_depts SET name = replace(name, '龙讯智数', '龙讯智算') WHERE name LIKE '%龙讯智数%'`).Error; err != nil {
			return err
		}
		if err := tx.Exec(`UPDATE sys_users SET dept_name = replace(dept_name, '龙讯智数', '龙讯智算') WHERE dept_name LIKE '%龙讯智数%'`).Error; err != nil {
			return err
		}
		var count int64
		if err := tx.Model(&Dictionary{}).Where("code NOT IN ?", []string{"chn_coop_stage", "chn_coop_level", "chn_ops_tier", "com_reject_reason", "sal_biz_mode", "op_renewal_lost_type"}).Count(&count).Error; err != nil {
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
		if err := cleanupDirtyDictionaryItems(tx); err != nil {
			return err
		}
		if err := seedDemoUsers(tx, depts, roles); err != nil {
			return err
		}
		return seedDefaultAdmins(tx)
	}); err != nil {
		return err
	}
	return seedInitialAuditLogs(db)
}

func seedDemoUsers(tx *gorm.DB, depts []Dept, roles []Role) error {
	byDept := map[string]string{}
	deptNameByID := map[string]string{}
	byRole := map[string]string{}
	roleNameByID := map[string]string{}
	for _, d := range depts {
		byDept[d.Name] = d.ID
		deptNameByID[d.ID] = d.Name
	}
	for _, role := range roles {
		byRole[role.Name] = role.ID
		roleNameByID[role.ID] = role.Name
	}
	demo := []User{
		{ID: "user:admin", Username: "admin", Name: "向望俊", Role: "总经理", Title: "系统管理员", Department: "龙讯智算", Phone: "13800138000", Email: "xiangwj@enterprise-oa.cn", IsAdmin: true, DataScope: shared.ScopeAll},
		{ID: "user:chenzy", Username: "chenzy", Name: "陈志远", Role: "销售总监", Title: "销售总监", Department: "销售一部", ManagerID: "user:admin", Phone: "13922886610", Email: "chenzy@enterprise-oa.cn", IsDeptLeader: true, DataScope: shared.ScopeDeptAndSub},
		{ID: "user:wanghy", Username: "wanghy", Name: "王海洋", Role: "销售职员", Title: "高级客户经理", Department: "销售一部", ManagerID: "user:chenzy", Phone: "13711229908", Email: "wanghy@enterprise-oa.cn", DataScope: shared.ScopeSelfOnly},
		{ID: "user:fangm", Username: "fangm", Name: "方明", Role: "销售职员", Title: "客户经理", Department: "销售一部", ManagerID: "user:chenzy", Phone: "13799004412", Email: "fangm@enterprise-oa.cn", DataScope: shared.ScopeSelfOnly},
		{ID: "user:lijh", Username: "lijh", Name: "李嘉豪", Role: "售前职员", Title: "售前架构师", Department: "售前部", ManagerID: "user:admin", Phone: "13760218834", Email: "lijh@enterprise-oa.cn", DataScope: shared.ScopeBusinessRelated},
		{ID: "user:wusq", Username: "wusq", Name: "吴思琪", Role: "商务职员", Title: "商务财务专员", Department: "财务部", ManagerID: "user:admin", Phone: "13622119904", Email: "wusq@enterprise-oa.cn", DataScope: shared.ScopeBusinessRelated},
	}
	ids := map[string]string{}
	for _, u := range demo {
		var found User
		q := tx.Omit("PasswordHash", "ManagerName", "OrgMode", "IsConcurrentPosting", "ConcurrentOrgModes").Where("id=? OR username=?", u.ID, u.Username).Limit(1).Find(&found)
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

	// Idempotently backfill missing profile fields (title / manager / phone / email /
	// canonical dept & role names) on accounts seeded earlier by 001_auth_sessions.sql,
	// without ever touching passwords or user-customized values.
	var existing []User
	if err := tx.Omit("PasswordHash", "ManagerName", "OrgMode", "IsConcurrentPosting", "ConcurrentOrgModes").Find(&existing).Error; err != nil {
		return err
	}
	userByID := map[string]User{}
	for _, u := range existing {
		userByID[u.ID] = u
	}
	type profilePatch struct {
		title     string
		managerID string
		phone     string
		email     string
	}
	patches := map[string]profilePatch{
		"user:admin":        {title: "总经理 / 系统管理员", phone: "13800138000", email: "xiangwj@enterprise-oa.cn"},
		"user:xiangwangjun": {title: "总经理", managerID: "user:admin", phone: "13800138001", email: "xiangwangjun@enterprise-oa.cn"},
		"user:chenzy":       {title: "销售总监", managerID: "user:admin", phone: "13922886610", email: "chenzy@enterprise-oa.cn"},
		"user:wanghy":       {title: "高级客户经理", managerID: "user:chenzy", phone: "13711229908", email: "wanghy@enterprise-oa.cn"},
		"user:fangm":        {title: "客户经理", managerID: "user:chenzy", phone: "13799004412", email: "fangm@enterprise-oa.cn"},
		"user:lijh":         {title: "售前架构师", managerID: "user:admin", phone: "13760218834", email: "lijh@enterprise-oa.cn"},
		"user:sunxm":        {title: "商务财务主管", managerID: "user:admin", phone: "13688005521", email: "sunxm@enterprise-oa.cn"},
		"user:wusq":         {title: "商务财务专员", managerID: "user:sunxm", phone: "13622119904", email: "wusq@enterprise-oa.cn"},
	}
	for id, p := range patches {
		u, ok := userByID[id]
		if !ok {
			continue
		}
		updates := map[string]any{}
		if strings.TrimSpace(u.Title) == "" && p.title != "" {
			updates["title"] = p.title
		}
		if strings.TrimSpace(u.ManagerID) == "" && p.managerID != "" {
			targetMgr := p.managerID
			if _, exists := userByID[targetMgr]; !exists {
				targetMgr = "user:admin"
			}
			if _, exists := userByID[targetMgr]; exists && targetMgr != id {
				updates["manager_id"] = targetMgr
			}
		}
		if strings.TrimSpace(u.Phone) == "" && p.phone != "" {
			updates["phone"] = p.phone
		}
		if strings.TrimSpace(u.Email) == "" && p.email != "" {
			updates["email"] = p.email
		}
		if dName := deptNameByID[u.DeptID]; dName != "" && u.Department != dName {
			updates["dept_name"] = dName
		}
		if len(u.RoleIDs) > 0 {
			if rName := roleNameByID[u.RoleIDs[0]]; rName != "" && u.Role != rName {
				updates["role_name"] = rName
			}
		}
		// Disambiguate legacy duplicate-name login alias (user:xiangwangjun vs user:admin).
		if id == "user:xiangwangjun" && u.Name == "向望俊" {
			if adminU, hasAdmin := userByID["user:admin"]; hasAdmin && adminU.Name == "向望俊" {
				updates["name"] = "向望俊（高管）"
			}
		}
		if len(updates) > 0 {
			if err := tx.Model(&User{}).Where("id=?", id).Updates(updates).Error; err != nil {
				return err
			}
		}
	}

	// Backfill empty department leaders for seeded core departments.
	deptLeaders := map[string]string{
		"dept:office":   "user:admin",
		"dept:sales-1":  "user:chenzy",
		"dept:presales": "user:lijh",
		"dept:finance":  "user:sunxm",
	}
	for deptID, leaderID := range deptLeaders {
		leader, ok := userByID[leaderID]
		if !ok {
			continue
		}
		_ = tx.Model(&Dept{}).
			Where("id=? AND (leader_id='' OR leader_id IS NULL)", deptID).
			Updates(map[string]any{"leader_id": leader.ID, "leader_name": leader.Name}).Error
	}
	return nil
}

func seedDefaultAdmins(tx *gorm.DB) error {
	var count int64
	if err := tx.Model(&SubAdmin{}).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	var adminUser User
	q := tx.Select("id, username, name").Where("id=? OR username=?", "user:admin", "admin").Limit(1).Find(&adminUser)
	if q.Error != nil {
		return q.Error
	}
	if q.RowsAffected == 0 {
		return nil
	}
	superAdmin := SubAdmin{
		ID:       "admin:super",
		UserID:   adminUser.ID,
		IsSystem: true,
		Modules:  []string{},
		OrgScope: "全公司",
		Status:   "active",
	}
	return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&superAdmin).Error
}

func seedInitialAuditLogs(db *gorm.DB) error {
	var count int64
	if err := db.Model(&AuditLog{}).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	actor := &shared.AuthUser{ID: "user:admin", Username: "admin", Name: "向望俊", IsAdmin: true}
	audit := NewAuditService(db)
	baseline := []struct {
		module   string
		action   string
		targetID string
		detail   map[string]any
	}{
		{
			module:   "系统设置",
			action:   "初始化系统安全策略",
			targetID: "sys_settings:1",
			detail: map[string]any{
				"summary":    "初始化企业基础配置与防泄密水印策略",
				"beforeData": nil,
				"afterData":  map[string]any{"companyName": "龙讯智算", "watermarkEnabled": false, "sessionTimeoutMinutes": 120},
			},
		},
		{
			module:   "组织架构",
			action:   "同步组织架构与标准角色",
			targetID: "org:baseline",
			detail: map[string]any{
				"summary":    "完成 15 个组织部门与 20 项业务角色基线导入",
				"beforeData": nil,
				"afterData":  map[string]any{"departments": 15, "roles": 20, "status": "active"},
			},
		},
		{
			module:   "数据字典",
			action:   "导入标准业务数据字典",
			targetID: "dict:catalog",
			detail: map[string]any{
				"summary":    "完成 103 组标准业务数据字典初始化并清理归档无效选项",
				"beforeData": nil,
				"afterData":  map[string]any{"dictionaries": 103, "archiveSanitized": true},
			},
		},
		{
			module:   "管理员授权",
			action:   "初始化默认系统管理员",
			targetID: "admin:super",
			detail: map[string]any{
				"summary":    "授予向望俊 (admin) 默认系统管理员权限",
				"beforeData": nil,
				"afterData":  map[string]any{"username": "admin", "name": "向望俊", "isSystem": true, "orgScope": "全公司"},
			},
		},
	}
	for _, entry := range baseline {
		audit.Record(context.Background(), actor, entry.module, entry.action, entry.targetID, entry.detail, "127.0.0.1")
	}
	return nil
}
