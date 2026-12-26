package rbac

import (
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/shared"
)

// 使用 GORM 绑定标识符，支持带表别名的列名。
func column(name, fallback string) clause.Column {
	if name == "" {
		name = fallback
	}
	if table, col, ok := strings.Cut(name, "."); ok {
		return clause.Column{Table: table, Name: col}
	}
	return clause.Column{Name: name}
}

func (m *Module) ApplyDataScope(db *gorm.DB, user *shared.AuthUser, cols shared.ScopeColumns) *gorm.DB {
	if user == nil || user.ID == "" {
		return db.Where("1 = 0")
	}
	if user.IsAdmin {
		return db
	}
	// 角色范围更新后，已登录用户下次查询立即使用新范围。
	m.policyMu.RLock()
	defer m.policyMu.RUnlock()
	found := false
	for _, id := range user.RoleIDs {
		if scope, ok := m.scopes[roleSubject(id)]; ok {
			db = applyScope(db, user, scope, cols)
			found = true
		}
	}
	if found {
		return db
	}
	return applyScope(db, user, user.DataScope, cols)
}

func applyScope(db *gorm.DB, u *shared.AuthUser, scope shared.DataScopeMode, cols shared.ScopeColumns) *gorm.DB {
	owner := column(cols.OwnerCol, "owner_id")
	switch scope {
	case shared.ScopeAll:
		return db
	case shared.ScopeSelfOnly:
		return db.Where("? = ?", owner, u.ID)
	case shared.ScopeDeptAndSub:
		// 只按负责人查组织，不能用业务单据的部门直接放行整个同级部门。
		if !u.IsDeptLead || u.DeptID == "" {
			return db.Where("(? = ? OR ? IN (SELECT id FROM sys_users WHERE manager_id = ?))", owner, u.ID, owner, u.ID)
		}
		return db.Where(`(? = ? OR ? IN (
            SELECT member.id FROM sys_users AS member
            WHERE member.manager_id = ? OR (
                member.id <> ? AND member.dept_id IN (
                    SELECT d.id FROM sys_org_depts AS d
                    WHERE d.id <> ? AND ? = ANY(string_to_array(d.ancestors_path, '/'))
                )
            )
        ))`, owner, u.ID, owner, u.ID, u.ManagerID, u.DeptID, u.DeptID)
	case shared.ScopeBusinessRelated:
		// to_jsonb 同时兼容 PostgreSQL 数组和 JSONB 字符串数组。
		return db.Where(`(? = ? OR ? = ? OR ? = ? OR to_jsonb(?) @> jsonb_build_array(?::text))`,
			column(cols.SalesCol, "sales_owner"), u.ID,
			column(cols.PreSalesCol, "pre_sales_owner"), u.ID,
			column(cols.AfterSalesCol, "after_sales_owner"), u.ID,
			column(cols.CollabArrayCol, "collaborators"), u.ID)
	default:
		return db.Where("1 = 0")
	}
}

// ScopeSnapshot 用于登录资料。多种不相容的范围按最小值显示，查询仍逐个求交集。
func (m *Module) ScopeSnapshot(u *shared.AuthUser) shared.DataScopeMode {
	if u.IsAdmin {
		return shared.ScopeAll
	}
	m.policyMu.RLock()
	defer m.policyMu.RUnlock()
	var result shared.DataScopeMode
	for _, id := range u.RoleIDs {
		scope, ok := m.scopes[roleSubject(id)]
		if !ok {
			continue
		}
		switch {
		case result == "" || result == shared.ScopeAll:
			result = scope
		case scope != shared.ScopeAll && scope != result:
			return shared.ScopeSelfOnly
		}
	}
	if result == "" {
		return u.DataScope
	}
	return result
}
