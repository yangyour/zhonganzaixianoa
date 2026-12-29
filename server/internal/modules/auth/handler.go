package auth

import (
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m *Module) login(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	var in struct {
		TenantCode string `json:"tenantCode"`
		Username   string `json:"username" binding:"required"`
		Password   string `json:"password" binding:"required"`
	}
	ctx := c.Request.Context()
	db := m.deps.DB.WithContext(ctx)
	bindErr := c.ShouldBindJSON(&in)
	tenant, err := resolveTenant(db, "code", shared.TenantID(strings.TrimSpace(in.TenantCode)))
	if err != nil {
		tenantError(c, err)
		return
	}
	ctx = database.WithTenant(ctx, tenant.ID)
	db = db.WithContext(ctx)
	entry := loginLog{
		Username: strings.TrimSpace(in.Username), IP: c.ClientIP(), UserAgent: c.Request.UserAgent(),
		Status: "failed", Message: "账号或密码错误",
	}
	if bindErr != nil || entry.Username == "" {
		entry.Message = "请输入账号和密码"
		if err := db.Create(&entry).Error; err != nil {
			unavailable(c)
			return
		}
		response.BadRequest(c, entry.Message)
		return
	}
	var a account
	accounts := db.Table("sys_users").Where("username = ? AND status = ?", entry.Username, activeStatus)
	if tenant.scoped {
		accounts = accounts.Where("tenant_id=?", tenant.ID)
	}
	err = accounts.Take(&a).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		unavailable(c)
		return
	}
	a.TenantID, a.TenantName = tenant.ID, tenant.Name
	valid := err == nil && matches(a.PasswordHash, in.Password)
	if err == nil && !a.IsAdmin {
		policy, err := org.ReadLoginPolicy(db)
		if err != nil {
			unavailable(c)
			return
		}
		if threshold := policy.LoginLockThreshold; threshold > 0 {
			allowed, err := m.loginAttempt(ctx, a.ID, threshold, valid)
			if err != nil {
				unavailable(c)
				return
			}
			if !allowed {
				entry.Status = "locked"
				valid = false
			}
		}
	}
	if !valid {
		if err := db.Create(&entry).Error; err != nil {
			unavailable(c)
			return
		}
		response.Unauthorized(c, entry.Message)
		return
	}
	enabled, err := readWatermark(db)
	if err != nil {
		unavailable(c)
		return
	}
	u := a.user("")
	c.Request = c.Request.WithContext(ctx)
	if !m.loadOrganization(c, db, u, c.GetHeader("X-Org-Mode"), c.GetHeader("X-Product-Line")) {
		return
	}
	s, token, err := m.startSession(c.Request.Context(), a, entry)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.Unauthorized(c, entry.Message)
		return
	}
	if err != nil {
		unavailable(c)
		return
	}
	u.SessionID = s.ID
	if !m.rememberPosting(c, u, s.ExpiresAt) {
		_ = m.revoke(ctx, s.ID, nil, c.ClientIP())
		return
	}
	m.fillPermissions(c.Request.Context(), u)
	response.OK(c, gin.H{"token": token, "user": userView{u, enabled}, "sessionId": s.ID, "watermarkEnabled": enabled})
}

type userView struct {
	*shared.AuthUser
	WatermarkEnabled bool `json:"watermarkEnabled"`
}

func readWatermark(db *gorm.DB) (bool, error) {
	var enabled bool
	err := db.Raw("SELECT watermark_enabled FROM sys_settings WHERE id=1").Row().Scan(&enabled)
	return enabled, err
}

func (m *Module) me(c *gin.Context) {
	enabled, err := readWatermark(m.deps.DB.WithContext(c.Request.Context()))
	if err != nil {
		unavailable(c)
		return
	}
	v := userView{shared.CurrentUser(c), enabled}
	// 保留旧版 /me 的平铺字段。
	response.OK(c, struct {
		userView
		User userView `json:"user"`
	}{v, v})
}

func (m *Module) logout(c *gin.Context)      { m.endSession(c, shared.CurrentUser(c).SessionID) }
func (m *Module) forceLogout(c *gin.Context) { m.endSession(c, c.Param("id")) }

func (m *Module) endSession(c *gin.Context, sid string) {
	var actor *shared.AuthUser
	if c.Request.Method == "DELETE" {
		actor = shared.CurrentUser(c)
	}
	err := m.revoke(c.Request.Context(), sid, actor, c.ClientIP())
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.NotFound(c, "会话不存在")
		return
	}
	if err != nil {
		unavailable(c)
		return
	}
	response.OK(c, gin.H{"sessionId": sid})
}

func (m *Module) password(c *gin.Context) {
	var in struct {
		Old string `json:"oldPassword" binding:"required"`
		New string `json:"newPassword" binding:"required"`
	}
	if c.ShouldBindJSON(&in) != nil || utf8.RuneCountInString(strings.TrimSpace(in.New)) < 6 || len(in.New) > 72 || in.Old == in.New {
		response.BadRequest(c, "新密码至少 6 位，且不能与原密码相同")
		return
	}
	db := m.deps.DB.WithContext(c.Request.Context())
	id := shared.CurrentUser(c).ID
	var a account
	if err := db.Table("sys_users").Select("password_hash").Where("id = ?", id).Take(&a).Error; err != nil {
		unavailable(c)
		return
	}
	if !matches(a.PasswordHash, in.Old) {
		response.BadRequest(c, "原密码错误")
		return
	}
	policy, err := org.ReadLoginPolicy(db)
	if err != nil {
		unavailable(c)
		return
	}
	if err := policy.ValidatePassword(in.New); err != nil {
		response.BadRequest(c, err.Error())
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.New), bcrypt.DefaultCost)
	if err != nil {
		unavailable(c)
		return
	}
	// Another password change may have completed during bcrypt verification.
	actor := shared.CurrentUser(c)
	err = db.Transaction(func(tx *gorm.DB) error {
		result := tx.Table("sys_users").Where("id = ? AND password_hash = ? AND status = ?", id, a.PasswordHash, activeStatus).
			Updates(map[string]any{"password_hash": string(hash), "updated_at": gorm.Expr("NOW()")})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		// 中间件逐次核对持久化状态，保留当前改密会话。
		if err := tx.Model(&session{}).Where("user_id=? AND id<>? AND NOT revoked", id, actor.SessionID).Update("revoked", true).Error; err != nil {
			return err
		}
		return org.AppendAudit(tx, actor, "auth", "password", id, map[string]any{"summary": "修改登录密码"}, c.ClientIP())
	})
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.BadRequest(c, "账号已变更，请重试")
		return
	}
	if err != nil {
		unavailable(c)
		return
	}
	response.OK(c, gin.H{"updated": true})
}

func (m *Module) sessions(c *gin.Context) {
	var rows []session
	ctx := c.Request.Context()
	err := m.deps.DB.WithContext(ctx).Model(&session{}).
		Joins("JOIN sys_users u ON u.id = sys_auth_sessions.user_id").
		Where("u.status = ? AND NOT revoked AND expires_at > NOW()", activeStatus).
		Order("sys_auth_sessions.created_at DESC, sys_auth_sessions.id DESC").Find(&rows).Error
	if err != nil {
		unavailable(c)
		return
	}
	if len(rows) == 0 {
		response.OK(c, rows)
		return
	}
	// A Redis eviction ends the session even if the database TTL has not elapsed.
	keys := make([]string, len(rows))
	for i, s := range rows {
		keys[i] = m.deps.RedisKeyForTenant(shared.TenantOf(c), "session:"+s.ID)
	}
	owners, err := m.deps.Redis.MGet(ctx, keys...).Result()
	if err != nil {
		unavailable(c)
		return
	}
	online := rows[:0]
	for i, s := range rows {
		if owners[i] == s.UserID {
			s.IsCurrent = s.ID == shared.CurrentUser(c).SessionID
			online = append(online, s)
		}
	}
	response.OK(c, online)
}

type loginLogView struct {
	ID        int64     `json:"id"`
	Username  string    `json:"username"`
	UserName  string    `json:"userName"`
	Name      string    `json:"name"`
	IP        string    `json:"ip"`
	UserAgent string    `json:"userAgent"`
	Status    string    `json:"status"`
	Message   string    `json:"message"`
	CreatedAt time.Time `json:"createdAt"`
}

func (m *Module) loginLogs(c *gin.Context) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	size, _ := strconv.Atoi(c.DefaultQuery("pageSize", "20"))
	if page < 1 || size < 1 || size > 100 || page > 1_000_000 {
		response.BadRequest(c, "分页参数无效")
		return
	}
	db := m.deps.DB.WithContext(c.Request.Context())
	var total int64
	if err := db.Model(&loginLog{}).Count(&total).Error; err != nil {
		unavailable(c)
		return
	}
	rows := make([]loginLogView, 0)
	err := db.Table("sys_login_logs l").
		Select("l.id, l.username, COALESCE(NULLIF(u.name, ''), l.username) AS user_name, COALESCE(NULLIF(u.name, ''), l.username) AS name, l.ip, l.user_agent, l.status, l.message, l.created_at").
		Joins("LEFT JOIN LATERAL (SELECT name FROM sys_users WHERE username = l.username OR id = l.username ORDER BY (username = l.username) DESC LIMIT 1) u ON TRUE").
		Order("l.created_at DESC, l.id DESC").
		Offset((page - 1) * size).
		Limit(size).
		Scan(&rows).Error
	if err != nil {
		unavailable(c)
		return
	}
	response.OKPage(c, rows, page, size, total)
}

type loginTenant struct {
	scoped   bool
	ID, Name string
	Enabled  bool
}

var errInactive = errors.New("企业已停用或已到期，请联系管理员")

func resolveTenant(db *gorm.DB, field, value string) (loginTenant, error) {
	var t loginTenant
	// 兼容只安装了早期认证迁移的独立实例。
	if value == "default" && !db.Migrator().HasTable("sys_tenants") {
		return loginTenant{ID: "default", Name: "默认主企业租户", Enabled: true}, nil
	}
	err := db.Table("sys_tenants").Select("id,name,status='active' AND (expire_date IS NULL OR expire_date>=CURRENT_DATE) AS enabled").Where(field+"=?", value).Take(&t).Error
	t.scoped = true
	if err == nil && !t.Enabled {
		err = errInactive
	}
	return t, err
}
func tenantError(c *gin.Context, err error) {
	c.Abort()
	switch {
	case errors.Is(err, errInactive):
		response.Forbidden(c, err.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.Unauthorized(c, "企业、账号或密码错误")
	default:
		unavailable(c)
	}
}
