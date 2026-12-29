package org

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/shared"
)

func validOrgMode(mode string) bool { return mode == "reseller" || mode == "distributor" }

// 主岗从账号实时读取，避免调岗、角色分配和部门更名后出现两份主岗。
const PostingRows = `SELECT u.id,u.tenant_id,u.username,u.name,u.phone,u.email,u.employee_no,u.status,u.is_admin,u.updated_at,
 u.dept_id,coalesce(d.name,u.dept_name) dept_name,u.title,u.manager_id,u.role_ids,u.role_name,u.data_scope,
 (u.is_dept_lead OR coalesce(d.leader_id=u.id,false)) is_dept_lead,coalesce(d.org_mode,'reseller') org_mode,false is_concurrent_posting
 FROM sys_users u LEFT JOIN sys_depts d ON d.id=u.dept_id AND d.tenant_id=u.tenant_id
 UNION ALL
 SELECT u.id,u.tenant_id,u.username,u.name,u.phone,u.email,u.employee_no,u.status,u.is_admin,u.updated_at,
 p.dept_id,d.name,p.title,p.manager_id,p.role_ids,coalesce(r.name,''),p.data_scope,d.leader_id=u.id,d.org_mode,true
 FROM sys_org_secondary_postings p
 JOIN sys_users u ON u.id=p.user_id AND u.tenant_id=p.tenant_id
 JOIN sys_depts d ON d.id=p.dept_id AND d.tenant_id=p.tenant_id AND d.status='active'
 LEFT JOIN sys_roles r ON r.id=p.role_ids->>0 AND r.tenant_id=p.tenant_id`

func LoadPostings(db *gorm.DB, tenantID, userID string) ([]map[string]any, error) {
	out := []map[string]any{}
	if !db.Migrator().HasTable("sys_org_secondary_postings") {
		return out, nil
	}
	var rows []User
	err := db.Table("("+PostingRows+") p").Select("p.*,coalesce(m.name,'') AS manager_name").
		Joins("LEFT JOIN sys_users m ON m.id=p.manager_id AND m.tenant_id=p.tenant_id").
		Where("p.tenant_id=? AND p.id=? AND p.dept_id<>''", shared.TenantID(tenantID), userID).
		Order("p.is_concurrent_posting").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, u := range rows {
		out = append(out, map[string]any{
			"id": "post:" + u.ID + ":" + u.OrgMode, "userId": u.ID, "orgMode": u.OrgMode,
			"deptId": u.DeptID, "deptName": u.Department, "postTitle": u.Title,
			"roleIds": u.RoleIDs, "roleName": u.Role, "managerId": u.ManagerID, "managerName": u.ManagerName,
			"isDeptLead": u.IsDeptLeader, "isPrimary": !u.IsConcurrentPosting, "dataScope": string(u.DataScope), "status": "active",
		})
	}
	return out, nil
}

func defaultSharingPolicy() map[string]any {
	return map[string]any{"defaultOrgMode": "distributor", "enableDualOrg": true,
		"distributorLabel": "总代业务体系", "resellerLabel": "代理商业务体系",
		"shareProducts": true, "shareCustomers": true, "shareSuppliers": true, "shareKnowledgeBase": true}
}

func LoadSharingPolicy(db *gorm.DB, tenantID string) (map[string]any, error) {
	policy := defaultSharingPolicy()
	if !db.Migrator().HasTable("sys_org_sharing_policies") {
		return policy, nil
	}
	var row struct {
		Payload json.RawMessage `gorm:"type:jsonb"`
	}
	if err := db.Table("sys_org_sharing_policies").Where("tenant_id=?", shared.TenantID(tenantID)).Limit(1).Find(&row).Error; err != nil {
		return nil, err
	}
	if len(row.Payload) > 0 {
		if err := json.Unmarshal(row.Payload, &policy); err != nil {
			return nil, err
		}
	}
	return policy, nil
}

func getSharingPolicy(db *gorm.DB, c *gin.Context) (any, error) {
	if shared.ProductLine(c) == "ecp" {
		policy := defaultSharingPolicy()
		policy["defaultOrgMode"], policy["enableDualOrg"], policy["resellerLabel"] = "reseller", false, "企业直客体系"
		return policy, nil
	}
	return LoadSharingPolicy(db, shared.TenantOf(c))
}

func saveSharingPolicy(tx *gorm.DB, r *mutation) (any, error) {
	if r.ecp {
		return nil, bad("直客版不支持双组织")
	}
	tenant := database.ContextTenant(tx.Statement.Context)
	if err := tx.Exec("INSERT INTO sys_org_sharing_policies(tenant_id,payload) VALUES(?, '{}') ON CONFLICT DO NOTHING", tenant).Error; err != nil {
		return nil, err
	}
	var id string
	if err := tx.Raw("SELECT tenant_id FROM sys_org_sharing_policies WHERE tenant_id=? FOR UPDATE", tenant).Scan(&id).Error; err != nil {
		return nil, err
	}
	policy, err := LoadSharingPolicy(tx, tenant)
	if err != nil {
		return nil, err
	}
	var patch map[string]any
	if err := r.decode(&patch); err != nil {
		return nil, err
	}
	for key, v := range patch {
		switch key {
		case "shareProducts", "shareCustomers", "shareSuppliers", "shareKnowledgeBase", "enableDualOrg":
			if _, ok := v.(bool); !ok {
				return nil, bad("请检查共享选项")
			}
		case "defaultOrgMode":
			if mode, _ := v.(string); !validOrgMode(mode) {
				return nil, bad("请选择默认组织")
			}
		case "distributorLabel", "resellerLabel":
			label, _ := v.(string)
			label = strings.TrimSpace(label)
			if label == "" || len([]rune(label)) > 64 {
				return nil, bad("请填写组织名称")
			}
			v = label
		default:
			continue
		}
		policy[key] = v
	}
	if policy["distributorLabel"] == policy["resellerLabel"] {
		return nil, bad("组织名称不能相同")
	}
	policy["updatedBy"] = r.actorID
	policy["updatedAt"] = time.Now().In(chinaZone).Format("2006-01-02 15:04")
	data, err := json.Marshal(policy)
	if err != nil {
		return nil, err
	}
	r.detail = map[string]any{"afterData": policy}
	return policy, tx.Exec("UPDATE sys_org_sharing_policies SET payload=?::jsonb WHERE tenant_id=?", string(data), tenant).Error
}

func getPostings(db *gorm.DB, c *gin.Context) (any, error) {
	rows, err := LoadPostings(db, shared.TenantOf(c), c.Param("id"))
	if shared.ProductLine(c) == "ecp" && len(rows) > 0 {
		if rows[0]["orgMode"] != "reseller" || rows[0]["isPrimary"] != true {
			return nil, gorm.ErrRecordNotFound
		}
		rows = rows[:1]
	}
	return rows, err
}

type postingInput struct {
	OrgMode, DeptID, PostTitle, ManagerID, Status string
	RoleIDs                                       []string
	DataScope                                     shared.DataScopeMode
	IsPrimary                                     bool
}

func (p postingInput) validate(tx *gorm.DB, userID string) (map[string]any, error) {
	if !validOrgMode(p.OrgMode) || (p.Status != "" && p.Status != "active") || p.DeptID == "" || len(p.RoleIDs) == 0 {
		return nil, bad("请检查任职部门和角色")
	}
	var d Dept
	if err := tx.Where("id=? AND org_mode=? AND status='active'", p.DeptID, p.OrgMode).Take(&d).Error; err != nil {
		return nil, err
	}
	var roles []Role
	if err := tx.Where("id IN ?", p.RoleIDs).Find(&roles).Error; err != nil {
		return nil, err
	}
	if len(roles) != len(p.RoleIDs) {
		return nil, bad("角色不存在或重复")
	}
	var main Role
	for _, v := range roles {
		if v.ID == p.RoleIDs[0] {
			main = v
		}
	}
	if p.ManagerID != "" {
		var manager User
		if err := tx.Select("id").Take(&manager, "id=? AND status='active'", p.ManagerID).Error; err != nil {
			return nil, err
		}
		if err := checkManager(tx, userID, p.ManagerID); err != nil {
			return nil, err
		}
		var cycle bool
		if err := tx.Raw(`WITH RECURSIVE assignments AS (SELECT id,manager_id FROM (`+PostingRows+`) u WHERE org_mode=?),
        chain AS (SELECT * FROM assignments WHERE id=? UNION SELECT a.* FROM assignments a JOIN chain c ON c.manager_id=a.id)
        SELECT EXISTS(SELECT 1 FROM chain WHERE id=?)`, p.OrgMode, p.ManagerID, userID).Scan(&cycle).Error; err != nil {
			return nil, err
		}
		if cycle {
			return nil, bad("不能将下属设为上级")
		}
	}
	if p.DataScope == "" || p.IsPrimary {
		p.DataScope = main.DataScope
	}
	switch p.DataScope {
	case shared.ScopeAll, shared.ScopeDeptAndSub, shared.ScopeBusinessRelated, shared.ScopeSelfOnly:
	default:
		return nil, bad("数据范围无效")
	}
	ids, _ := json.Marshal(p.RoleIDs)
	fields := map[string]any{"dept_id": p.DeptID, "title": strings.TrimSpace(p.PostTitle), "manager_id": p.ManagerID, "role_ids": gorm.Expr("?::jsonb", string(ids)), "data_scope": p.DataScope}
	if p.IsPrimary {
		fields["dept_name"], fields["role_name"], fields["is_dept_lead"] = d.Name, main.Name, d.LeaderID == userID
	}
	return fields, nil
}

func savePostings(tx *gorm.DB, r *mutation) (any, error) {
	var req struct{ Postings []postingInput }
	if err := r.decode(&req); err != nil {
		return nil, err
	}
	if len(req.Postings) < 1 || len(req.Postings) > 2 {
		return nil, bad("请选择一个主岗，最多一个兼岗")
	}
	var u User
	if err := locked(tx).Select("id,dept_id").Take(&u, "id=?", r.id).Error; err != nil {
		return nil, err
	}
	tenant := database.ContextTenant(tx.Statement.Context)
	var primary, secondary map[string]any
	for _, p := range req.Postings {
		if r.ecp && (p.OrgMode != "reseller" || !p.IsPrimary) {
			return nil, bad("直客版不支持兼岗")
		}
		if !p.IsPrimary && p.Status == "disabled" {
			continue
		}
		fields, err := p.validate(tx, u.ID)
		if err != nil {
			return nil, err
		}
		if p.IsPrimary {
			primary = fields
		} else {
			secondary = fields
		}
	}
	if primary == nil || (len(req.Postings) == 2 && (req.Postings[0].IsPrimary == req.Postings[1].IsPrimary || req.Postings[0].OrgMode == req.Postings[1].OrgMode)) {
		return nil, bad("请在不同组织中选择一个主岗和一个兼岗")
	}
	policy, err := LoadSharingPolicy(tx, tenant)
	if err != nil {
		return nil, err
	}
	if secondary != nil && policy["enableDualOrg"] != true {
		return nil, bad("暂未启用双组织")
	}
	if r.ecp {
		var old Dept
		if err := tx.Take(&old, "id=? AND org_mode='reseller'", u.DeptID).Error; err != nil {
			return nil, err
		}
	}
	if err := tx.Model(&u).Updates(primary).Error; err != nil {
		return nil, err
	}
	// 在直客版或关闭双组织后编辑主岗时，保留隐藏的兼岗。
	if !r.ecp && policy["enableDualOrg"] == true {
		if err := tx.Exec("DELETE FROM sys_org_secondary_postings WHERE user_id=?", u.ID).Error; err != nil {
			return nil, err
		}
		if secondary != nil {
			secondary["user_id"] = u.ID
			if err := tx.Table("sys_org_secondary_postings").Create(secondary).Error; err != nil {
				return nil, err
			}
		}
	}
	rows, err := LoadPostings(tx, tenant, u.ID)
	if r.ecp && len(rows) > 1 {
		rows = rows[:1]
	}
	r.detail = map[string]any{"afterData": rows}
	return rows, err
}

// 批量调岗/分配角色仅影响当前体系。姓名和账号状态仍由主账号维护。
func editSecondary(tx *gorm.DB, r *mutation, u *User, mode string) (bool, error) {
	var d Dept
	if err := tx.Take(&d, "id=?", u.DeptID).Error; err != nil {
		return false, err
	}
	if mode == d.OrgMode {
		return false, nil
	}
	if r.ecp {
		return false, bad("直客版不支持兼岗")
	}
	policy, err := LoadSharingPolicy(tx, database.ContextTenant(tx.Statement.Context))
	if err != nil {
		return false, err
	}
	if policy["enableDualOrg"] != true {
		return false, bad("暂未启用双组织")
	}
	var row User
	if err := tx.Table("("+PostingRows+") p").Where("id=? AND org_mode=? AND is_concurrent_posting", u.ID, mode).Take(&row).Error; err != nil {
		return false, err
	}
	var fields map[string]json.RawMessage
	if err := r.decode(&fields); err != nil {
		return false, err
	}
	if err := r.decode(&row); err != nil {
		return false, err
	}
	if string(fields["managerId"]) == "null" {
		row.ManagerID = ""
	}
	if fields["roleIds"] != nil {
		row.DataScope = ""
	}
	p := postingInput{OrgMode: mode, DeptID: row.DeptID, ManagerID: row.ManagerID, RoleIDs: row.RoleIDs, PostTitle: row.Title, DataScope: row.DataScope}
	updates, err := p.validate(tx, u.ID)
	if err != nil {
		return false, err
	}
	if err := tx.Table("sys_org_secondary_postings").Where("user_id=?", u.ID).Updates(updates).Error; err != nil {
		return false, err
	}
	for _, key := range []string{"deptId", "title", "managerId", "roleIds", "dataScope", "primaryRole", "isDeptLead", "orgMode"} {
		delete(fields, key)
	}
	r.body, err = json.Marshal(fields)
	return true, err
}
