package hrai

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m module) saveAgent(c *gin.Context) {
	var in struct {
		ID             string   `json:"id"`
		Kind           string   `json:"kind"`
		Name           string   `json:"name"`
		DeptID         *string  `json:"deptId"`
		Department     string   `json:"department"`
		Tagline        string   `json:"tagline"`
		Icon           string   `json:"icon"`
		Accent         string   `json:"accent"`
		Prompt         *string  `json:"prompt"`
		SystemPrompt   *string  `json:"systemPrompt"`
		WelcomeMessage string   `json:"welcomeMessage"`
		QuickPrompts   []string `json:"quickPrompts"`
		Enabled        *bool    `json:"enabled"`
		APIKey         string   `json:"apiKey"`
	}
	if c.ShouldBindJSON(&in) != nil || (strings.TrimSpace(in.Name) == "" && (c.Request.Method == http.MethodPost || in.DeptID == nil && in.Prompt == nil && in.SystemPrompt == nil)) {
		response.BadRequest(c, "请填写智能体名称")
		return
	}
	if id := c.Param("id"); id != "" {
		in.ID = id
	}
	prompt := ""
	if in.SystemPrompt != nil {
		prompt = strings.TrimSpace(*in.SystemPrompt)
	}
	if prompt == "" && in.Prompt != nil {
		prompt = strings.TrimSpace(*in.Prompt)
	}
	rawKey := strings.TrimSpace(in.APIKey)
	hasPlainKey := rawKey != "" && !isMaskedInput(rawKey)
	if hasPlainKey {
		in.Name = strings.ReplaceAll(in.Name, rawKey, maskedKey)
		prompt = strings.ReplaceAll(prompt, rawKey, maskedKey)
		for _, v := range []*string{&in.Kind, &in.Department, &in.Tagline, &in.Icon, &in.Accent, &in.WelcomeMessage} {
			*v = strings.ReplaceAll(*v, rawKey, maskedKey)
		}
		for i := range in.QuickPrompts {
			in.QuickPrompts[i] = strings.ReplaceAll(in.QuickPrompts[i], rawKey, maskedKey)
		}
		if strings.Contains(in.ID, rawKey) || (in.DeptID != nil && strings.Contains(*in.DeptID, rawKey)) {
			response.BadRequest(c, "请检查部门")
			return
		}
	}

	db := m.db(c)
	ensureAISchema(db)

	fields := map[string]any{}
	if name := strings.TrimSpace(in.Name); name != "" {
		fields["name"] = redact(name)
	}
	if in.Prompt != nil || in.SystemPrompt != nil {
		fields["prompt"] = redact(prompt)
	}
	// 未提供部门或启停状态时保留原限制；显式空字符串才表示解除部门限定。
	if in.DeptID != nil {
		fields["dept_id"] = strings.TrimSpace(*in.DeptID)
	}
	if in.Enabled != nil {
		fields["enabled"] = *in.Enabled
	}
	if db.Migrator().HasColumn("ai_agent_profiles", "welcome_message") {
		kind := strings.TrimSpace(in.Kind)
		if kind == "" {
			if in.ID == "agent-personal" {
				kind = "personal"
			} else {
				kind = "department"
			}
		}
		if c.Request.Method == http.MethodPost || in.Kind != "" {
			fields["kind"] = kind
		}
		if strings.TrimSpace(in.Department) != "" {
			fields["department"] = redact(strings.TrimSpace(in.Department))
		}
		if strings.TrimSpace(in.Tagline) != "" {
			fields["tagline"] = redact(strings.TrimSpace(in.Tagline))
		}
		if strings.TrimSpace(in.Icon) != "" {
			fields["icon"] = strings.TrimSpace(in.Icon)
		}
		if strings.TrimSpace(in.Accent) != "" {
			fields["accent"] = strings.TrimSpace(in.Accent)
		}
		if strings.TrimSpace(in.WelcomeMessage) != "" {
			fields["welcome_message"] = redact(strings.TrimSpace(in.WelcomeMessage))
		}
		if in.QuickPrompts != nil {
			clean := make([]string, 0, len(in.QuickPrompts))
			for _, p := range in.QuickPrompts {
				if s := redact(strings.TrimSpace(p)); s != "" {
					clean = append(clean, s)
				}
			}
			rawQP, _ := json.Marshal(clean)
			fields["quick_prompts_json"] = string(rawQP)
		}
	}

	if hasPlainKey {
		enc, err := m.sealSecret(rawKey)
		if err != nil {
			response.ServerError(c, "密钥保管服务未配置")
			return
		}
		fields["api_key_enc"] = enc
	}

	tbl := db.Table("ai_agent_profiles")
	var err error
	if c.Request.Method == http.MethodPost {
		targetID := strings.TrimSpace(in.ID)
		if targetID == "" || !strings.HasPrefix(targetID, "agent-") {
			targetID = "agent-" + uuid.NewString()
		} else {
			var exists int64
			_ = db.Table("ai_agent_profiles").Where("id=?", targetID).Count(&exists).Error
			if exists > 0 {
				targetID = "agent-" + uuid.NewString()
			}
		}
		in.ID = targetID
		fields["id"] = in.ID
		err = tbl.Create(&fields).Error
	} else {
		if in.ID == "" {
			response.BadRequest(c, "请选择智能体")
			return
		}
		err = changed(tbl.Where("id=?", in.ID).Updates(fields))
	}
	if err != nil {
		result(c, nil, err)
		return
	}

	u := shared.CurrentUser(c)
	rows, loadErr := m.loadAgentRows(db, u)
	if loadErr == nil {
		kbByAgent, _ := m.loadKnowledgeByAgent(db, u, in.ID)
		for _, r := range rows {
			if r.ID == in.ID {
				resp := buildAgentResponse(r, kbByAgent[in.ID], u.IsAdmin, defaultsForRows(db, []agentDBRow{r}))
				if hasPlainKey || resp.APIKey != "" {
					resp.APIKey = maskedKey
				}
				response.OK(c, resp)
				return
			}
		}
	}
	response.OK(c, gin.H{"id": redact(in.ID), "apiKey": maskedKey})
}

func (m module) deleteAgent(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "请指定智能体")
		return
	}
	if _, isBuiltIn := builtInAgentsCatalog[id]; isBuiltIn {
		response.BadRequest(c, "内置智能体不可删除，可选择停用")
		return
	}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if e := tx.Table("ai_knowledge_entries").Where("agent_id=?", id).Delete(&map[string]any{}).Error; e != nil {
			return e
		}
		return changed(tx.Table("ai_agent_profiles").Where("id=?", id).Delete(&map[string]any{}))
	})
	result(c, gin.H{"id": id, "deleted": true}, err)
}
