package org

import (
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

// Adapted from go-admin SysUser.Encrypt. Only create/reset accept plaintext;
// profile edits never write the stored hash.
func (u *User) setPassword(password string) error {
	if len(password) < 8 || len(password) > 72 {
		return bad("密码长度须为 8 至 72 字节")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err == nil {
		u.PasswordHash = string(hash)
	}
	return err
}

func listUsers(db *gorm.DB, c *gin.Context) (any, error) {
	var users []User
	var roles []Role
	if err := db.Select("id,name").Find(&roles).Error; err != nil {
		return nil, err
	}
	names := map[string]string{}
	for _, v := range roles {
		names[v.ID] = v.Name
	}
	if dept := c.Query("deptId"); dept != "" {
		if c.Query("includeSub") == "true" {
			db = db.Where("dept_id IN (SELECT id FROM sys_depts WHERE ? = ANY(string_to_array(ancestors_path,'/')))", dept)
		} else {
			db = db.Where("dept_id=?", dept)
		}
	}
	if role := c.Query("roleId"); role != "" {
		db = db.Where("role_ids @> jsonb_build_array(?::text)", role)
	}
	status := c.Query("status")
	if status == "active_group" {
		status = "active"
	}
	if status != "" && status != "all" {
		db = db.Where("status=?", status)
	}
	if keyword := c.Query("keyword"); keyword != "" {
		q := "%" + keyword + "%"
		db = db.Where("name ILIKE ? OR username ILIKE ? OR employee_no ILIKE ?", q, q, q)
	}
	err := db.Select("id, username, name, phone, email, dept_id, dept_name, manager_id, role_ids, role_name, is_admin, is_dept_lead, data_scope, title, employee_no, status, updated_at, (SELECT m.name FROM sys_users m WHERE m.id=sys_users.manager_id) AS manager_name").Order("name, id").Find(&users).Error
	for i := range users {
		u := &users[i]
		u.RoleNames = []string{}
		for _, id := range u.RoleIDs {
			if name := names[id]; name != "" {
				u.RoleNames = append(u.RoleNames, name)
			}
		}
	}
	return users, err
}

func saveUser(tx *gorm.DB, r *mutation) (any, error) {
	u := User{Status: "active", DataScope: shared.ScopeSelfOnly, RoleIDs: []string{}}
	if !r.create {
		if err := locked(tx).Omit("PasswordHash", "ManagerName").First(&u, "id=?", r.id).Error; err != nil {
			return nil, err
		}
	}
	admin := u.IsAdmin
	if err := r.decode(&u); err != nil {
		return nil, err
	}
	u.ID, u.IsAdmin = r.id, admin
	if strings.TrimSpace(u.Name) == "" || strings.TrimSpace(u.Username) == "" || u.DeptID == "" {
		return nil, bad("请填写姓名、账号和部门")
	}
	switch u.DataScope {
	case shared.ScopeAll, shared.ScopeSelfOnly, shared.ScopeBusinessRelated, shared.ScopeDeptAndSub:
	default:
		return nil, bad("数据范围无效")
	}
	if u.ManagerID == u.ID {
		return nil, bad("不能将自己设为上级")
	}
	if u.ManagerID != "" {
		var manager User
		if err := tx.Select("id").First(&manager, "id=? AND status='active'", u.ManagerID).Error; err != nil {
			return nil, err
		}
	}
	var dept Dept
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&dept, "id=?", u.DeptID).Error; err != nil {
		return nil, err
	}
	u.Department = dept.Name
	if len(u.RoleIDs) > 0 {
		var roles []Role
		if err := tx.Where("id IN ?", u.RoleIDs).Find(&roles).Error; err != nil {
			return nil, err
		}
		if len(roles) != len(u.RoleIDs) {
			return nil, bad("角色不存在或重复")
		}
		for _, role := range roles {
			if role.ID == u.RoleIDs[0] {
				u.Role = role.Name
			}
		}
	} else {
		u.RoleIDs = []string{}
		u.Role = ""
	}
	if r.create {
		var in struct{ Password, InitialPassword string }
		if err := r.decode(&in); err != nil {
			return nil, err
		}
		if in.Password == "" {
			in.Password = in.InitialPassword
		}
		if in.Password == "" {
			in.Password = uuid.NewString()
		}
		if err := u.setPassword(in.Password); err != nil {
			return nil, err
		}
		return &u, tx.Create(&u).Error
	}
	return &u, tx.Model(&u).Select("*").Omit("id", "password_hash", "is_admin").Updates(&u).Error
}

func resetPassword(tx *gorm.DB, r *mutation) (any, error) {
	var in struct{ NewPassword, Password string }
	if err := r.decode(&in); err != nil {
		return nil, err
	}
	if in.NewPassword == "" {
		in.NewPassword = in.Password
	}
	var u User
	if err := locked(tx).Select("id,username").First(&u, "id=?", r.id).Error; err != nil {
		return nil, err
	}
	temporary := ""
	if in.NewPassword == "" {
		temporary = uuid.NewString()
		in.NewPassword = temporary
	}
	if err := u.setPassword(in.NewPassword); err != nil {
		return nil, err
	}
	q := tx.Model(&u).Update("password_hash", u.PasswordHash)
	if q.Error == nil && q.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	if q.Error != nil {
		return nil, q.Error
	}
	if tx.Migrator().HasTable("sys_auth_sessions") {
		if err := tx.Exec("UPDATE sys_auth_sessions SET revoked=true WHERE user_id=? AND NOT revoked", r.id).Error; err != nil {
			return nil, err
		}
	}
	return gin.H{"userId": u.ID, "username": u.Username, "temporaryPassword": temporary, "mustChangeOnNextLogin": false, "resetAt": time.Now()}, nil
}

func handover(tx *gorm.DB, r *mutation) (any, error) {
	var in struct {
		ToUserID, TargetUserID, Remark string
		Scopes                         []string
		MarkResigned                   bool
	}
	if err := r.decode(&in); err != nil {
		return nil, err
	}
	if in.ToUserID == "" {
		in.ToUserID = in.TargetUserID
	}
	if in.ToUserID == "" || in.ToUserID == r.id {
		return nil, bad("请选择其他在职成员接收工作")
	}
	var users []User
	if err := locked(tx).Select("id").Where("id=? OR (id=? AND status='active')", r.id, in.ToUserID).Order("id").Find(&users).Error; err != nil {
		return nil, err
	}
	if len(users) != 2 {
		return nil, bad("交接成员不存在或接收人已离职")
	}
	if in.MarkResigned {
		if err := tx.Model(&User{}).Where("id=?", r.id).Update("status", "resigned").Error; err != nil {
			return nil, err
		}
	}
	r.detail = map[string]any{"sourceUserId": r.id, "targetUserId": in.ToUserID, "scopes": in.Scopes, "markResigned": in.MarkResigned, "remark": in.Remark}
	return r.detail, nil
}

func listRoles(db *gorm.DB) (any, error) {
	var roles []Role
	if err := db.Order("sort_order,id").Find(&roles).Error; err != nil {
		return nil, err
	}
	var users []User
	if err := db.Select("id", "role_ids").Order("id").Find(&users).Error; err != nil {
		return nil, err
	}
	members := map[string][]string{}
	for _, u := range users {
		for _, id := range u.RoleIDs {
			members[id] = append(members[id], u.ID)
		}
	}
	for i := range roles {
		roles[i].MemberCount = len(members[roles[i].ID])
		roles[i].MemberIDs = append([]string{}, members[roles[i].ID]...)
	}
	return roles, nil
}

func saveRole(tx *gorm.DB, r *mutation) (any, error) {
	role := Role{DataScope: shared.ScopeSelfOnly}
	if !r.create {
		if err := locked(tx).First(&role, "id=?", r.id).Error; err != nil {
			return nil, err
		}
	}
	if err := r.decode(&role); err != nil {
		return nil, err
	}
	role.ID, role.MemberIDs = r.id, nil
	var input struct{ Group string }
	if err := r.decode(&input); err != nil {
		return nil, err
	}
	if input.Group != "" {
		role.GroupName = input.Group
	}
	if r.create && role.Code == "" {
		role.Code = role.ID
	}
	if strings.TrimSpace(role.Code) == "" || strings.TrimSpace(role.Name) == "" {
		return nil, bad("请填写角色编码和名称")
	}
	return &role, r.persist(tx, &role)
}

func assignMembers(tx *gorm.DB, r *mutation) (any, error) {
	var in struct{ UserIDs, MemberIDs []string }
	if err := r.decode(&in); err != nil {
		return nil, err
	}
	if in.UserIDs == nil {
		in.UserIDs = in.MemberIDs
	}
	if in.UserIDs == nil {
		return nil, bad("请提供成员列表")
	}
	var role Role
	if err := locked(tx).First(&role, "id=?", r.id).Error; err != nil {
		return nil, err
	}
	var users []User
	if err := locked(tx).Select("id", "role_ids").Where("role_ids @> jsonb_build_array(?::text) OR id IN ?", r.id, in.UserIDs).Order("id").Find(&users).Error; err != nil {
		return nil, err
	}
	wanted := map[string]bool{}
	for _, id := range in.UserIDs {
		if wanted[id] {
			return nil, bad("请勿重复选择成员")
		}
		wanted[id] = true
	}
	for _, u := range users {
		i := slices.Index(u.RoleIDs, r.id)
		add := wanted[u.ID]
		delete(wanted, u.ID)
		if add == (i >= 0) {
			continue
		}
		if add {
			u.RoleIDs = append(u.RoleIDs, r.id)
		} else {
			u.RoleIDs = slices.Delete(u.RoleIDs, i, i+1)
		}
		if err := tx.Model(&u).Select("RoleIDs", "UpdatedAt").Updates(&u).Error; err != nil {
			return nil, err
		}
		if i == 0 || (add && len(u.RoleIDs) == 1) {
			if err := tx.Exec("UPDATE sys_users SET role_name=coalesce((SELECT name FROM sys_roles WHERE id=role_ids->>0),'') WHERE id=?", u.ID).Error; err != nil {
				return nil, err
			}
		}
	}
	if len(wanted) > 0 {
		return nil, bad("成员不存在")
	}
	r.detail = map[string]any{"userIds": in.UserIDs}
	role.MemberIDs = in.UserIDs
	role.MemberCount = len(in.UserIDs)
	return role, nil
}
