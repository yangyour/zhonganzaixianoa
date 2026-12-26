package auth

import (
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"gorm.io/gorm"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const (
	tokenIssuer     = "zhonganoa"
	sessionLifetime = time.Hour
)

func (m *Module) signToken(s session) (string, error) {
	secret := m.deps.Cfg.JWTSecret
	if secret == "" {
		return "", errors.New("missing JWT signing key")
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Issuer: tokenIssuer, Subject: s.UserID, ID: s.ID,
		IssuedAt: jwt.NewNumericDate(s.CreatedAt), ExpiresAt: jwt.NewNumericDate(s.ExpiresAt),
	}).SignedString([]byte(secret))
}

func (m *Module) parseToken(raw string) (*jwt.RegisteredClaims, error) {
	claims := new(jwt.RegisteredClaims)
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
		ctx := c.Request.Context()
		d := m.deps
		if d.Redis == nil {
			unavailable(c)
			return
		}
		keys, err := d.Redis.MGet(ctx, d.RedisKey("blacklist:"+claims.ID), d.RedisKey("session:"+claims.ID)).Result()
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
		err = d.DB.WithContext(ctx).Table("sys_users AS u").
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
		u := a.user(claims.ID)
		m.fillPermissions(ctx, u)
		// 个人禁止后台访问时，所有管理路由共用此限制。套餐读取供登录后的导航使用。
		path := c.FullPath()
		if u.IsAdmin && d.Perm != nil && !d.Perm.HasAction(ctx, u, "admin", "access") &&
			((strings.Contains(path, "/admin/") && !(c.Request.Method == "GET" && strings.HasSuffix(path, "/admin/rbac/edition"))) ||
				strings.Contains(path, "/auth/sessions") || strings.HasSuffix(path, "/auth/login-logs")) {
			c.Abort()
			response.Forbidden(c, "无权进入管理后台")
			return
		}
		c.Set(shared.ContextUserKey, u)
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
