package hrai

import (
	"errors"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/response"
)

type llmConfigRow struct {
	AllowPrivateNetwork     bool
	ID                      string
	Mode                    string
	ProviderName            string
	EndpointURL             string
	ModelName               string
	APIKeyEnc               string
	IncludeCompanyArticles  bool
	IncludeLiveBusinessData bool
	UpdatedAt               string
}

type llmConfigResponse struct {
	AllowPrivateNetwork     bool   `json:"allowPrivateNetwork"`
	Mode                    string `json:"mode"`
	ProviderName            string `json:"providerName"`
	EndpointURL             string `json:"endpointUrl"`
	ModelName               string `json:"modelName"`
	APIKey                  string `json:"apiKey"`
	APIKeyMasked            string `json:"apiKeyMasked"`
	HasAPIKey               bool   `json:"hasApiKey"`
	IncludeCompanyArticles  bool   `json:"includeCompanyArticles"`
	IncludeLiveBusinessData bool   `json:"includeLiveBusinessData"`
	UpdatedAt               string `json:"updatedAt"`
}

const defaultLLMModelName = "deepseek-chat"

func normalizeLLMModelName(v string) string {
	s := strings.TrimSpace(v)
	if s == "" || s == "deepseek-chat / qwen-max" {
		return defaultLLMModelName
	}
	return s
}

func defaultLLMConfigResponse() llmConfigResponse {
	return llmConfigResponse{
		Mode:                    "local_rag",
		ProviderName:            "企业内置知识库与实时数据引擎",
		EndpointURL:             "",
		ModelName:               defaultLLMModelName,
		APIKey:                  "",
		APIKeyMasked:            "",
		HasAPIKey:               false,
		IncludeCompanyArticles:  true,
		IncludeLiveBusinessData: true,
		UpdatedAt:               time.Now().Format("2006-01-02"),
	}
}

func (m module) getLLMConfig(c *gin.Context) {
	db := m.db(c)
	ensureAISchema(db)

	var row llmConfigRow
	err := db.Table("ai_llm_configs").Where("id=?", database.ContextTenant(db.Statement.Context)).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.OK(c, defaultLLMConfigResponse())
		return
	}
	if err != nil {
		result(c, nil, err)
		return
	}
	hasKey := strings.TrimSpace(row.APIKeyEnc) != ""
	masked := ""
	if hasKey {
		masked = maskedKey
	}
	upd := strings.TrimSpace(row.UpdatedAt)
	if upd == "" {
		upd = time.Now().Format("2006-01-02")
	}
	response.OK(c, llmConfigResponse{
		Mode:                    row.Mode,
		AllowPrivateNetwork:     row.AllowPrivateNetwork,
		ProviderName:            redact(row.ProviderName),
		EndpointURL:             safeEndpoint(row.EndpointURL),
		ModelName:               redact(normalizeLLMModelName(row.ModelName)),
		APIKey:                  masked,
		APIKeyMasked:            masked,
		HasAPIKey:               hasKey,
		IncludeCompanyArticles:  row.IncludeCompanyArticles,
		IncludeLiveBusinessData: row.IncludeLiveBusinessData,
		UpdatedAt:               upd,
	})
}

func safeEndpoint(s string) string {
	if s == "" {
		return ""
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return ""
	}
	u.User = nil
	u.Fragment = ""
	q := u.Query()
	for key := range q {
		switch strings.ToLower(key) {
		case "api-version", "version":
			continue
		default:
			q.Del(key)
		}
	}
	u.RawQuery = q.Encode()
	return redact(u.String())
}

func (m module) resetLLMConfig(c *gin.Context) {
	db := m.db(c)
	ensureAISchema(db)
	err := db.Exec("DELETE FROM ai_llm_configs WHERE id=?", database.ContextTenant(db.Statement.Context)).Error
	result(c, defaultLLMConfigResponse(), err)
}

func (m module) saveLLMConfig(c *gin.Context) {
	var in struct {
		Mode, ProviderName, EndpointURL, ModelName                           *string
		APIKey                                                               string
		ClearAPIKey                                                          bool
		IncludeCompanyArticles, IncludeLiveBusinessData, AllowPrivateNetwork *bool
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查模型配置格式")
		return
	}
	fields := map[string]any{"id": database.ContextTenant(c.Request.Context()), "updated_at": time.Now().Format(time.DateOnly)}
	if in.Mode != nil {
		mode := strings.TrimSpace(*in.Mode)
		if mode != "custom_api" && mode != "local_rag" {
			response.BadRequest(c, "不支持的推理模式")
			return
		}
		fields["mode"] = mode
	}
	key := strings.TrimSpace(in.APIKey)
	clean := func(v string) string {
		if key != "" && !isMaskedInput(key) {
			v = strings.ReplaceAll(v, key, maskedKey)
		}
		return redact(strings.TrimSpace(v))
	}
	if in.ProviderName != nil {
		provider := clean(*in.ProviderName)
		if provider == "" {
			provider = defaultLLMConfigResponse().ProviderName
		}
		fields["provider_name"] = provider
	}
	if in.ModelName != nil {
		fields["model_name"] = normalizeLLMModelName(clean(*in.ModelName))
	}
	db := m.db(c)
	ensureAISchema(db)
	allowPrivate := false
	if in.AllowPrivateNetwork != nil {
		allowPrivate = *in.AllowPrivateNetwork
		fields["allow_private_network"] = allowPrivate
	} else if in.EndpointURL != nil {
		var old llmConfigRow
		if err := db.Table("ai_llm_configs").Select("allow_private_network").Where("id=?", database.ContextTenant(db.Statement.Context)).Limit(1).Find(&old).Error; err != nil {
			result(c, nil, err)
			return
		}
		allowPrivate = old.AllowPrivateNetwork
	}
	if in.EndpointURL != nil {
		endpoint := clean(*in.EndpointURL)
		safe := safeEndpoint(endpoint)
		if endpoint != "" && (safe == "" || !allowedModelURL(endpoint, allowPrivate) || !allowedModelURL(safe, allowPrivate)) {
			response.BadRequest(c, "请检查模型接口地址")
			return
		}
		fields["endpoint_url"] = safe
	}
	if in.ClearAPIKey {
		fields["api_key_enc"] = ""
	} else if key != "" && !isMaskedInput(key) {
		if in.EndpointURL == nil || fields["endpoint_url"] == "" {
			response.BadRequest(c, "请同时填写模型接口地址")
			return
		}
		enc, err := m.sealSecret(key)
		if err != nil || m.modelKey(enc) == "" {
			response.ServerError(c, "密钥保管服务未配置")
			return
		}
		fields["api_key_enc"] = enc
	}
	if in.IncludeCompanyArticles != nil {
		fields["include_company_articles"] = *in.IncludeCompanyArticles
	}
	if in.IncludeLiveBusinessData != nil {
		fields["include_live_business_data"] = *in.IncludeLiveBusinessData
	}
	// POST 只初始化一次。PUT 仅更新显式字段，避免并发保存时恢复刚清除的密钥。
	onConflict := clause.OnConflict{Columns: []clause.Column{{Name: "id"}}}
	if c.Request.Method == "POST" {
		onConflict.DoNothing = true
	} else {
		cols := make([]string, 0, len(fields))
		for name := range fields {
			if name != "id" {
				cols = append(cols, name)
			}
		}
		sort.Strings(cols)
		onConflict.DoUpdates = clause.AssignmentColumns(cols)
		// 更换接口时不能把原服务的凭据交给新地址。与地址更新放在同一条 SQL，兼容部分更新。
		if _, explicitKey := fields["api_key_enc"]; in.EndpointURL != nil && !explicitKey {
			onConflict.DoUpdates = append(onConflict.DoUpdates, clause.Assignment{Column: clause.Column{Name: "api_key_enc"},
				Value: gorm.Expr("CASE WHEN ai_llm_configs.endpoint_url=excluded.endpoint_url THEN ai_llm_configs.api_key_enc ELSE '' END")})
		}
	}
	res := db.Table("ai_llm_configs").Clauses(onConflict).Create(&fields)
	if res.Error != nil {
		result(c, nil, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		result(c, nil, errConflict)
		return
	}
	m.getLLMConfig(c)
}
