package org

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var moduleStartedAt = time.Now()

var errAdminAccount = errors.New("仅系统管理员可维护该账号")

type bad string

func (b bad) Error() string { return string(b) }

func respond(c *gin.Context, v any, err error) {
	var invalid bad
	var pg *pgconn.PgError
	switch {
	case err == nil:
		response.OK(c, v)
	case errors.Is(err, errAdminAccount), errors.Is(err, ErrSeats):
		response.Forbidden(c, err.Error())
	case errors.As(err, &invalid):
		response.BadRequest(c, string(invalid))
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在")
	case errors.As(err, &pg) && pg.Code == "23505":
		response.Fail(c, http.StatusConflict, 40901, "记录已存在")
	case pg != nil && pg.Code == "23503":
		response.BadRequest(c, "请检查关联记录或下级部门")
	case pg != nil && pg.Code == "23514":
		response.BadRequest(c, "字段值无效")
	default:
		response.ServerError(c, "操作失败，请稍后重试")
	}
}

func (m *Module) read(fn func(*gorm.DB, *gin.Context) (any, error)) gin.HandlerFunc {
	return func(c *gin.Context) {
		v, err := fn(m.deps.DB.WithContext(c.Request.Context()), c)
		respond(c, v, err)
	}
}

type mutation struct {
	id, code, actorID   string
	create, remove, ecp bool
	body                []byte
	detail              map[string]any
}

func (r *mutation) decode(v any) error {
	if json.Unmarshal(r.body, v) != nil {
		return bad("请求内容有误")
	}
	return nil
}
func locked(tx *gorm.DB) *gorm.DB { return tx.Clauses(clause.Locking{Strength: "UPDATE"}) }
func (r *mutation) persist(tx *gorm.DB, v any) error {
	if r.create {
		return tx.Create(v).Error
	}
	return tx.Model(v).Select("*").Omit("id").Updates(v).Error
}

type writeFunc func(*gorm.DB, *mutation) (any, error)

// Commit the mutation and its audit entry together. Never log arbitrary request bodies.
func (m *Module) write(module, action string, fn writeFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		if module == "users" || module == "oauth-clients" || module == "settings" {
			c.Header("Cache-Control", "no-store")
		}
		r := mutation{ecp: shared.ProductLine(c) == "ecp", id: c.Param("id"), code: c.Param("code"), create: action == "create", remove: action == "delete"}
		if user := shared.CurrentUser(c); user != nil {
			r.actorID = user.ID
		}
		raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20))
		if err != nil {
			response.BadRequest(c, "无法读取请求")
			return
		}
		r.body = bytes.TrimSpace(raw)
		if r.remove && len(r.body) == 0 {
			r.body = []byte("{}")
		}
		var in struct{ ID string }
		if len(r.body) == 0 || r.body[0] != '{' || r.decode(&in) != nil {
			response.BadRequest(c, "请提供有效的请求内容")
			return
		}
		if r.create {
			r.id = uuid.NewString()
		} else if module == "settings" || module == "sharing-policy" {
			r.id = "1"
		} else if r.id == "" {
			r.id = in.ID
			if r.id == "" {
				r.id = c.Query("id")
			}
			if r.id == "" && r.code != "" {
				r.id = r.code
			}
		}
		if r.id == "" {
			response.BadRequest(c, "缺少记录编号")
			return
		}
		var result any
		write := func(tx *gorm.DB) error {
			var e error
			// 串行处理管理员与汇报关系变更，避免并发撤掉最后一位管理员或形成循环。
			if module == "admins" || (module == "users" && action != "reset-password") {
				if err := tx.Exec("LOCK TABLE sys_sub_admins IN SHARE ROW EXCLUSIVE MODE").Error; err != nil {
					return err
				}
			}
			// 分管组织的成员不得借重置密码、改账号或交接操作接管系统管理员。
			if module == "users" && !r.create && !shared.CurrentUser(c).IsAdmin {
				var target User
				if err := locked(tx).Select("id,is_admin").First(&target, "id=?", r.id).Error; err != nil {
					return err
				}
				if target.IsAdmin {
					return errAdminAccount
				}
			}
			result, e = fn(tx, &r)
			if e != nil {
				return e
			}
			return appendAudit(tx, shared.CurrentUser(c), module, action, r.id, r.detail, c.ClientIP())
		}
		ctx := c.Request.Context()
		// 组织角色和授权中心共用同一次策略刷新，审计或策略加载失败则整体回滚。
		if policies, ok := m.deps.Perm.(interface {
			RefreshOrgRole(context.Context, string, func(*gorm.DB) error) error
		}); ok && module == "roles" && action != "members" {
			err = policies.RefreshOrgRole(ctx, r.id, write)
		} else {
			err = m.deps.DB.WithContext(ctx).Transaction(write)
		}
		respond(c, result, err)
	}
}

func saveSettings(tx *gorm.DB, r *mutation) (any, error) {
	// Lock configuration rows before sys_settings, in the same order as saveConfig.
	var securityConfigs []sysConfig
	if tx.Migrator().HasTable(&sysConfig{}) {
		if err := locked(tx).Where("is_builtin AND config_key IN ?", []string{"security.session.timeout_minutes", "security.watermark.enabled"}).Order("id").Find(&securityConfigs).Error; err != nil {
			return nil, err
		}
	}
	var v Settings
	if err := locked(tx).First(&v, 1).Error; err != nil {
		return nil, err
	}
	before := map[string]any{
		"companyName":      v.CompanyName,
		"orgSyncMode":      v.OrgSyncMode,
		"watermarkEnabled": v.WatermarkEnabled,
	}
	if err := r.decode(&v); err != nil {
		return nil, err
	}
	var rawMap map[string]any
	if err := r.decode(&rawMap); err != nil {
		return nil, err
	}
	if err := v.mergeSettings(rawMap); err != nil {
		return nil, err
	}
	var input struct {
		OrgSync  struct{ Mode, CorpName string }
		Security struct {
			WatermarkEnabled      *bool
			SessionTimeoutMinutes *int
		}
	}
	if err := r.decode(&input); err != nil {
		return nil, err
	}
	if input.OrgSync.Mode != "" {
		v.OrgSyncMode = input.OrgSync.Mode
	}
	if input.OrgSync.CorpName != "" {
		v.CompanyName = input.OrgSync.CorpName
	}
	if input.Security.WatermarkEnabled != nil {
		v.WatermarkEnabled = *input.Security.WatermarkEnabled
	}
	for _, cfg := range securityConfigs {
		val := strconv.FormatBool(v.WatermarkEnabled)
		if cfg.ConfigKey == "security.session.timeout_minutes" {
			minutes := input.Security.SessionTimeoutMinutes
			if minutes == nil {
				continue
			}
			if *minutes < 1 || *minutes > 480 {
				return nil, bad("会话时长须为 1 至 480 分钟的整数")
			}
			val = strconv.Itoa(*minutes)
		}
		if cfg.ConfigValue != val {
			if err := tx.Model(&cfg).Updates(map[string]any{"config_value": val, "updated_by": r.actorID}).Error; err != nil {
				return nil, err
			}
		}
	}
	if strings.TrimSpace(v.CompanyName) == "" || v.OrgSyncMode == "" {
		return nil, bad("请填写企业名称和同步方式")
	}
	r.detail = map[string]any{
		"summary":    "更新系统常规与安全配置",
		"beforeData": before,
		"afterData": map[string]any{
			"companyName":      v.CompanyName,
			"orgSyncMode":      v.OrgSyncMode,
			"watermarkEnabled": v.WatermarkEnabled,
		},
	}
	return &v, r.persist(tx, &v)
}

func formatAdminRow(a *SubAdmin) {
	if a.Modules == nil {
		a.Modules = []string{}
	}
	if a.IsSystem && a.OrgScope == "" {
		a.OrgScope = "全公司"
	}
	if a.CreatedAt.IsZero() {
		a.GrantedAt = time.Now().In(chinaZone).Format("2006-01-02")
	} else {
		a.GrantedAt = a.CreatedAt.In(chinaZone).Format("2006-01-02")
	}
}

func listAdmins(db *gorm.DB, id string) (any, error) {
	q := db.Model(&SubAdmin{}).
		Select("sys_sub_admins.*, u.username AS username, u.name AS name, COALESCE(NULLIF(d.name,''), u.dept_name) AS org").
		Joins("JOIN sys_users u ON u.id = sys_sub_admins.user_id").
		Joins("LEFT JOIN sys_depts d ON d.id = u.dept_id")
	if id != "" {
		var one SubAdmin
		if err := q.First(&one, "sys_sub_admins.id=?", id).Error; err != nil {
			return nil, err
		}
		formatAdminRow(&one)
		return &one, nil
	}
	var list []SubAdmin
	if err := q.Order("sys_sub_admins.is_system DESC, sys_sub_admins.created_at ASC, sys_sub_admins.id ASC").Find(&list).Error; err != nil {
		return nil, err
	}
	for i := range list {
		formatAdminRow(&list[i])
	}
	return list, nil
}

func saveAdmin(tx *gorm.DB, r *mutation) (any, error) {
	v := SubAdmin{Status: "active", Modules: []string{}}
	var before map[string]any
	if !r.create {
		if err := locked(tx).First(&v, "id=?", r.id).Error; err != nil {
			return nil, err
		}
		before = map[string]any{"userId": v.UserID, "isSystem": v.IsSystem, "modules": v.Modules, "orgScope": v.OrgScope}
	}
	if r.remove {
		if err := tx.Delete(&v).Error; err != nil {
			return nil, err
		}
		if err := syncAdmin(tx, v.UserID, false); err != nil {
			return nil, err
		}
		r.detail = map[string]any{
			"summary":    "移除管理员授权 (" + v.UserID + ")",
			"beforeData": before,
			"afterData":  nil,
		}
		return v, nil
	}
	if err := r.decode(&v); err != nil {
		return nil, err
	}
	v.ID = r.id
	var u User
	var input struct {
		Username string
		IsSystem *bool
	}
	if err := r.decode(&input); err != nil {
		return nil, err
	}
	if input.IsSystem != nil {
		v.IsSystem = *input.IsSystem
	}
	query := tx.Select("id, username, name, dept_id, dept_name").Where("status='active'")
	if input.Username != "" {
		query = query.Where("username=?", input.Username)
	} else {
		query = query.Where("id=?", v.UserID)
	}
	if err := query.First(&u).Error; err != nil {
		return nil, err
	}
	if !r.create && before["userId"] != u.ID {
		return nil, bad("不能更换管理员账号")
	}
	if v.Status != "active" && v.Status != "disabled" {
		return nil, bad("管理员状态无效")
	}
	v.UserID = u.ID
	if v.IsSystem && v.OrgScope == "" {
		v.OrgScope = "全公司"
	}
	if v.Modules == nil {
		v.Modules = []string{}
	}
	if r.create {
		v.CreatedAt = time.Now()
		if err := tx.Create(&v).Error; err != nil {
			return nil, err
		}
	} else {
		if err := tx.Model(&v).Select("user_id", "is_system", "modules", "org_scope", "status").Updates(&v).Error; err != nil {
			return nil, err
		}
	}
	if err := syncAdmin(tx, v.UserID, v.IsSystem && v.Status == "active"); err != nil {
		return nil, err
	}
	v.Username, v.Name, v.Org = u.Username, u.Name, u.Department
	if u.DeptID != "" {
		var d Dept
		if tx.Select("name").Where("id=?", u.DeptID).Limit(1).Find(&d).RowsAffected > 0 && d.Name != "" {
			v.Org = d.Name
		}
	}
	formatAdminRow(&v)
	r.detail = map[string]any{
		"summary":    "维护管理员权限 " + v.Name + " (" + v.Username + ")",
		"beforeData": before,
		"afterData":  map[string]any{"username": v.Username, "name": v.Name, "isSystem": v.IsSystem, "modules": v.Modules, "orgScope": v.OrgScope},
	}
	return &v, nil
}

// 分管授权不能授予全局管理权。系统管理员变更后要求重新登录。
func syncAdmin(tx *gorm.DB, userID string, enabled bool) error {
	result := tx.Table("sys_users").Where("id=? AND is_admin<>?", userID, enabled).Update("is_admin", enabled)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected > 0 {
		if err := revokeSessions(tx, userID); err != nil {
			return err
		}
	}
	return requireSystemAdmin(tx)
}

func requireSystemAdmin(tx *gorm.DB) error {
	var count int64
	if err := tx.Table("sys_sub_admins a").Joins("JOIN sys_users u ON u.id=a.user_id").
		Where("a.is_system AND a.status='active' AND u.status='active' AND u.is_admin").Count(&count).Error; err != nil {
		return err
	}
	if count == 0 {
		return bad("至少需保留一名在职系统管理员")
	}
	return nil
}

func encryptSecret(id, secret string) (string, error) {
	// Use only provisioned key material, never the development configuration fallback.
	key := os.Getenv("OA_OAUTH_KEY")
	if key == "" {
		key = os.Getenv("JWT_SECRET")
	}
	if key == "" {
		return "", errors.New("missing OAuth encryption key")
	}
	digest := sha256.Sum256([]byte("zhonganoa/oauth-client/v1\x00" + key))
	block, err := aes.NewCipher(digest[:])
	if err != nil {
		return "", err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := aead.Seal(nonce, nonce, []byte(secret), []byte(id))
	return base64.StdEncoding.EncodeToString(sealed), nil
}

func saveClient(tx *gorm.DB, r *mutation) (any, error) {
	v := OAuthClient{Status: "active", Scopes: []string{}}
	if !r.create {
		if err := locked(tx).First(&v, "id=?", r.id).Error; err != nil {
			return nil, err
		}
	}
	if r.remove {
		return v, tx.Delete(&v).Error
	}
	if err := r.decode(&v); err != nil {
		return nil, err
	}
	v.ID = r.id
	uri, err := url.Parse(v.RedirectURI)
	if strings.TrimSpace(v.ClientID) == "" || err != nil || uri.Host == "" || uri.User != nil || uri.RawQuery != "" || (uri.Scheme != "https" && uri.Scheme != "http") || uri.Fragment != "" {
		return nil, bad("请检查客户端编号和回调地址")
	}
	var in struct{ ClientSecret string }
	if err = r.decode(&in); err != nil {
		return nil, err
	}
	if r.create && in.ClientSecret == "" {
		in.ClientSecret = uuid.NewString()
	}
	if in.ClientSecret != "" && in.ClientSecret != "****" {
		v.ClientSecretEnc, err = encryptSecret(v.ID, in.ClientSecret)
		if err != nil {
			return nil, err
		}
	}
	if v.ClientSecretEnc == "" {
		return nil, bad("请填写客户端密钥")
	}
	r.detail = map[string]any{
		"summary":   "维护开放接口客户端 " + v.ClientID,
		"afterData": map[string]any{"clientId": v.ClientID, "redirectUri": v.RedirectURI, "scopes": v.Scopes, "status": v.Status},
	}
	return &v, r.persist(tx, &v)
}

func rotateClientSecret(tx *gorm.DB, r *mutation) (any, error) {
	var v OAuthClient
	if err := locked(tx).First(&v, "id=?", r.id).Error; err != nil {
		return nil, err
	}
	plain := "za_sec_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	enc, err := encryptSecret(v.ID, plain)
	if err != nil {
		return nil, err
	}
	v.ClientSecretEnc = enc
	if err := tx.Model(&v).Update("client_secret_enc", enc).Error; err != nil {
		return nil, err
	}
	r.detail = map[string]any{
		"summary":   "重置开放接口客户端密钥 " + v.ClientID,
		"afterData": map[string]any{"clientId": v.ClientID, "rotated": true},
	}
	return gin.H{"client": v, "oneTimeSecret": plain}, nil
}

func formatUptime(d time.Duration) string {
	totalMinutes := int(d.Minutes())
	if totalMinutes < 1 {
		return "刚刚启动"
	}
	days := totalMinutes / (60 * 24)
	hours := (totalMinutes % (60 * 24)) / 60
	mins := totalMinutes % 60
	if days > 0 {
		return fmt.Sprintf("%d 天 %02d 小时", days, hours)
	}
	if hours > 0 {
		return fmt.Sprintf("%d 小时 %02d 分钟", hours, mins)
	}
	return fmt.Sprintf("%d 分钟", mins)
}

func (m *Module) runtime(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 4*time.Second)
	defer cancel()
	d := m.deps
	db, err := d.DB.DB()
	pg := err == nil && db.PingContext(ctx) == nil
	redis := d.Redis != nil && d.Redis.Ping(ctx).Err() == nil
	mq := d.RabbitMQ != nil && !d.RabbitMQ.IsClosed()
	minio, embedding := false, false
	apiListen := "127.0.0.1:18050"
	if cfg := d.Cfg; cfg != nil {
		if cfg.ListenAddr != "" {
			apiListen = strings.Join(cfg.ListenAddresses(), ", ")
		}
		if d.MinIO != nil {
			exists, e := d.MinIO.BucketExists(ctx, cfg.MinioBucket)
			minio = e == nil && exists
		}
		payload, _ := json.Marshal(gin.H{"model": cfg.EmbeddingModel, "input": "health"})
		req, e := http.NewRequestWithContext(ctx, http.MethodPost, cfg.EmbeddingBaseURL, bytes.NewReader(payload))
		if e == nil {
			req.Header.Set("Content-Type", "application/json")
			if key, e := os.ReadFile(cfg.EmbeddingAPIKeyRef); e == nil {
				req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(key)))
			}
			client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
			if res, e := client.Do(req); e == nil {
				defer res.Body.Close()
				var body struct {
					Data []struct{ Embedding []float64 }
				}
				embedding = res.StatusCode == 200 && json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body) == nil && len(body.Data) > 0 && len(body.Data[0].Embedding) > 0
			}
		}
	}
	var dictCount, deptCount int64
	_ = d.DB.WithContext(ctx).Model(&Dictionary{}).Count(&dictCount).Error
	_ = d.DB.WithContext(ctx).Model(&Dept{}).Where("status='active'").Count(&deptCount).Error
	host := strings.TrimSpace(c.GetHeader("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(c.Request.Host)
	}
	response.OK(c, gin.H{
		"postgres":        pg,
		"redis":           redis,
		"minio":           minio,
		"rabbitmq":        mq,
		"embedding":       embedding,
		"serviceName":     "zhonganoa-api",
		"apiListen":       apiListen,
		"webGateway":      host,
		"dictionaryCount": dictCount,
		"activeDepts":     deptCount,
		"uptime":          formatUptime(time.Since(moduleStartedAt)),
		"checkedAt":       time.Now().In(chinaZone).Format("2006-01-02 15:04:05"),
	})
}
