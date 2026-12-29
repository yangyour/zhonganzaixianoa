package org

import (
	"encoding/json"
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
	extra := ""
	mode := c.Query("orgMode")
	if mode != "" && !validOrgMode(mode) {
		return nil, bad("组织类型无效")
	}
	if db.Migrator().HasTable("sys_org_secondary_postings") {
		db = db.Table("(" + PostingRows + ") AS sys_users")
		extra = ",org_mode,is_concurrent_posting"
		if shared.ProductLine(c) == "ecp" {
			if mode == "distributor" {
				return []User{}, nil
			}
			db = db.Where("org_mode='reseller' AND NOT is_concurrent_posting")
		} else {
			if mode == "" {
				db = db.Where("NOT is_concurrent_posting")
			} else {
				db = db.Where("org_mode=?", mode)
			}
			extra += `,CASE WHEN EXISTS (SELECT FROM sys_org_secondary_postings p WHERE p.user_id=sys_users.id)
         THEN '["reseller","distributor"]'::jsonb ELSE jsonb_build_array(org_mode) END AS concurrent_org_modes`
		}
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
		db = db.Where("status <> 'resigned'")
	} else if status != "" && status != "all" {
		db = db.Where("status=?", status)
	}
	if keyword := c.Query("keyword"); keyword != "" {
		q := "%" + keyword + "%"
		db = db.Where("name ILIKE ? OR username ILIKE ? OR employee_no ILIKE ? OR title ILIKE ?", q, q, q, q)
	}
	err := db.Select(`id, username, name, phone, email, dept_id,
		COALESCE(NULLIF((SELECT d.name FROM sys_depts d WHERE d.id=sys_users.dept_id),''), sys_users.dept_name) AS dept_name,
		manager_id, role_ids, role_name, is_admin, is_dept_lead, data_scope, title, employee_no, status, updated_at,
		COALESCE((SELECT m.name FROM sys_users m WHERE m.id=sys_users.manager_id),'') AS manager_name` + extra).
		Order("name, id").Find(&users).Error
	for i := range users {
		u := &users[i]
		u.RoleNames = []string{}
		for _, id := range u.RoleIDs {
			if name := names[id]; name != "" {
				u.RoleNames = append(u.RoleNames, name)
			}
		}
		if len(u.RoleNames) > 0 {
			u.Role = u.RoleNames[0]
		} else if u.Role != "" {
			u.RoleNames = []string{u.Role}
		}
	}
	return users, err
}

func saveUser(tx *gorm.DB, r *mutation) (any, error) {
	var input struct{ Postings []postingInput }
	if err := r.decode(&input); err != nil {
		return nil, err
	}
	original := r.body
	result, err := saveUserRecord(tx, r)
	if err != nil || input.Postings == nil {
		return result, err
	}
	r.body = original
	detail := r.detail
	rows, err := savePostings(tx, r)
	if err != nil {
		return nil, err
	}
	detail["postings"] = rows
	r.detail = detail
	return result, nil
}

func saveUserRecord(tx *gorm.DB, r *mutation) (any, error) {
	u := User{Status: "active", DataScope: shared.ScopeSelfOnly, RoleIDs: []string{}}
	var before map[string]any
	if !r.create {
		if err := locked(tx).Omit("PasswordHash", "ManagerName", "OrgMode", "IsConcurrentPosting", "ConcurrentOrgModes").First(&u, "id=?", r.id).Error; err != nil {
			return nil, err
		}
		before = map[string]any{
			"name":      u.Name,
			"deptId":    u.DeptID,
			"deptName":  u.Department,
			"title":     u.Title,
			"managerId": u.ManagerID,
			"roleIds":   u.RoleIDs,
			"status":    u.Status,
		}
	}
	var target struct{ OrgMode string }
	if err := r.decode(&target); err != nil {
		return nil, err
	}
	if target.OrgMode != "" {
		if !validOrgMode(target.OrgMode) || (r.ecp && target.OrgMode != "reseller") {
			return nil, bad("组织类型无效")
		}
		if !r.create {
			secondary, err := editSecondary(tx, r, &u, target.OrgMode)
			if err != nil {
				return nil, err
			}
			if secondary {
				target.OrgMode = ""
			}
		}
	}
	var patch map[string]json.RawMessage
	if err := r.decode(&patch); err != nil {
		return nil, err
	}
	if string(patch["managerId"]) == "null" {
		u.ManagerID = ""
	}
	wasActive := !r.create && u.Status == "active"
	admin, hadRoles := u.IsAdmin, len(u.RoleIDs) > 0
	if err := r.decode(&u); err != nil {
		return nil, err
	}
	u.ID, u.IsAdmin = r.id, admin
	if strings.TrimSpace(u.Name) == "" || strings.TrimSpace(u.Username) == "" || u.DeptID == "" {
		return nil, bad("请填写姓名、账号和部门")
	}
	switch u.Status {
	case "active", "disabled", "resigned":
	default:
		return nil, bad("账号状态无效")
	}
	if u.Status == "active" && !wasActive {
		if err := CheckSeats(tx); err != nil {
			return nil, err
		}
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
		if err := tx.Select("id, name").First(&manager, "id=? AND status='active'", u.ManagerID).Error; err != nil {
			return nil, err
		}
		if err := checkManager(tx, u.ID, u.ManagerID); err != nil {
			return nil, err
		}
		u.ManagerName = manager.Name
	} else {
		u.ManagerName = ""
	}
	var dept Dept
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&dept, "id=?", u.DeptID).Error; err != nil {
		return nil, err
	}
	if (r.ecp && dept.OrgMode == "distributor") || (target.OrgMode != "" && target.OrgMode != dept.OrgMode) {
		return nil, bad("部门所属组织无效")
	}
	if !r.create && u.DeptID != before["deptId"] && dept.OrgMode != "" {
		var old Dept
		if err := tx.Take(&old, "id=?", before["deptId"]).Error; err != nil {
			return nil, err
		}
		if old.OrgMode != dept.OrgMode {
			return nil, bad("请通过任职设置变更主岗组织")
		}
	}
	u.Department = dept.Name
	u.RoleNames = []string{}
	if len(u.RoleIDs) > 0 {
		var roles []Role
		if err := tx.Where("id IN ?", u.RoleIDs).Find(&roles).Error; err != nil {
			return nil, err
		}
		if len(roles) != len(u.RoleIDs) {
			return nil, bad("角色不存在或重复")
		}
		roleByID := map[string]string{}
		for _, role := range roles {
			roleByID[role.ID] = role.Name
		}
		for _, rid := range u.RoleIDs {
			if name := roleByID[rid]; name != "" {
				u.RoleNames = append(u.RoleNames, name)
			}
		}
		if len(u.RoleNames) > 0 {
			u.Role = u.RoleNames[0]
		}
	} else {
		u.RoleIDs = []string{}
		if hadRoles {
			u.DataScope = shared.ScopeSelfOnly
		}
		u.Role = ""
	}
	r.detail = map[string]any{
		"summary":    "维护组织成员 " + u.Name + " (" + u.Username + ")",
		"beforeData": before,
		"afterData": map[string]any{
			"name":        u.Name,
			"username":    u.Username,
			"deptId":      u.DeptID,
			"deptName":    u.Department,
			"title":       u.Title,
			"managerId":   u.ManagerID,
			"managerName": u.ManagerName,
			"roleNames":   u.RoleNames,
			"status":      u.Status,
		},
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
		if err := validatePassword(tx, in.Password); err != nil {
			return nil, err
		}
		if err := u.setPassword(in.Password); err != nil {
			return nil, err
		}
		return &u, tx.Create(&u).Error
	}
	if err := tx.Model(&u).Select("*").Omit("id", "password_hash", "is_admin", "ManagerName", "RoleNames").Updates(&u).Error; err != nil {
		return nil, err
	}
	if u.Status != "active" {
		return &u, disableSessions(tx, u.ID)
	}
	return &u, nil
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
	if err := validatePassword(tx, in.NewPassword); err != nil {
		return nil, err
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
	if err := revokeSessions(tx, r.id); err != nil {
		return nil, err
	}
	return gin.H{"userId": u.ID, "username": u.Username, "temporaryPassword": temporary, "mustChangeOnNextLogin": false, "resetAt": time.Now()}, nil
}

func handover(tx *gorm.DB, r *mutation) (any, error) {
	var in struct {
		ToUserID, TargetUserID, Remark string
		Scopes                         []string
		FreezeSourceAccount            bool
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
	if err := locked(tx).Select("id, name, status, manager_id, dept_id, dept_name").Where("id=? OR (id=? AND status='active')", r.id, in.ToUserID).Order("id").Find(&users).Error; err != nil {
		return nil, err
	}
	if len(users) != 2 {
		return nil, bad("交接成员不存在或接收人已离职")
	}
	var sourceUser, targetUser User
	for _, u := range users {
		if u.ID == r.id {
			sourceUser = u
		} else if u.ID == in.ToUserID {
			targetUser = u
		}
	}
	counts, err := transferScopes(tx, sourceUser, targetUser, in.Scopes)
	if err != nil {
		return nil, err
	}
	var transferred int64
	for _, n := range counts {
		transferred += n
	}
	// 兼容旧版仅交接汇报关系的请求。单独移交指定业务时保留原组织关系。
	if in.Scopes == nil || in.MarkResigned || in.FreezeSourceAccount {
		// 下级接任时先接到原上级，否则会把自己或自己的上级设成下属。
		var isReport bool
		if err := tx.Raw(managerChain, in.ToUserID, r.id).Scan(&isReport).Error; err != nil {
			return nil, err
		}
		if isReport {
			if err := checkManager(tx, in.ToUserID, sourceUser.ManagerID); err != nil {
				return nil, err
			}
			if err := tx.Model(&User{}).Where("id=?", in.ToUserID).Update("manager_id", sourceUser.ManagerID).Error; err != nil {
				return nil, err
			}
		}
		// Reassign reporting lines and department leadership to the handover receiver.
		subRes := tx.Model(&User{}).Where("manager_id=?", r.id).Update("manager_id", in.ToUserID)
		if subRes.Error != nil {
			return nil, subRes.Error
		}
		deptRes := tx.Model(&Dept{}).Where("leader_id=?", r.id).Updates(map[string]any{
			"leader_id":   targetUser.ID,
			"leader_name": targetUser.Name,
		})
		if deptRes.Error != nil {
			return nil, deptRes.Error
		}
		transferred += subRes.RowsAffected + deptRes.RowsAffected
	}
	nextStatus := sourceUser.Status
	if in.MarkResigned {
		nextStatus = "resigned"
		if err := tx.Model(&User{}).Where("id=?", r.id).Update("status", "resigned").Error; err != nil {
			return nil, err
		}
	} else if in.FreezeSourceAccount {
		nextStatus = "disabled"
		if err := tx.Model(&User{}).Where("id=?", r.id).Update("status", "disabled").Error; err != nil {
			return nil, err
		}
	}
	if nextStatus != "active" {
		if err := disableSessions(tx, r.id); err != nil {
			return nil, err
		}
	}

	r.detail = map[string]any{
		"summary":      "执行成员工作交接：" + sourceUser.Name + " -> " + targetUser.Name,
		"sourceUserId": r.id,
		"targetUserId": in.ToUserID,
		"scopes":       in.Scopes,
		"markResigned": in.MarkResigned,
		"remark":       in.Remark,
		"beforeData":   map[string]any{"sourceUser": sourceUser.Name, "status": sourceUser.Status},
		"afterData":    map[string]any{"targetUser": targetUser.Name, "status": nextStatus, "scopes": in.Scopes, "transferredCounts": counts, "totalTransferred": transferred},
	}
	return map[string]any{
		"sourceUserId":      r.id,
		"targetUserId":      in.ToUserID,
		"scopes":            in.Scopes,
		"markResigned":      in.MarkResigned,
		"remark":            in.Remark,
		"transferredCounts": counts,
		"totalTransferred":  transferred,
		"completedAt":       time.Now().In(chinaZone).Format(time.RFC3339),
	}, nil
}

func transferScopes(tx *gorm.DB, from, to User, scopes []string) (map[string]int64, error) {
	counts := map[string]int64{"customers": 0, "opportunities": 0, "contracts": 0, "workOrders": 0, "pendingWorkflows": 0}
	if scopes != nil && len(scopes) == 0 {
		return nil, bad("请选择交接范围")
	}
	for _, s := range scopes {
		if _, ok := counts[s]; !ok {
			return nil, bad("交接范围无效")
		}
	}
	owner := map[string]any{"owner_id": to.ID, "owner_name": to.Name, "dept_id": to.DeptID}
	// 采购单按关联销售合同确定负责人，不另计一笔。
	if slices.Contains(scopes, "contracts") {
		r := tx.Table("com_sales_contracts").Where("owner_id=?", from.ID).Updates(owner)
		if r.Error != nil {
			return nil, r.Error
		}
		counts["contracts"] = r.RowsAffected
	}
	owner["dept_name"] = to.Department
	owner["updated_at"] = gorm.Expr("now()")
	if slices.Contains(scopes, "customers") {
		r := tx.Table("crm_customers").Where("owner_id=?", from.ID).Updates(owner)
		if r.Error != nil {
			return nil, r.Error
		}
		counts["customers"] = r.RowsAffected
	}
	if slices.Contains(scopes, "opportunities") {
		r := tx.Table("sal_projects").Where("owner_id=? AND stage_active AND stage NOT IN ('lost','4-1')", from.ID).Updates(owner)
		if r.Error != nil {
			return nil, r.Error
		}
		counts["opportunities"] = r.RowsAffected
	}
	if slices.Contains(scopes, "workOrders") {
		r := tx.Exec(`UPDATE del_pmp_orders SET
 dept_id=CASE WHEN owner_id=? THEN ? ELSE dept_id END,
 owner_id=CASE WHEN owner_id=? THEN ? ELSE owner_id END,
 tech_lead_name=CASE WHEN tech_lead_id=? THEN ? ELSE tech_lead_name END,
 tech_lead_id=CASE WHEN tech_lead_id=? THEN ? ELSE tech_lead_id END,updated_at=now()
 WHERE (owner_id=? OR tech_lead_id=?) AND pmp_stage<>'完成'`, from.ID, to.DeptID, from.ID, to.ID, from.ID, to.Name, from.ID, to.ID, from.ID, from.ID)
		if r.Error != nil {
			return nil, r.Error
		}
		counts["workOrders"] = r.RowsAffected
		r = tx.Exec("UPDATE srv_tickets_400 SET assignee_id=?,assignee_name=? WHERE assignee_id=? AND status<>'已关闭'", to.ID, to.Name, from.ID)
		if r.Error != nil {
			return nil, r.Error
		}
		counts["workOrders"] += r.RowsAffected
	}
	if slices.Contains(scopes, "pendingWorkflows") {
		// 委托任务归原办理人所有，不把他人临时委托的权限转交给接收人。
		r := tx.Exec(`UPDATE wf_tasks SET assignee_id=?,assignee_name=?,delegated_from='',is_read=false,version=version+1
 WHERE state='PENDING' AND task_type='APPROVE' AND coalesce(nullif(delegated_from,''),assignee_id) IN ?`,
			to.ID, to.Name, []string{from.ID, strings.TrimPrefix(from.ID, "user:")})
		if r.Error != nil {
			return nil, r.Error
		}
		counts["pendingWorkflows"] = r.RowsAffected
	}
	return counts, nil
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
		list := append([]string{}, members[roles[i].ID]...)
		roles[i].MemberCount = len(list)
		roles[i].MemberIDs = list
	}
	return roles, nil
}

func saveRole(tx *gorm.DB, r *mutation) (any, error) {
	role := Role{DataScope: shared.ScopeSelfOnly}
	var before map[string]any
	if !r.create {
		if err := locked(tx).First(&role, "id=?", r.id).Error; err != nil {
			return nil, err
		}
		before = map[string]any{"name": role.Name, "code": role.Code, "groupName": role.GroupName, "dataScope": role.DataScope}
	}
	if err := r.decode(&role); err != nil {
		return nil, err
	}
	role.ID, role.MemberIDs = r.id, []string{}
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
	r.detail = map[string]any{
		"summary":    "维护组织角色 " + role.Name,
		"beforeData": before,
		"afterData":  map[string]any{"name": role.Name, "code": role.Code, "groupName": role.GroupName, "dataScope": role.DataScope},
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
		if len(u.RoleIDs) == 0 {
			if err := tx.Model(&u).Update("data_scope", shared.ScopeSelfOnly).Error; err != nil {
				return nil, err
			}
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

const managerChain = `WITH RECURSIVE chain(id,manager_id) AS (
    SELECT id,manager_id FROM sys_users WHERE id=?
    UNION SELECT u.id,u.manager_id FROM sys_users u JOIN chain c ON c.manager_id=u.id
) SELECT EXISTS(SELECT 1 FROM chain WHERE id=?)`

func checkManager(tx *gorm.DB, userID, managerID string) error {
	var cycle bool
	if err := tx.Raw(managerChain, managerID, userID).Scan(&cycle).Error; err != nil {
		return err
	}
	if cycle {
		return bad("不能将下属设为上级")
	}
	return nil
}

func revokeSessions(tx *gorm.DB, id string) error {
	if !tx.Migrator().HasTable("sys_auth_sessions") {
		return nil
	}
	return tx.Exec("UPDATE sys_auth_sessions SET revoked=true WHERE user_id=? AND NOT revoked", id).Error
}

func disableSessions(tx *gorm.DB, id string) error {
	if err := requireSystemAdmin(tx); err != nil {
		return err
	}
	return revokeSessions(tx, id)
}
