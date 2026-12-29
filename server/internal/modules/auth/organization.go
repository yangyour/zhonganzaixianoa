package auth

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"slices"
	"time"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m *Module) loadOrganization(c *gin.Context, db *gorm.DB, u *shared.AuthUser, preferred, sessionLine string) bool {
	line := m.deps.Cfg.ProductLine
	if line != "dmp" || sessionLine == "ecp" {
		line = "ecp"
	}
	if h := c.GetHeader("X-Product-Line"); h != "" && h != line {
		c.Abort()
		response.Forbidden(c, "请使用对应的产品入口")
		return false
	}
	policy, err := org.LoadSharingPolicy(db, u.TenantID)
	if err != nil {
		unavailable(c)
		return false
	}
	rows, err := org.LoadPostings(db, u.TenantID, u.ID)
	if err != nil {
		unavailable(c)
		return false
	}
	if line == "ecp" {
		policy["enableDualOrg"] = false
		policy["defaultOrgMode"] = "reseller"
		policy["resellerLabel"] = "企业直客体系"
	}
	u.OrgSharingPolicy = policy
	for _, row := range rows {
		if row["status"] != "active" || (policy["enableDualOrg"] != true && row["isPrimary"] != true) {
			continue
		}
		if line == "ecp" && row["orgMode"] != "reseller" {
			c.Abort()
			response.Forbidden(c, "请使用渠道版登录")
			return false
		}
		u.AvailablePostings = append(u.AvailablePostings, row)
	}
	if preferred == "" || policy["enableDualOrg"] != true {
		preferred, _ = policy["defaultOrgMode"].(string)
	}
	if !selectPosting(u, preferred, "") {
		if len(u.AvailablePostings) > 0 {
			mode, _ := u.AvailablePostings[0]["orgMode"].(string)
			selectPosting(u, mode, "")
		} else {
			u.ActiveOrgMode = "reseller"
		}
	}
	c.Request = c.Request.WithContext(shared.WithProduct(c.Request.Context(), line, u.ActiveOrgMode))
	return true
}

func selectPosting(u *shared.AuthUser, mode, dept string) bool {
	if mode != "distributor" && mode != "reseller" {
		return false
	}
	for _, p := range u.AvailablePostings {
		if p["orgMode"] != mode || p["status"] != "active" || (dept != "" && p["deptId"] != dept) {
			continue
		}
		u.DeptID, _ = p["deptId"].(string)
		u.Department, _ = p["deptName"].(string)
		u.RoleIDs, _ = p["roleIds"].([]string)
		u.Role, _ = p["roleName"].(string)
		u.ManagerID, _ = p["managerId"].(string)
		u.ManagerName, _ = p["managerName"].(string)
		u.IsDeptLead, _ = p["isDeptLead"].(bool)
		scope, _ := p["dataScope"].(string)
		u.DataScope = shared.DataScopeMode(scope)
		u.ActiveOrgMode = mode
		return true
	}
	if u.IsAdmin && dept == "" {
		u.ActiveOrgMode = mode
		return true
	}
	return false
}

func (m *Module) rememberPosting(c *gin.Context, u *shared.AuthUser, expiry time.Time) bool {
	ttl := time.Until(expiry)
	if ttl <= 0 {
		unauthorized(c)
		return false
	}
	key := m.deps.RedisKeyForTenant(u.TenantID, "posting:"+u.SessionID)
	if m.deps.Redis.Set(c.Request.Context(), key, u.ActiveOrgMode, ttl).Err() != nil {
		unavailable(c)
		return false
	}
	return true
}

func (m *Module) switchOrgMode(c *gin.Context) {
	var in struct {
		OrgMode string `binding:"required,oneof=distributor reseller"`
		DeptID  string
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请选择组织")
		return
	}
	u := shared.CurrentUser(c)
	if raw, ok := c.Get("licenseView"); ok {
		v := raw.(licenseView)
		if v.Valid && len(v.EnabledOrgModes) > 0 && !slices.Contains(v.EnabledOrgModes, in.OrgMode) {
			response.Forbidden(c, "当前组织未获授权")
			return
		}
	}
	if shared.ProductLine(c) != "dmp" || u.OrgSharingPolicy["enableDualOrg"] != true || !selectPosting(u, in.OrgMode, in.DeptID) {
		response.Forbidden(c, "没有该组织的有效任职")
		return
	}
	expiry, _ := c.MustGet("sessionExpiry").(time.Time)
	if !m.rememberPosting(c, u, expiry) {
		return
	}
	ctx := shared.WithProduct(c.Request.Context(), "dmp", in.OrgMode)
	u.Permissions = []string{}
	m.fillPermissions(ctx, u)
	features := map[string]bool{}
	if m.deps.Features != nil {
		for _, key := range []string{"basics.channel", "commerce.loan"} {
			features[key] = m.deps.Features.IsEnabled(ctx, key)
		}
	}
	response.OK(c, gin.H{"user": u, "activeOrgMode": in.OrgMode, "featureFlags": features})
}
