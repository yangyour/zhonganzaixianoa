package org

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type sysConfig struct {
	ID          string    `json:"id"`
	ConfigKey   string    `json:"configKey" gorm:"uniqueIndex"`
	ConfigName  string    `json:"configName"`
	ConfigGroup string    `json:"configGroup"`
	ConfigValue string    `json:"configValue"`
	ValueType   string    `json:"valueType"`
	IsBuiltin   bool      `json:"isBuiltin" gorm:"<-:create"`
	Remark      string    `json:"remark"`
	UpdatedBy   string    `json:"updatedBy"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

func (sysConfig) TableName() string { return "sys_configs" }

func (m *Module) registerConfigs(admin *gin.RouterGroup) {
	admin.GET("/configs", m.read(listConfigs))
	admin.POST("/configs", m.write("configs", "create", saveConfig))
	admin.PUT("/configs/:id", m.write("configs", "update", saveConfig))
	admin.DELETE("/configs/:id", m.write("configs", "delete", saveConfig))
}

func listConfigs(db *gorm.DB, c *gin.Context) (any, error) {
	if group := strings.TrimSpace(c.Query("group")); group != "" && group != "ALL" {
		db = db.Where("config_group = ?", group)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		// Match the page's literal substring search, including underscores in keys.
		escaped := strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(strings.ToLower(kw))
		term := "%" + escaped + "%"
		db = db.Where(`LOWER(config_name) LIKE ? ESCAPE '!' OR LOWER(config_key) LIKE ? ESCAPE '!'
            OR LOWER(config_group) LIKE ? ESCAPE '!' OR LOWER(config_value) LIKE ? ESCAPE '!'
            OR LOWER(remark) LIKE ? ESCAPE '!'`, term, term, term, term, term)
	}
	var rows []sysConfig
	err := db.Order("config_group, config_key").Find(&rows).Error
	return rows, err
}

func (v *sysConfig) apply(r *mutation) error {
	var fields map[string]json.RawMessage
	if err := r.decode(&fields); err != nil {
		return err
	}
	if r.create && fields["configValue"] == nil {
		return bad("请填写参数值")
	}
	key := v.ConfigKey
	changed := false
	for name, dest := range map[string]*string{
		"configKey": &v.ConfigKey, "configName": &v.ConfigName, "configGroup": &v.ConfigGroup,
		"configValue": &v.ConfigValue, "valueType": &v.ValueType, "remark": &v.Remark,
	} {
		if raw, ok := fields[name]; ok {
			if string(raw) == "null" || json.Unmarshal(raw, dest) != nil || strings.ContainsRune(*dest, 0) {
				return bad("参数格式有误")
			}
			*dest = strings.TrimSpace(*dest)
			changed = true
		}
	}
	if !changed {
		return bad("请填写要修改的参数")
	}
	if v.IsBuiltin && v.ConfigKey != key {
		return bad("内置参数键名不可修改")
	}
	if v.ConfigKey == "" || v.ConfigName == "" || v.ConfigGroup == "" {
		return bad("请填写参数键名、名称和分组")
	}
	if v.IsBuiltin {
		switch v.ConfigKey {
		case "security.session.timeout_minutes":
			n, err := strconv.Atoi(v.ConfigValue)
			if err != nil || n < 1 || n > 480 || v.ValueType != "number" {
				return bad("会话时长须为 1 至 480 分钟的整数")
			}
		case "security.watermark.enabled":
			if v.ValueType != "boolean" {
				return bad("暗水印须为布尔值")
			}
		}
	}
	switch v.ValueType {
	case "string":
	case "number":
		var number float64
		if v.ConfigValue == "null" || json.Unmarshal([]byte(v.ConfigValue), &number) != nil {
			return bad("请填写有效数字")
		}
	case "boolean":
		if v.ConfigValue != "true" && v.ConfigValue != "false" {
			return bad("布尔值只能为 true 或 false")
		}
	case "json":
		if !json.Valid([]byte(v.ConfigValue)) {
			return bad("JSON 格式有误")
		}
	default:
		return bad("参数类型无效")
	}
	return nil
}

// Values and free-form remarks may contain credentials. Keep them out of the audit log.
func (v sysConfig) auditFields() map[string]any {
	return map[string]any{"configKey": v.ConfigKey, "configName": v.ConfigName,
		"configGroup": v.ConfigGroup, "valueType": v.ValueType, "isBuiltin": v.IsBuiltin}
}

func saveConfig(tx *gorm.DB, r *mutation) (any, error) {
	v := sysConfig{ValueType: "string"}
	r.detail = map[string]any{}
	if !r.create {
		if err := locked(tx).First(&v, "id = ?", r.id).Error; err != nil {
			return nil, err
		}
		r.detail["beforeData"] = v.auditFields()
	}
	if r.remove {
		if v.IsBuiltin {
			return nil, bad("内置参数禁止删除")
		}
		r.detail["summary"] = "删除参数 " + v.ConfigKey
		return nil, tx.Delete(&v).Error
	}
	if err := v.apply(r); err != nil {
		return nil, err
	}
	v.ID, v.UpdatedBy = r.id, r.actorID
	r.detail["summary"] = "保存参数 " + v.ConfigKey
	r.detail["afterData"] = v.auditFields()
	if err := r.persist(tx, &v); err != nil {
		return nil, err
	}
	if v.IsBuiltin {
		switch v.ConfigKey {
		case "security.watermark.enabled":
			return &v, tx.Model(&Settings{}).Where("id=1").Update("watermark_enabled", v.ConfigValue == "true").Error
		case "security.session.timeout_minutes":
			minutes, _ := strconv.Atoi(v.ConfigValue)
			return &v, tx.Exec(`UPDATE sys_settings SET general = jsonb_set(general,'{security}',
                COALESCE(general->'security','{}'::jsonb) || jsonb_build_object('sessionTimeoutMinutes',?::int)) WHERE id=1`, minutes).Error
		}
	}
	return &v, nil
}
