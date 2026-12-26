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
	"io"
	"net/http"
	"net/url"
	"os"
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

type bad string

func (b bad) Error() string { return string(b) }

func respond(c *gin.Context, v any, err error) {
	var invalid bad
	var pg *pgconn.PgError
	switch {
	case err == nil:
		response.OK(c, v)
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
	id, code       string
	create, remove bool
	body           []byte
	detail         map[string]any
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
		r := mutation{id: c.Param("id"), code: c.Param("code"), create: action == "create", remove: action == "delete"}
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
		} else if module == "settings" {
			r.id = "1"
		} else if r.id == "" {
			r.id = in.ID
			if r.id == "" {
				r.id = c.Query("id")
			}
		}
		if r.id == "" {
			response.BadRequest(c, "缺少记录编号")
			return
		}
		var result any
		err = m.deps.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
			var e error
			result, e = fn(tx, &r)
			if e != nil {
				return e
			}
			return appendAudit(tx, shared.CurrentUser(c), module, action, r.id, r.detail, c.ClientIP())
		})
		respond(c, result, err)
	}
}

func saveSettings(tx *gorm.DB, r *mutation) (any, error) {
	var v Settings
	if err := locked(tx).First(&v, 1).Error; err != nil {
		return nil, err
	}
	if err := r.decode(&v); err != nil {
		return nil, err
	}
	var input struct {
		OrgSync  struct{ Mode, CorpName string }
		Security struct{ WatermarkEnabled *bool }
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
	if strings.TrimSpace(v.CompanyName) == "" || v.OrgSyncMode == "" {
		return nil, bad("请填写企业名称和同步方式")
	}
	return &v, r.persist(tx, &v)
}

func saveAdmin(tx *gorm.DB, r *mutation) (any, error) {
	v := SubAdmin{Status: "active", Modules: []string{}}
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
	var u User
	var input struct{ Username string }
	if err := r.decode(&input); err != nil {
		return nil, err
	}
	query := tx.Select("id").Where("status='active'")
	if input.Username != "" {
		query = query.Where("username=?", input.Username)
	} else {
		query = query.Where("id=?", v.UserID)
	}
	if err := query.First(&u).Error; err != nil {
		return nil, err
	}
	v.UserID = u.ID
	return &v, r.persist(tx, &v)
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
	if strings.TrimSpace(v.ClientID) == "" || err != nil || uri.Host == "" || (uri.Scheme != "https" && uri.Scheme != "http") || uri.Fragment != "" {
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
	return &v, r.persist(tx, &v)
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
	if cfg := d.Cfg; cfg != nil {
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
	response.OK(c, gin.H{"postgres": pg, "redis": redis, "minio": minio, "rabbitmq": mq, "embedding": embedding})
}
