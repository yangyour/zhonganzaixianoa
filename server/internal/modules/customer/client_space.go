package customer

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"regexp"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/modules/serviceticket"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const spaceAudience = "client_space"
const grantTable = "pub_client_space_grants"
const activeContact = "status NOT IN ('离职','停用','已离职','disabled','inactive')"

type spaceGrant struct {
	ID               string     `json:"grantId"`
	TenantID         string     `json:"-"`
	CustomerID       string     `json:"-"`
	ContactID        string     `json:"contactId"`
	ContactPhoneTail string     `json:"contactPhoneTail"`
	TokenHash        string     `json:"-"`
	AccessPinHash    string     `json:"-"`
	ExpiresAt        time.Time  `json:"expiresAt"`
	Revoked          bool       `json:"revoked"`
	LastAccessedAt   *time.Time `json:"lastAccessedAt"`
	CreatedBy        string     `json:"createdBy"`
	CreatedAt        time.Time  `json:"createdAt"`
}

// RegisterClientSpaceRoutes 可独立注册两组路由。已调用 RegisterRoutes 时传 nil, public，避免重复挂载内部路由。
func RegisterClientSpaceRoutes(authed, public *gin.RouterGroup, deps *shared.Deps) {
	h := handler{deps}
	if authed != nil {
		h.registerGrants(authed.Group("/customers"))
	}
	if public == nil {
		return
	}
	g := public.Group("/public/client-space", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Header("Referrer-Policy", "no-referrer")
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 32<<10)
		if !h.enabled(c, "basics.customer") {
			c.Abort()
			response.Forbidden(c, "服务空间未启用")
		}
	})
	g.POST("/:spaceToken/verify", h.verifySpace)
	g.GET("/overview", h.withSpace(h.overview))
	g.POST("/inquiries", h.withSpace(h.inquire))
}

func (h handler) registerGrants(g *gin.RouterGroup) {
	g.POST("/:id/client-space-grant", h.grants)
	g.GET("/:id/client-space-grants", h.grants)
	g.DELETE("/:id/client-space-grants/:grantId", h.grants)
}

func (h handler) spaceDB(c *gin.Context) *gorm.DB {
	return h.db(c).Session(&gorm.Session{Logger: logger.Discard})
}
func spaceDigest(raw string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(raw))) }

func (h handler) grants(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	u := shared.CurrentUser(c)
	if u == nil || u.ID == "" {
		response.Unauthorized(c, "请先登录")
		return
	}
	if !h.enabled(c, "basics.customer") {
		response.Forbidden(c, "未开通客户档案")
		return
	}
	tenant, id := serviceticket.ServiceTenant(u), c.Param("id")
	var out any
	err := h.spaceDB(c).Transaction(func(tx *gorm.DB) error {
		var row customer
		err := h.scoped(tx, u).Select("id,owner_id,delivery_owner_id").Where("tenant_id=? AND id=?", tenant, id).Clauses(clause.Locking{Strength: "SHARE"}).Take(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return denied
		}
		if err != nil {
			return err
		}
		if !h.canEdit(c, row) && row.DeliveryOwnerID != u.ID {
			return denied
		}
		q := tx.Table(grantTable).Where("tenant_id=? AND customer_id=?", tenant, id)
		switch c.Request.Method {
		case "GET":
			var grants []spaceGrant
			if err := q.Select("id,contact_id,contact_phone_tail,expires_at,revoked,last_accessed_at,created_by,created_at").Order("created_at DESC").Find(&grants).Error; err != nil {
				return err
			}
			out = grants
		case "DELETE":
			r := q.Where("id=?", c.Param("grantId")).Update("revoked", true)
			if r.Error != nil {
				return r.Error
			}
			if r.RowsAffected == 0 {
				return gorm.ErrRecordNotFound
			}
			out = gin.H{"grantId": c.Param("grantId"), "revoked": true}
		default:
			var in struct {
				ContactID, ContactPhoneTail string
				ExpiresInDays               int
			}
			if c.Request.ContentLength != 0 && c.ShouldBindJSON(&in) != nil {
				return invalid
			}
			if in.ExpiresInDays == 0 {
				in.ExpiresInDays = 90
			}
			if in.ExpiresInDays < 30 || in.ExpiresInDays > 180 {
				return invalid
			}
			contacts := tx.Table("crm_customer_contacts").Where("tenant_id=? AND customer_id=?", tenant, id).Where(activeContact).Where("phone ~ '[0-9]{4}$'")
			if in.ContactID != "" {
				contacts = contacts.Where("id=?", in.ContactID)
			}
			if in.ContactPhoneTail != "" {
				contacts = contacts.Where("right(phone,4)=?", in.ContactPhoneTail)
			}
			var contact struct{ ID, Tail string }
			if err := contacts.Select("id,right(phone,4) AS tail").Order("is_primary DESC,id").Take(&contact).Error; err != nil {
				return err
			}
			b := make([]byte, 32)
			if _, err := rand.Read(b); err != nil {
				return err
			}
			token := base64.RawURLEncoding.EncodeToString(b)
			n, err := rand.Int(rand.Reader, big.NewInt(1000000))
			if err != nil {
				return err
			}
			pin := fmt.Sprintf("%06d", n.Int64())
			hash, err := bcrypt.GenerateFromPassword([]byte(pin), bcrypt.DefaultCost)
			if err != nil {
				return err
			}
			grant := spaceGrant{ID: uuid.NewString(), TenantID: tenant, CustomerID: id, ContactID: contact.ID, ContactPhoneTail: contact.Tail, CreatedBy: u.ID, AccessPinHash: string(hash), TokenHash: spaceDigest(token), ExpiresAt: time.Now().UTC().AddDate(0, 0, in.ExpiresInDays)}
			if err := tx.Table(grantTable).Create(&grant).Error; err != nil {
				return err
			}
			scheme := "http"
			if c.Request.TLS != nil || c.GetHeader("X-Forwarded-Proto") == "https" {
				scheme = "https"
			}
			out = gin.H{"grantId": grant.ID, "token": token, "url": scheme + "://" + c.Request.Host + "/client-space/" + token, "accessPin": pin, "contactPhoneTail": contact.Tail, "expiresAt": grant.ExpiresAt}
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	if c.Request.Method != "GET" {
		h.audit(c, c.Request.Method+" client-space-grant", id, nil)
	}
	response.OK(c, out)
}

type spaceClaims struct {
	jwt.RegisteredClaims
	TenantID string `json:"tenantId"`
}

func (h handler) spaceKey() ([]byte, error) {
	if h.Cfg == nil || h.Cfg.JWTSecret == "" {
		return nil, errors.New("missing session key")
	}
	mac := hmac.New(sha256.New, []byte(h.Cfg.JWTSecret))
	mac.Write([]byte("zhonganoa/client-space/session/v1"))
	return mac.Sum(nil), nil
}

var lockedSpace = errors.New("请在 15 分钟后重试")
var spacePIN = regexp.MustCompile("^[0-9]{6}$")

func liveGrant(tx *gorm.DB, lock string) *gorm.DB {
	return tx.Table(grantTable + " AS g").Clauses(clause.Locking{Strength: lock}).
		Where("NOT g.revoked AND g.expires_at>clock_timestamp()").
		Where(`EXISTS (SELECT 1 FROM crm_customer_contacts c WHERE c.tenant_id=g.tenant_id AND c.customer_id=g.customer_id
 AND c.id=g.contact_id AND right(c.phone,4)=g.contact_phone_tail AND ` + activeContact + ")")
}

func (h handler) verifySpace(c *gin.Context) {
	var in struct{ PhoneTail, AccessPin string }
	raw := c.Param("spaceToken")
	if len(raw) != 43 || c.ShouldBindJSON(&in) != nil {
		response.Unauthorized(c, "链接或验证信息无效")
		return
	}
	key, err := h.spaceKey()
	if err != nil || h.Redis == nil {
		response.Fail(c, 503, 50301, "验证服务暂不可用")
		return
	}
	ctx := c.Request.Context()
	hash := spaceDigest(raw)
	counter := "zhonganoa:cspace:fail:" + hash
	var out gin.H
	// 仅用授权摘要定位租户，绑定事务后重新锁定授权并检查联系人。
	var tenant string
	db := h.spaceDB(c)
	if err := db.Table(grantTable).Select("tenant_id").Where("token_hash=?", hash).Take(&tenant).Error; err != nil {
		spaceResult(c, nil, err)
		return
	}
	err = database.WithTenantTx(ctx, db, tenant, func(tx *gorm.DB) error {
		// 同一访问码串行核验，避免并发请求在第五次失败前同时通过计数检查。
		var g spaceGrant
		if err := liveGrant(tx, "UPDATE").Where("g.token_hash=? AND g.tenant_id=?", hash, tenant).Take(&g).Error; err != nil {
			return err
		}
		count, err := h.Redis.Get(ctx, counter).Int()
		if err != nil && !errors.Is(err, redis.Nil) {
			return err
		}
		if count >= 5 {
			return lockedSpace
		}
		pinOK := spacePIN.MatchString(in.AccessPin) && bcrypt.CompareHashAndPassword([]byte(g.AccessPinHash), []byte(in.AccessPin)) == nil
		if subtle.ConstantTimeCompare([]byte(in.PhoneTail), []byte(g.ContactPhoneTail)) != 1 || !pinOK {
			pipe := h.Redis.TxPipeline()
			n := pipe.Incr(ctx, counter)
			pipe.Expire(ctx, counter, 15*time.Minute)
			if _, err := pipe.Exec(ctx); err != nil {
				return err
			}
			if n.Val() >= 5 {
				return lockedSpace
			}
			return denied
		}
		var row struct{ Name string }
		if err := tx.Table("crm_customers").Select("name").Where("tenant_id=? AND id=?", g.TenantID, g.CustomerID).Take(&row).Error; err != nil {
			return err
		}
		now := time.Now().UTC()
		expires := now.Add(24 * time.Hour)
		if g.ExpiresAt.Before(expires) {
			expires = g.ExpiresAt
		}
		claims := spaceClaims{jwt.RegisteredClaims{Issuer: "zhonganoa-client-space", Subject: g.CustomerID, Audience: jwt.ClaimStrings{spaceAudience}, ID: g.ID, IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(expires)}, g.TenantID}
		token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(key)
		if err != nil {
			return err
		}
		if err := h.Redis.Del(ctx, counter).Err(); err != nil {
			return err
		}
		if err := tx.Table(grantTable).Where("id=? AND tenant_id=?", g.ID, g.TenantID).Update("last_accessed_at", now).Error; err != nil {
			return err
		}
		out = gin.H{"sessionToken": token, "customerName": row.Name, "expiresAt": claims.ExpiresAt.Time}
		return nil
	})
	spaceResult(c, out, err)
}

func spaceResult(c *gin.Context, out any, err error) {
	switch {
	case err == nil:
		response.OK(c, out)
	case errors.Is(err, lockedSpace):
		response.Fail(c, 429, 42901, lockedSpace.Error())
	case errors.Is(err, denied), errors.Is(err, gorm.ErrRecordNotFound):
		response.Unauthorized(c, "链接或验证信息无效")
	case errors.Is(err, invalid):
		response.BadRequest(c, "请核对提交内容")
	default:
		response.Fail(c, 503, 50301, "服务暂不可用")
	}
}

type spaceAction func(*gin.Context, *gorm.DB, spaceGrant, serviceticket.ServiceOwner) (any, error)

func (h handler) withSpace(action spaceAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		var claims spaceClaims
		_, err := jwt.ParseWithClaims(c.GetHeader("X-Client-Space-Token"), &claims, func(*jwt.Token) (any, error) { return h.spaceKey() }, jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer("zhonganoa-client-space"), jwt.WithAudience(spaceAudience), jwt.WithExpirationRequired())
		if err != nil || claims.TenantID == "" || claims.ID == "" || claims.Subject == "" {
			response.Unauthorized(c, "请重新验证")
			return
		}
		var out any
		err = database.WithTenantTx(c.Request.Context(), h.spaceDB(c), claims.TenantID, func(tx *gorm.DB) error {
			var g spaceGrant
			if err := liveGrant(tx, "SHARE").Select("g.id,g.customer_id,g.tenant_id").Where("g.id=? AND g.customer_id=? AND g.tenant_id=?", claims.ID, claims.Subject, claims.TenantID).Take(&g).Error; err != nil {
				return err
			}
			var owner serviceticket.ServiceOwner
			if err := tx.Table("crm_customers").Clauses(clause.Locking{Strength: "SHARE"}).Select("id,name,owner_id,owner_name,dept_id").Where("id=? AND tenant_id=?", g.CustomerID, g.TenantID).Take(&owner).Error; err != nil {
				return err
			}
			var err error
			out, err = action(c, tx, g, owner)
			return err
		})
		spaceResult(c, out, err)
	}
}
