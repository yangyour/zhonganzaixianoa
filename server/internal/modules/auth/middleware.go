package auth

import (
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"gorm.io/gorm"

	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const (
	tokenIssuer     = "zhonganoa"
	sessionLifetime = time.Hour
)

type tenantClaims struct {
	ProductLine string `json:"product_line,omitempty"`
	jwt.RegisteredClaims
	TenantID string `json:"tenant_id"`
}

func (m *Module) signToken(s session) (string, error) {
	secret := m.deps.Cfg.JWTSecret
	if secret == "" {
		return "", errors.New("missing JWT signing key")
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, tenantClaims{ProductLine: s.ProductLine, TenantID: shared.TenantID(s.TenantID), RegisteredClaims: jwt.RegisteredClaims{
		Issuer: tokenIssuer, Subject: s.UserID, ID: s.ID,
		IssuedAt: jwt.NewNumericDate(s.CreatedAt), ExpiresAt: jwt.NewNumericDate(s.ExpiresAt),
	}}).SignedString([]byte(secret))
}

func (m *Module) parseToken(raw string) (*tenantClaims, error) {
	claims := new(tenantClaims)
	_, err := jwt.ParseWithClaims(raw, claims, func(*jwt.Token) (any, error) {
		if m.deps.Cfg.JWTSecret == "" {
			return nil, errors.New("missing JWT signing key")
		}
		return []byte(m.deps.Cfg.JWTSecret), nil
	}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer(tokenIssuer), jwt.WithExpirationRequired())
	if err != nil {
		return nil, err
	}
	if claims.Subject == "" || claims.ID == "" {
		return nil, jwt.ErrTokenInvalidClaims
	}
	claims.TenantID = shared.TenantID(claims.TenantID)
	return claims, nil
}

func (m *Module) AuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		scheme, raw, ok := strings.Cut(c.GetHeader("Authorization"), " ")
		if !ok || !strings.EqualFold(scheme, "Bearer") {
			unauthorized(c)
			return
		}
		claims, err := m.parseToken(raw)
		if err != nil {
			unauthorized(c)
			return
		}
		ctx := database.WithTenant(c.Request.Context(), claims.TenantID)
		c.Request = c.Request.WithContext(ctx)
		d := m.deps
		if d.Redis == nil {
			unavailable(c)
			return
		}
		keys, err := d.Redis.MGet(ctx, d.RedisKeyForTenant(claims.TenantID, "blacklist:"+claims.ID), d.RedisKeyForTenant(claims.TenantID, "session:"+claims.ID), d.RedisKeyForTenant(claims.TenantID, "posting:"+claims.ID)).Result()
		if err != nil {
			unavailable(c)
			return
		}
		if keys[0] != nil || keys[1] != claims.Subject {
			unauthorized(c)
			return
		}

		// Check durable revocation and account status even after Redis recovery.
		var a account
		db := d.DB.WithContext(ctx)
		tenant, err := resolveTenant(db, "id", claims.TenantID)
		if err != nil {
			tenantError(c, err)
			return
		}
		accounts := db.Table("sys_users AS u")
		if tenant.scoped {
			accounts = accounts.Where("u.tenant_id=? AND s.tenant_id=u.tenant_id", tenant.ID)
		}
		err = accounts.
			Select("u.id, u.username, u.name, u.dept_id, u.dept_name, u.manager_id, u.role_ids, u.role_name, u.is_admin, u.is_dept_lead, u.data_scope").
			Joins("JOIN sys_auth_sessions s ON s.user_id = u.id").
			Where("u.id = ? AND u.status = ? AND s.id = ? AND NOT s.revoked AND s.expires_at > NOW()", claims.Subject, activeStatus, claims.ID).
			Take(&a).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			unauthorized(c)
			return
		}
		if err != nil {
			unavailable(c)
			return
		}
		a.TenantID, a.TenantName = tenant.ID, tenant.Name
		u := a.user(claims.ID)
		preferred, _ := keys[2].(string)
		if !m.loadOrganization(c, db, u, preferred, claims.ProductLine) {
			return
		}
		ctx = c.Request.Context()
		m.fillPermissions(ctx, u)
		c.Set("sessionExpiry", claims.ExpiresAt.Time)
		// 个人禁止后台访问时，所有管理路由共用此限制。套餐读取供登录后的导航使用。
		path := c.FullPath()
		// 全局配置与授权策略仍由平台管理，企业管理员仅管理本企业组织和用量。
		if claims.TenantID != "default" && strings.Contains(path, "/admin/") &&
			!strings.Contains(path, "/admin/org/") && !strings.HasSuffix(path, "/admin/tenant-usage") &&
			!(c.Request.Method == "GET" && strings.HasSuffix(path, "/admin/rbac/edition")) {
			c.Abort()
			response.Forbidden(c, "仅主企业管理员可操作")
			return
		}
		if u.IsAdmin && d.Perm != nil && !d.Perm.HasAction(ctx, u, "admin", "access") &&
			((strings.Contains(path, "/admin/") && !(c.Request.Method == "GET" && strings.HasSuffix(path, "/admin/rbac/edition"))) ||
				strings.Contains(path, "/auth/sessions") || strings.HasSuffix(path, "/auth/login-logs")) {
			c.Abort()
			response.Forbidden(c, "无权进入管理后台")
			return
		}
		c.Set(shared.ContextUserKey, u)
		if !m.licenseGate(c) {
			return
		}
		c.Next()
	}
}

func unauthorized(c *gin.Context) {
	c.Abort()
	response.Unauthorized(c, "请重新登录")
}

func unavailable(c *gin.Context) {
	c.Abort()
	response.Fail(c, 503, 50301, "认证服务暂不可用")
}

func adminOnly(c *gin.Context) {
	u := shared.CurrentUser(c)
	if u == nil || !u.IsAdmin {
		c.Abort()
		response.Forbidden(c, "仅管理员可操作")
		return
	}
	c.Next()
}
