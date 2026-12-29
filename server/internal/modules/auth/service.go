package auth

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/shared"
)

const activeStatus = "active"

func (a account) user(sid string) *shared.AuthUser {
	return &shared.AuthUser{
		ID: a.ID, TenantID: shared.TenantID(a.TenantID), TenantName: a.TenantName, Username: a.Username, Name: a.Name, Department: a.DeptName, DeptID: a.DeptID,
		Role: a.RoleName, RoleIDs: a.RoleIDs, IsAdmin: a.IsAdmin, IsDeptLead: a.IsDeptLead,
		ManagerID: a.ManagerID, DataScope: a.DataScope, SessionID: sid, Permissions: []string{},
	}
}

// Resolve the UI's PermissionCode set through the same enforcer as business routes.
func (m *Module) fillPermissions(ctx context.Context, u *shared.AuthUser) {
	if p, ok := m.deps.Perm.(interface {
		ScopeSnapshot(*shared.AuthUser) shared.DataScopeMode
	}); ok {
		u.DataScope = p.ScopeSnapshot(u)
	}
	for _, code := range []string{
		"admin:access", "data:export", "data:download", "data:batchDelete",
		"field:unmaskPhone", "field:unmaskAmount", "workflow:batchApprove",
		"screen:view", "channel:manage", "kpi:manage", "edition:manage",
	} {
		resource, action, _ := strings.Cut(code, ":")
		allowed := u.IsAdmin
		if m.deps.Perm != nil {
			allowed = m.deps.Perm.HasAction(ctx, u, resource, action)
		}
		if allowed {
			u.Permissions = append(u.Permissions, code)
		}
	}
}

func matches(hash, password string) bool {
	return len(password) > 0 && len(password) <= 72 && bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

func (m *Module) startSession(ctx context.Context, a account, entry loginLog) (session, string, error) {
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return session{}, "", err
	}
	// Use the same absolute expiry for the signed token, database session and Redis key.
	var minutes string
	if err := m.deps.DB.WithContext(ctx).Table("sys_configs").Select("config_value").
		Where("config_key=? AND is_builtin", "security.session.timeout_minutes").Limit(1).Scan(&minutes).Error; err != nil {
		return session{}, "", err
	}
	lifetime := sessionLifetime
	if n, err := strconv.Atoi(minutes); err == nil && n > 0 && n <= 480 {
		lifetime = time.Duration(n) * time.Minute
	}
	now := time.Now().Truncate(time.Second)
	s := session{
		ProductLine: shared.ContextProductLine(ctx),
		TenantID:    a.TenantID, ID: hex.EncodeToString(id[:]), UserID: a.ID, Username: a.Username, DisplayName: a.Name,
		RoleName: a.RoleName, AuthMethod: "账号密码", IP: entry.IP, Device: entry.UserAgent,
		CreatedAt: now, ExpiresAt: now.Add(lifetime),
	}
	token, err := m.signToken(s)
	if err != nil {
		return session{}, "", err
	}
	d := m.deps
	if d.Redis == nil {
		return session{}, "", errors.New("redis unavailable")
	}
	entry.Status, entry.Message = "success", "登录成功"
	err = d.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// bcrypt 校验期间可能发生密码重置或停用。持锁复核至会话提交。
		var current account
		if err := tx.Table("sys_users").Select("password_hash").Clauses(clause.Locking{Strength: "SHARE"}).
			Where("id = ? AND username = ? AND status = ?", a.ID, a.Username, activeStatus).Take(&current).Error; err != nil {
			return err
		}
		if current.PasswordHash != a.PasswordHash {
			return gorm.ErrRecordNotFound
		}
		if err := tx.Create(&s).Error; err != nil {
			return err
		}
		if err := tx.Create(&entry).Error; err != nil {
			return err
		}
		return d.Redis.Set(ctx, d.RedisKeyForTenant(database.ContextTenant(ctx), "session:"+s.ID), a.ID, time.Until(s.ExpiresAt)).Err()
	})
	return s, token, err
}

func (m *Module) revoke(ctx context.Context, sid string, actor *shared.AuthUser, ip string) error {
	// Persist first. A failed Redis write must never make a revoked JWT usable.
	var s session
	err := m.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Model(&s).Clauses(clause.Returning{}).Where("id = ?", sid).Update("revoked", true)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		if actor == nil {
			return nil
		}
		return org.AppendAudit(tx, actor, "auth", "force-logout", s.UserID, map[string]any{"summary": "强制下线"}, ip)
	})
	if err != nil {
		return err
	}
	return m.blacklist(ctx, s)
}

func (m *Module) blacklist(ctx context.Context, s session) error {
	d := m.deps
	if d.Redis == nil {
		return errors.New("redis unavailable")
	}
	_, err := d.Redis.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
		if ttl := time.Until(s.ExpiresAt); ttl > 0 {
			pipe.Set(ctx, d.RedisKeyForTenant(database.ContextTenant(ctx), "blacklist:"+s.ID), "1", ttl)
		}
		pipe.Del(ctx, d.RedisKeyForTenant(database.ContextTenant(ctx), "session:"+s.ID), d.RedisKeyForTenant(database.ContextTenant(ctx), "posting:"+s.ID))
		return nil
	})
	return err
}

// 仅针对已配置阈值的普通账号。并发尝试共用一个计数，锁定后的重试不续期。
var countLoginAttempt = redis.NewScript(`
local n = tonumber(redis.call('GET',KEYS[1]) or '0')
if n >= tonumber(ARGV[1]) then return 0 end
if ARGV[2] == '1' then
    redis.call('DEL',KEYS[1])
else
    redis.call('INCR',KEYS[1])
    redis.call('EXPIRE',KEYS[1],ARGV[3])
end
return 1`)

func (m *Module) loginAttempt(ctx context.Context, id string, threshold int, valid bool) (bool, error) {
	d := m.deps
	if d.Redis == nil {
		return false, errors.New("redis unavailable")
	}
	key := d.RedisKeyForTenant(database.ContextTenant(ctx), "auth:failures:"+strconv.Itoa(threshold)+":"+id)
	n, err := countLoginAttempt.Run(ctx, d.Redis, []string{key}, threshold, valid, 15*60).Int()
	return n == 1, err
}
