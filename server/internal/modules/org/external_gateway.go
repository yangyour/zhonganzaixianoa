package org

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net"
	"net/http"
	"os"

	"gorm.io/gorm"
)

var errGateway = errors.New("请核对外部服务配置")

// ExternalGateway 仅供服务端适配器使用。空配置表示未登记该类别，可沿用原有环境变量。
type ExternalGateway struct {
	Endpoint string
	AuthType string
	Key      string `json:"-"`
	Secret   string `json:"-"`
}

func LoadExternalGateway(db *gorm.DB, kind string) (*ExternalGateway, error) {
	if db == nil {
		return nil, nil
	}
	// 旧库和隔离测试可能尚未应用 026。只读当前 schema，不能落到 search_path 的其他业务库。
	var exists bool
	if db.Dialector.Name() == "postgres" {
		if err := db.Raw("SELECT to_regclass(quote_ident(current_schema()) || '.sys_external_configs') IS NOT NULL").Row().Scan(&exists); err != nil {
			return nil, errGateway
		}
	} else {
		exists = db.Migrator().HasTable(&externalConfig{})
	}
	if !exists {
		return nil, nil
	}
	var rows []externalConfig
	if db.Where("service_type = ?", kind).Order("enabled DESC").Limit(2).Find(&rows).Error != nil {
		return nil, errGateway
	}
	if len(rows) == 0 {
		return nil, nil
	}
	v := rows[0]
	// 禁用、配置冲突、凭据损坏都停止调用，不串用其他服务或环境密钥。
	if !v.Enabled || len(rows) > 1 && rows[1].Enabled {
		return nil, errGateway
	}
	if _, err := externalURL(v.Endpoint); err != nil {
		return nil, errGateway
	}
	switch v.AuthType {
	case "API Key", "内网令牌", "HMAC-SHA256":
	default:
		return nil, errGateway
	}
	key, err := openExternal(v.ID+":key", v.APIKeyEnc)
	if err != nil {
		return nil, errGateway
	}
	secret, err := openExternal(v.ID+":secret", v.APISecretEnc)
	if err != nil {
		return nil, errGateway
	}
	return &ExternalGateway{Endpoint: v.Endpoint, AuthType: v.AuthType, Key: key, Secret: secret}, nil
}

// 与 encryptSecret 的版本及字段绑定一致。错误时不返回密文或底层错误。
func openExternal(id, encoded string) (string, error) {
	if encoded == "" {
		return "", nil
	}
	key := os.Getenv("OA_OAUTH_KEY")
	if key == "" {
		key = os.Getenv("JWT_SECRET")
	}
	if key == "" {
		return "", errGateway
	}
	digest := sha256.Sum256([]byte("zhonganoa/oauth-client/v1\x00" + key))
	block, err := aes.NewCipher(digest[:])
	if err != nil {
		return "", errGateway
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return "", errGateway
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) < aead.NonceSize()+aead.Overhead() {
		return "", errGateway
	}
	plain, err := aead.Open(nil, data[:aead.NonceSize()], data[aead.NonceSize():], []byte(id))
	if err != nil {
		return "", errGateway
	}
	return string(plain), nil
}

// ExternalTransport 用与管理后台探测相同的限制发送实际请求，禁止代理和二次 DNS 解析。
type ExternalTransport struct{}

func (ExternalTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	u, err := externalURL(req.URL.String())
	if err != nil {
		return nil, err
	}
	target, err := publicTarget(req.Context(), u.Hostname(), 443, net.DefaultResolver.LookupNetIP)
	if err != nil {
		return nil, err
	}
	tr := &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, target)
	}}
	return tr.RoundTrip(req)
}
