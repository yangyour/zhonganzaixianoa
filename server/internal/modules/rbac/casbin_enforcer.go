package rbac

import (
	"context"
	"fmt"
	"strings"

	"github.com/casbin/casbin/v2"
	"github.com/casbin/casbin/v2/model"
	gormadapter "github.com/casbin/gorm-adapter/v3"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// Casbin examples/rbac_with_deny_model.conf
const denyModel = `[request_definition]
r = sub, obj, act
[policy_definition]
p = sub, obj, act, eft
[role_definition]
g = _, _
[policy_effect]
e = some(where (p.eft == allow)) && !some(where (p.eft == deny))
[matchers]
m = g(r.sub, p.sub) && r.obj == p.obj && r.act == p.act`

// 统一使用与认证种子一致的用户和角色命名空间。
func userSubject(id string) string { return "user:" + strings.TrimPrefix(id, "user:") }

func roleSubject(id string) string { return "role:" + strings.TrimPrefix(id, "role:") }

func loadEngine(tx *gorm.DB, roles []RolePermission, overrides []UserActionOverride) (*casbin.Enforcer, error) {
	mdl, err := model.NewModelFromString(denyModel)
	if err != nil {
		return nil, err
	}
	db := tx.Session(&gorm.Session{})
	gormadapter.TurnOffAutoMigrate(db)
	adapter, err := gormadapter.NewAdapterByDB(db)
	if err != nil {
		return nil, err
	}

	// 只替换本模块管理的个人策略和角色默认授权，保留 g 继承关系及角色拒绝规则。
	var rules [][]string
	var subjects []string
	for _, role := range roles {
		sub := roleSubject(role.RoleID)
		subjects = append(subjects, sub)
		for _, code := range role.DefaultActions {
			resource, action, ok := strings.Cut(code, ":")
			if !ok || resource == "" || action == "" {
				return nil, fmt.Errorf("invalid action %q", code)
			}
			rules = append(rules, []string{sub, resource, action, "allow"})
		}
	}
	for _, o := range overrides {
		rules = append(rules, []string{userSubject(o.UserID), o.ResourceCode, o.ActionCode, strings.ToLower(o.Effect)})
	}
	if err := tx.Where("ptype = 'p' AND (v0 LIKE 'user:%' OR (v0 IN ? AND v3 = 'allow'))", subjects).Delete(&gormadapter.CasbinRule{}).Error; err != nil {
		return nil, err
	}
	if len(rules) > 0 {
		if err := adapter.AddPolicies("p", "p", rules); err != nil {
			return nil, err
		}
	}
	return casbin.NewEnforcer(mdl, adapter)
}

func (m *Module) HasAction(ctx context.Context, user *shared.AuthUser, resource, action string) bool {
	if user == nil || user.ID == "" || ctx.Err() != nil {
		return false
	}
	if user.IsAdmin {
		return true
	}
	m.policyMu.RLock()
	defer m.policyMu.RUnlock()
	// 独立主体避免继承的 deny 掩盖个人 allow。EnforceEx 区分显式拒绝和未命中。
	allowed, hit, err := m.engine.EnforceExWithMatcher("r.sub == p.sub && r.obj == p.obj && r.act == p.act", userSubject(user.ID), resource, action)
	if err != nil || len(hit) > 0 {
		return err == nil && allowed
	}
	for _, role := range user.RoleIDs {
		// 编码与组织 ID 表示同一角色，任一主体上的显式拒绝都应生效。
		subject := roleSubject(role)
		for _, sub := range []string{subject, m.aliases[subject]} {
			if sub == "" {
				continue
			}
			ok, rule, err := m.engine.EnforceEx(sub, resource, action)
			if err != nil || (!ok && len(rule) > 0) {
				return false
			}
			allowed = allowed || ok
		}
	}
	return allowed
}

func (m *Module) RequireAction(resource, action string) gin.HandlerFunc {
	return func(c *gin.Context) {
		user := shared.CurrentUser(c)
		if user == nil || user.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
			return
		}
		if !m.HasAction(c.Request.Context(), user, resource, action) {
			response.Forbidden(c, "无权执行此操作")
			c.Abort()
			return
		}
		c.Next()
	}
}

func (m *Module) MaskPhone(user *shared.AuthUser, phone string) string {
	if phone == "" || m.HasAction(context.Background(), user, "field", "unmaskPhone") {
		return phone
	}
	digits := []rune(phone)
	if len(digits) <= 4 {
		return "****"
	}
	middle := (len(digits) - 4) / 2
	return string(digits[:middle]) + "****" + string(digits[middle+4:])
}

func (m *Module) MaskAmount(user *shared.AuthUser, amount float64) any {
	if m.HasAction(context.Background(), user, "field", "unmaskAmount") {
		return amount
	}
	return "***"
}
