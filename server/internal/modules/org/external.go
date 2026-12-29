package org

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"io"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type ExternalFields struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	Provider    string `json:"provider"`
	ServiceType string `json:"serviceType"`
	AuthType    string `json:"authType"`
	Endpoint    string `json:"endpoint"`
	Enabled     bool   `json:"enabled"`
	Remark      string `json:"remark"`
}

type externalConfig struct {
	ID string `json:"id"`
	ExternalFields
	APIKeyEnc       string     `json:"-" gorm:"column:api_key_enc"`
	APISecretEnc    string     `json:"-" gorm:"column:api_secret_enc"`
	LatencyMs       int64      `json:"latencyMs"`
	LastTestedAt    *time.Time `json:"-"`
	CreatedAt       time.Time  `json:"-" gorm:"<-:create"`
	UpdatedAt       time.Time  `json:"-"`
	APIKeyMasked    string     `json:"apiKeyMasked" gorm:"-"`
	APISecretMasked string     `json:"apiSecretMasked" gorm:"-"`
	Tested          string     `json:"lastTestedAt" gorm:"-"`
}

func (externalConfig) TableName() string { return "sys_external_configs" }

func (v *externalConfig) mask() {
	if v.APIKeyEnc != "" {
		v.APIKeyMasked = "••••••••"
	}
	if v.APISecretEnc != "" {
		v.APISecretMasked = "••••••••"
	}
	v.Tested = "尚未测试"
	if v.LastTestedAt != nil {
		v.Tested = v.LastTestedAt.In(chinaZone).Format("2006-01-02 15:04:05")
	}
}

func (m *Module) registerExternal(sys *gin.RouterGroup) {
	const module = "external-configs"
	const path = "/external-configs"
	sys.GET(path, m.read(func(db *gorm.DB, _ *gin.Context) (any, error) {
		var rows []externalConfig
		if err := db.Order("code").Find(&rows).Error; err != nil {
			return nil, err
		}
		for i := range rows {
			rows[i].mask()
		}
		return rows, nil
	}))
	sys.POST(path, m.write(module, "create", saveExternal))
	sys.PUT(path+"/:id", m.write(module, "update", saveExternal))
	sys.DELETE(path+"/:id", m.write(module, "delete", saveExternal))
	// These actions take only the path ID. The shared writer expects an object body.
	action := func(name string, fn writeFunc) gin.HandlerFunc {
		write := m.write(module, name, fn)
		return func(c *gin.Context) {
			c.Header("Cache-Control", "no-store")
			c.Request.Body = io.NopCloser(strings.NewReader("{}"))
			write(c)
		}
	}
	sys.POST(path+"/:id/test", action("test", testExternal))
	sys.POST(path+"/:id/reset-secret", action("reset-secret", resetExternal))
}

func saveExternal(tx *gorm.DB, r *mutation) (any, error) {
	v := externalConfig{ID: r.id}
	if !r.create {
		if err := locked(tx).First(&v).Error; err != nil {
			return nil, err
		}
	}
	if r.remove {
		r.detail = gin.H{"summary": "删除外部服务配置"}
		return nil, tx.Delete(&v).Error
	}
	previous := v.Endpoint
	in := struct {
		ExternalFields
		APIKeyPlain    string `json:"apiKeyPlain"`
		APISecretPlain string `json:"apiSecretPlain"`
	}{ExternalFields: v.ExternalFields}
	if err := r.decode(&in); err != nil {
		return nil, err
	}
	v.ExternalFields = in.ExternalFields
	v.Code = strings.TrimSpace(v.Code)
	v.Name = strings.TrimSpace(v.Name)
	v.Provider = strings.TrimSpace(v.Provider)
	v.Endpoint = strings.TrimSpace(v.Endpoint)
	if v.Code == "" || v.Name == "" || v.Provider == "" {
		return nil, bad("请填写编码、服务名称和服务商")
	}
	if !slices.Contains([]string{"地图定位", "工商查验", "全文检索", "电子签章", "财税同步", "ERP 订单", "企业微信", "截图识别", "MSP 派单"}, v.ServiceType) ||
		!slices.Contains([]string{"API Key", "OAuth2", "HMAC-SHA256", "内网令牌"}, v.AuthType) {
		return nil, bad("请选择服务和认证类型")
	}
	if _, err := externalURL(v.Endpoint); err != nil {
		return nil, err
	}
	if previous != v.Endpoint {
		// An edited endpoint must not inherit credentials provisioned for another service.
		v.APIKeyEnc, v.APISecretEnc = "", ""
		v.LatencyMs = 0
		v.LastTestedAt = nil
	}
	if key := strings.TrimSpace(in.APIKeyPlain); key != "" {
		enc, err := encryptSecret(v.ID+":key", key)
		if err != nil {
			return nil, err
		}
		v.APIKeyEnc = enc
	}
	if secret := strings.TrimSpace(in.APISecretPlain); secret != "" {
		enc, err := encryptSecret(v.ID+":secret", secret)
		if err != nil {
			return nil, err
		}
		v.APISecretEnc = enc
	}
	if err := r.persist(tx, &v); err != nil {
		return nil, err
	}
	v.mask()
	r.detail = gin.H{"summary": "保存外部服务配置", "enabled": v.Enabled}
	return v, nil
}

func resetExternal(tx *gorm.DB, r *mutation) (any, error) {
	var v externalConfig
	if err := locked(tx).First(&v, "id=?", r.id).Error; err != nil {
		return nil, err
	}
	var buf [32]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return nil, err
	}
	secret := "ext_sec_" + base64.RawURLEncoding.EncodeToString(buf[:])
	enc, err := encryptSecret(v.ID+":secret", secret)
	if err != nil {
		return nil, err
	}
	if err = tx.Model(&v).Update("api_secret_enc", enc).Error; err != nil {
		return nil, err
	}
	v.mask()
	r.detail = gin.H{"summary": "重置外部服务密钥"}
	return gin.H{"item": v, "oneTimeSecret": secret}, nil
}

func testExternal(tx *gorm.DB, r *mutation) (any, error) {
	return checkExternal(tx, r, probeExternal)
}
func checkExternal(tx *gorm.DB, r *mutation, probe func(context.Context, string) error) (any, error) {
	var v externalConfig
	q := tx.Where("id=?", r.id)
	if r.id == "mop_zhonganzaixian" {
		q = tx.Where("service_type=? AND code IN ?", "MSP 派单", []string{"mop_zhonganzaixian", "mop_online_service"}).Order("CASE WHEN code='mop_zhonganzaixian' THEN 0 ELSE 1 END")
	}
	if err := q.First(&v).Error; err != nil {
		return nil, err
	}
	r.id = v.ID
	start := time.Now()
	if err := probe(tx.Statement.Context, v.Endpoint); err != nil {
		return nil, err
	}
	now := time.Now()
	v.LatencyMs = max(1, now.Sub(start).Milliseconds())
	v.LastTestedAt = &now
	result := tx.Model(&v).Where("updated_at=?", v.UpdatedAt).Updates(map[string]any{"last_tested_at": now, "latency_ms": v.LatencyMs})
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected != 1 {
		return nil, bad("配置已更改，请重新测试")
	}
	v.mask()
	r.detail = gin.H{"summary": "测试外部服务", "latencyMs": v.LatencyMs}
	return gin.H{"item": v, "ok": true, "latencyMs": v.LatencyMs, "message": "服务地址可访问"}, nil
}
