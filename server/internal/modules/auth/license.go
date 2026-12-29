package auth

import (
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type licenseClaims struct {
	LicenseID           string          `json:"licenseId"`
	CustomerName        string          `json:"customerName"`
	InstanceFingerprint string          `json:"instanceFingerprint"`
	EditionID           string          `json:"editionId"`
	MaxSeats            int             `json:"maxSeats"`
	IssuedAt            string          `json:"issuedAt"`
	ExpiresAt           string          `json:"expiresAt"`
	UpgradeChannel      string          `json:"upgradeChannel"`
	EnabledOrgModes     []string        `json:"enabledOrgModes,omitempty"`
	EnabledFeatures     map[string]bool `json:"enabledFeatures,omitempty"`
}
type licenseState struct {
	InstallationID, Token, ActivatedBy, ObservedMac string
	ObservedAt                                      int64
	UpdatedAt                                       time.Time
}
type licenseView struct {
	licenseClaims
	ActiveSeats   int64     `json:"activeSeats"`
	RemainingDays int       `json:"remainingDays"`
	Stage         int       `json:"degradationStage"`
	Delay         int       `json:"throttleDelayMs"`
	Export        bool      `json:"allowBatchExport"`
	Create        bool      `json:"allowCreatePrimaryDoc"`
	Upgrade       bool      `json:"allowCloudUpgrade"`
	Rollback      bool      `json:"clockRollbackDetected"`
	Valid         bool      `json:"signatureValid"`
	ActivatedBy   string    `json:"activatedBy"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

var errLicense = errors.New("授权码无效或与当前实例不符")

func verifyLicense(token, key, fp, line string, now time.Time) (licenseClaims, error) {
	var v licenseClaims
	header, signature, ok := strings.Cut(token, ".")
	if !ok || len(token) > 32768 {
		return v, errLicense
	}
	parts := strings.SplitN(header, "-", 3)
	if len(parts) != 3 || parts[0] != "ZAOA" {
		return v, errLicense
	}
	sig, e := base64.RawURLEncoding.DecodeString(signature)
	pub, err := base64.StdEncoding.DecodeString(key)
	if e != nil || err != nil || len(pub) != ed25519.PublicKeySize || !ed25519.Verify(pub, []byte(header), sig) {
		return v, errLicense
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || json.Unmarshal(raw, &v) != nil || v.LicenseID == "" || v.CustomerName == "" || v.MaxSeats <= 0 || v.InstanceFingerprint != fp ||
		!strings.EqualFold(parts[1], v.EditionID) || rbac.LicensedFeatures(v.EditionID, line, nil) == nil || (line == "ecp" && v.EditionID == "distributor") {
		return v, errLicense
	}
	issued, e := time.Parse(time.DateOnly, v.IssuedAt)
	expires, err := time.Parse(time.DateOnly, v.ExpiresAt)
	if e != nil || err != nil || expires.Before(issued) || issued.After(now.Add(24*time.Hour)) {
		return v, errLicense
	}
	if v.UpgradeChannel == "" {
		v.UpgradeChannel = "stable"
	}
	return v, nil
}
func fingerprint(id string) string {
	machine, err := os.ReadFile("/etc/machine-id")
	if err != nil || len(machine) == 0 || id == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(strings.TrimSpace(string(machine)) + ":" + id))
	return strings.ToUpper(hex.EncodeToString(sum[:16]))
}
func clockMAC(secret, id string, unix int64) string {
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "license-clock:%s:%d", id, unix)
	return hex.EncodeToString(mac.Sum(nil))
}
func (v *licenseView) applyStage(now time.Time) {
	if v.ExpiresAt != "" {
		expiry, _ := time.Parse(time.DateOnly, v.ExpiresAt)
		today, _ := time.Parse(time.DateOnly, now.In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly))
		v.RemainingDays = int((expiry.Unix() - today.Unix()) / 86400)
		switch {
		case v.RemainingDays < -60:
			v.Stage = 4
		case v.RemainingDays < -15:
			v.Stage = 3
		case v.RemainingDays < 0:
			v.Stage = 2
		case v.RemainingDays <= 30:
			v.Stage = 1
		}
	}
	if v.Rollback && v.Stage < 3 {
		v.Stage = 3
	}
	v.Delay = []int{0, 0, 1500, 4000, 5000}[v.Stage]
	v.Export = v.Stage < 3
	v.Create = v.Stage < 4
	v.Upgrade = v.Valid && v.Stage < 2
}

func (m *Module) licenseGate(c *gin.Context) bool {
	path := c.FullPath()
	exempt := strings.Contains(path, "/auth/") || strings.Contains(path, "/admin/local-update/")
	db := m.deps.DB.WithContext(c.Request.Context())
	if !db.Migrator().HasTable("sys_license_state") {
		return true
	}
	var row licenseState
	if err := db.Table("sys_license_state").Where("id=1").Take(&row).Error; err != nil {
		unavailable(c)
		return false
	}
	now := time.Now()
	cfg := m.deps.Cfg
	v := licenseView{ActivatedBy: row.ActivatedBy, UpdatedAt: row.UpdatedAt}
	if row.Token != "" {
		claims, err := verifyLicense(row.Token, cfg.LicensePublicKey, fingerprint(row.InstallationID), cfg.ProductLine, now)
		v.Valid = err == nil
		if v.Valid {
			v.licenseClaims = claims
		} else {
			v.Stage = 4
		}
		v.Rollback = now.Unix() < row.ObservedAt-86400 || !hmac.Equal([]byte(row.ObservedMac), []byte(clockMAC(cfg.JWTSecret, row.InstallationID, row.ObservedAt)))
		if !v.Rollback && now.Unix()-row.ObservedAt >= 1800 {
			if err := db.Table("sys_license_state").Where("id=1 AND observed_at=?", row.ObservedAt).Updates(map[string]any{"observed_at": now.Unix(), "observed_mac": clockMAC(cfg.JWTSecret, row.InstallationID, now.Unix())}).Error; err != nil {
				unavailable(c)
				return false
			}
		}
	}
	v.applyStage(now)
	c.Set("licenseView", v)
	c.Set("installation", row.InstallationID)
	c.Header("X-License-Stage", strconv.Itoa(v.Stage))
	if exempt {
		return true
	}
	if v.Valid && len(v.EnabledOrgModes) > 0 && !slices.Contains(v.EnabledOrgModes, shared.OrgMode(c)) {
		c.Abort()
		response.Forbidden(c, "当前组织未获授权")
		return false
	}
	if v.Valid && (strings.HasSuffix(path, "/rbac/edition") || strings.HasSuffix(path, "/rbac/features")) && c.Request.Method != "GET" {
		c.Abort()
		response.Forbidden(c, "请通过授权码变更套餐")
		return false
	}
	if v.Stage < 2 {
		return true
	}
	if !v.Export && (strings.Contains(path, "export") || strings.Contains(path, "import") || strings.Contains(path, "/batch") || strings.Contains(path, "command-screen") || strings.Contains(path, "distributor-sales-screen")) {
		c.Abort()
		response.Forbidden(c, "授权到期，批量操作与大屏已暂停")
		return false
	}
	if !v.Create && c.Request.Method != "GET" && c.Request.Method != "HEAD" && !strings.Contains(path, "/workflows/tasks/") {
		c.Abort()
		response.Forbidden(c, "请续期后再操作")
		return false
	}
	timer := time.NewTimer(time.Duration(v.Delay) * time.Millisecond)
	defer timer.Stop()
	select {
	case <-timer.C:
		return true
	case <-c.Request.Context().Done():
		c.Abort()
		return false
	}
}

func (m *Module) readLicense(c *gin.Context) (licenseView, error) {
	v, _ := c.Get("licenseView")
	view, _ := v.(licenseView)
	db := m.deps.DB.WithContext(c.Request.Context())
	if !view.Valid {
		var info struct {
			EditionID, Name string
			MaxSeats        int
		}
		if err := db.Table("sys_tenants t").Select("t.name,t.max_seats,e.edition_id").Joins("JOIN sys_edition_config e ON e.id=1").Where("t.id=?", shared.TenantOf(c)).Take(&info).Error; err != nil {
			return view, err
		}
		view.InstanceFingerprint = fingerprint(c.GetString("installation"))
		view.EditionID = info.EditionID
		view.MaxSeats = info.MaxSeats
		view.CustomerName = info.Name
	}
	err := db.Table("sys_users").Where("status='active' AND tenant_id=?", shared.TenantOf(c)).Count(&view.ActiveSeats).Error
	return view, err
}
func (m *Module) licenseStatus(c *gin.Context) {
	v, err := m.readLicense(c)
	if err != nil {
		unavailable(c)
		return
	}
	if !shared.CurrentUser(c).IsAdmin {
		v.InstanceFingerprint = ""
		v.ActivatedBy = ""
		v.LicenseID = ""
	}
	response.OK(c, v)
}

func (m *Module) activateLicense(c *gin.Context) {
	u := shared.CurrentUser(c)
	ctx := c.Request.Context()
	if shared.TenantOf(c) != "default" || (m.deps.Perm != nil && (!m.deps.Perm.HasAction(ctx, u, "admin", "access") || !m.deps.Perm.HasAction(ctx, u, "edition", "manage"))) {
		response.Forbidden(c, "无权激活授权")
		return
	}
	var in struct {
		LicenseToken string `binding:"required,max=32768"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请输入授权码")
		return
	}
	cfg := m.deps.Cfg
	now := time.Now()
	installation := c.GetString("installation")
	fp := fingerprint(installation)
	if cfg.LicensePublicKey == "" || fp == "" {
		response.Fail(c, 503, 50301, "尚未配置授权验证")
		return
	}
	claims, err := verifyLicense(in.LicenseToken, cfg.LicensePublicKey, fp, cfg.ProductLine, now)
	v := licenseView{licenseClaims: claims, Valid: true, ActivatedBy: u.Name, UpdatedAt: now}
	v.applyStage(now)
	if err != nil || v.Stage >= 2 {
		response.BadRequest(c, errLicense.Error())
		return
	}
	edition := v.EditionID
	if edition == "distributor" {
		edition = "enterprise"
	}
	flags := rbac.LicensedFeatures(edition, cfg.ProductLine, v.EnabledFeatures)
	encoded, _ := json.Marshal(flags)
	err = m.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var old licenseState
		if err := tx.Table("sys_license_state").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=1").Take(&old).Error; err != nil {
			return err
		}
		if old.Token != "" {
			prev, e := verifyLicense(old.Token, cfg.LicensePublicKey, fp, cfg.ProductLine, now)
			if e == nil && (prev.IssuedAt > v.IssuedAt || (prev.IssuedAt == v.IssuedAt && prev.ExpiresAt > v.ExpiresAt)) {
				return errLicense
			}
			if old.Token == in.LicenseToken {
				return errLicense
			}
		}
		var tenant string
		if err := tx.Raw("SELECT id FROM sys_tenants WHERE id='default' FOR UPDATE").Row().Scan(&tenant); err != nil {
			return err
		}
		if err := tx.Table("sys_users").Where("status='active' AND tenant_id='default'").Count(&v.ActiveSeats).Error; err != nil {
			return err
		}
		if v.ActiveSeats > int64(v.MaxSeats) {
			return errLicense
		}
		if err := tx.Exec("UPDATE sys_tenants SET max_seats=?,edition_id=? WHERE id='default'", v.MaxSeats, edition).Error; err != nil {
			return err
		}
		if err := tx.Exec("UPDATE sys_edition_config SET edition_id=?,enabled_features=?::jsonb,updated_by=?,updated_at=now() WHERE id=1", edition, string(encoded), u.ID).Error; err != nil {
			return err
		}
		if err := tx.Session(&gorm.Session{Logger: logger.Discard}).Exec("UPDATE sys_license_state SET token=?,activated_by=?,updated_at=?,observed_at=?,observed_mac=? WHERE id=1", in.LicenseToken, u.Name, now, now.Unix(), clockMAC(cfg.JWTSecret, installation, now.Unix())).Error; err != nil {
			return err
		}
		return org.AppendAudit(tx, u, "auth", "license-activate", v.LicenseID, map[string]any{"edition": v.EditionID, "expiresAt": v.ExpiresAt}, c.ClientIP())
	})
	if errors.Is(err, errLicense) {
		response.BadRequest(c, "请核对授权期限、席位及是否重复激活")
		return
	}
	if err != nil {
		unavailable(c)
		return
	}
	if m.deps.Redis != nil {
		m.deps.Redis.Del(ctx, m.deps.RedisKey("edition:active"))
	}
	c.Header("X-License-Stage", strconv.Itoa(v.Stage))
	response.OK(c, gin.H{"status": v, "message": "授权已激活"})
}
