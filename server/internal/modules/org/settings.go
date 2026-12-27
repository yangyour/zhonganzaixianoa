package org

import (
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"
)

// 只公开前端配置协议中的标量。旧版 general JSON 中的任意扩展和密文均不下发。
var settingFields = map[string][]string{
	"orgSync":  {"mode", "corpName", "corpId", "callbackUrl", "syncEnabled", "lastSyncAt"},
	"security": {"watermarkEnabled", "sessionTimeoutMinutes", "passwordMinLength", "loginLockThreshold"},
	"storage":  {"protocol", "endpoint", "bucket", "useSSL", "maxFileSizeMb"},
	"preview":  {"enabled", "serviceUrl", "watermarkOnPreview"},
	"mail":     {"smtpHost", "smtpPort", "useSsl", "sender"},
	"notify":   {"dingtalk", "wecom", "email", "sms", "smsUrge", "inApp"},
}

var settingSecrets = map[string][]string{
	"orgSync": {"appSecret"},
	"storage": {"accessKey", "secretKey"},
	"mail":    {"authSecret"},
}

func publicSetting(key string, v any) bool {
	switch val := v.(type) {
	case bool, float64:
		return true
	case string:
		switch key {
		case "callbackUrl", "endpoint", "serviceUrl", "smtpHost":
			if !strings.Contains(val, "://") {
				val = "//" + val
			}
			u, err := url.Parse(val)
			return err == nil && u.User == nil && u.RawQuery == "" && u.Fragment == ""
		}
		return true
	}
	return false
}

func (s Settings) publicSettings() map[string]any {
	out := map[string]any{}
	for section, keys := range settingFields {
		stored, _ := s.General[section].(map[string]any)
		sub := map[string]any{}
		for _, key := range keys {
			if v, ok := stored[key]; ok && publicSetting(key, v) {
				sub[key] = v
			}
		}
		for _, key := range settingSecrets[section] {
			sub[key+"Masked"] = ""
			if enc, _ := stored[key+"Enc"].(string); enc != "" {
				sub[key+"Masked"] = "****"
			}
		}
		out[section] = sub
	}
	return out
}

func (s *Settings) mergeSettings(raw map[string]any) error {
	if _, ok := raw["general"]; ok {
		return bad("请按设置分组提交")
	}
	if s.General == nil {
		s.General = map[string]any{}
	}
	for section, keys := range settingFields {
		input, ok := raw[section]
		if !ok {
			continue
		}
		fields, ok := input.(map[string]any)
		if !ok {
			return bad("设置格式有误")
		}
		stored, _ := s.General[section].(map[string]any)
		if stored == nil {
			stored = map[string]any{}
		}
		for key, val := range fields {
			switch {
			case slices.Contains(keys, key):
				if !publicSetting(key, val) {
					return bad("请检查设置内容，地址中不能包含凭据或参数")
				}
				if key == "passwordMinLength" && val != float64(8) && val != float64(10) && val != float64(12) {
					return bad("密码最小长度须为 8、10 或 12 位")
				}
				if key == "loginLockThreshold" && val != float64(3) && val != float64(5) && val != float64(10) {
					return bad("错误锁定阈值须为 3、5 或 10 次")
				}
				stored[key] = val
			case strings.HasSuffix(key, "Masked") && slices.Contains(settingSecrets[section], strings.TrimSuffix(key, "Masked")):
				// 回传的掩码不能覆盖已有密钥。
			case strings.HasSuffix(key, "Plain") && slices.Contains(settingSecrets[section], strings.TrimSuffix(key, "Plain")):
				plain, ok := val.(string)
				if !ok {
					return bad("密钥格式有误")
				}
				if strings.TrimSpace(plain) == "" || plain == "****" {
					continue
				}
				name := strings.TrimSuffix(key, "Plain")
				enc, err := encryptSecret("settings:"+section+":"+name, plain)
				if err != nil {
					return err
				}
				stored[name+"Enc"] = enc
			default:
				return bad("设置项无效")
			}
		}
		s.General[section] = stored
	}
	return nil
}

// 仅使用后台已保存的策略，未配置时保留原有登录行为。
type LoginPolicy struct {
	PasswordMinLength  int
	LoginLockThreshold int
}

func ReadLoginPolicy(db *gorm.DB) (LoginPolicy, error) {
	var p LoginPolicy
	var raw string
	if err := db.Raw("SELECT CASE WHEN jsonb_typeof(general->'security')='object' THEN (general->'security')::text ELSE '{}' END FROM sys_settings WHERE id=1").Row().Scan(&raw); err != nil {
		return p, err
	}
	var fields map[string]any
	if err := json.Unmarshal([]byte(raw), &fields); err != nil {
		return p, err
	}
	// 旧数据可能含空串或其他无效值，只接受现行后台选项。
	if n, _ := fields["loginLockThreshold"].(float64); n == 3 || n == 5 || n == 10 {
		p.LoginLockThreshold = int(n)
	}
	if n, _ := fields["passwordMinLength"].(float64); n == 8 || n == 10 || n == 12 {
		p.PasswordMinLength = int(n)
	}
	return p, nil
}

func validatePassword(db *gorm.DB, password string) error {
	policy, err := ReadLoginPolicy(db)
	if err != nil {
		return err
	}
	return policy.ValidatePassword(password)
}

func (policy LoginPolicy) ValidatePassword(password string) error {
	if utf8.RuneCountInString(strings.TrimSpace(password)) < policy.PasswordMinLength {
		return bad(fmt.Sprintf("密码至少 %d 位", policy.PasswordMinLength))
	}
	return nil
}
