package hrai

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"zhonganoa-server/internal/shared"
)

func ensureAISchema(db *gorm.DB) {
	if db == nil {
		return
	}
	if !db.Migrator().HasTable("ai_llm_configs") {
		_ = db.Exec(`CREATE TABLE IF NOT EXISTS ai_llm_configs (
			id text PRIMARY KEY,
			mode text NOT NULL DEFAULT 'local_rag',
			provider_name text NOT NULL DEFAULT '企业内置知识库与实时数据引擎',
			endpoint_url text NOT NULL DEFAULT '',
			model_name text NOT NULL DEFAULT 'deepseek-chat',
			api_key_enc text NOT NULL DEFAULT '',
			allow_private_network boolean NOT NULL DEFAULT false,
 include_company_articles boolean NOT NULL DEFAULT true,
			include_live_business_data boolean NOT NULL DEFAULT true,
			updated_at text NOT NULL DEFAULT ''
		)`).Error
	}
	if !db.Migrator().HasColumn("ai_llm_configs", "allow_private_network") {
		_ = db.Exec("ALTER TABLE ai_llm_configs ADD COLUMN allow_private_network boolean NOT NULL DEFAULT false").Error
	}
	if db.Migrator().HasTable("ai_agent_profiles") {
		agentCols := []struct{ name, def string }{
			{"kind", "''"},
			{"department", "''"},
			{"tagline", "''"},
			{"icon", "''"},
			{"accent", "''"},
			{"welcome_message", "''"},
			{"quick_prompts_json", "'[]'"},
			{"deleted_default_kbs_json", "'[]'"},
		}
		for _, col := range agentCols {
			if !db.Migrator().HasColumn("ai_agent_profiles", col.name) {
				_ = db.Exec(fmt.Sprintf("ALTER TABLE ai_agent_profiles ADD COLUMN %s text NOT NULL DEFAULT %s", col.name, col.def)).Error
			}
		}
	}
	if db.Migrator().HasTable("ai_knowledge_entries") {
		kbCols := []struct{ name, def string }{
			{"category", "'制度问答'"},
			{"keywords_json", "'[]'"},
			{"updated_at", "''"},
		}
		for _, col := range kbCols {
			if !db.Migrator().HasColumn("ai_knowledge_entries", col.name) {
				_ = db.Exec(fmt.Sprintf("ALTER TABLE ai_knowledge_entries ADD COLUMN %s text NOT NULL DEFAULT %s", col.name, col.def)).Error
			}
		}
	}
}

func agentScope(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Table("ai_agent_profiles")
	if u.TenantID != "" {
		q = q.Where("tenant_id=?", u.TenantID)
	}
	if !u.IsAdmin {
		q = q.Where("enabled = ? AND (dept_id='' OR dept_id=?)", true, u.DeptID)
	}
	return q
}

type agentDBRow struct {
	ID                    string
	Name                  string
	DeptID                string
	Prompt                string
	Enabled               bool
	APIKey                string
	Kind                  string
	Department            string
	Tagline               string
	Icon                  string
	Accent                string
	WelcomeMessage        string
	QuickPromptsJSON      string
	DeletedDefaultKBsJSON string `gorm:"column:deleted_default_kbs_json"`
}

type knowledgeDBRow struct {
	ID           string
	AgentID      string
	Title        string
	Content      string
	Visibility   string
	Category     string
	KeywordsJSON string
	UpdatedAt    string
	CreatedAt    string
}

func parseStringSlice(raw string) []string {
	var out []string
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &out)
	}
	if out == nil {
		return []string{}
	}
	return out
}

func buildAgentResponse(row agentDBRow, dbKBs []knowledgeItem, isAdmin bool, defaults map[string]bool) agentResponse {
	meta, isBuiltIn := builtInAgentsCatalog[row.ID]

	kind := strings.TrimSpace(row.Kind)
	if kind == "" {
		if isBuiltIn {
			kind = meta.Kind
		} else if row.ID == "agent-personal" {
			kind = "personal"
		} else {
			kind = "department"
		}
	}
	department := strings.TrimSpace(row.Department)
	if department == "" {
		if isBuiltIn {
			department = meta.Department
		} else if kind == "personal" {
			department = "个人专属"
		} else {
			department = "综合业务部门"
		}
	}
	tagline := strings.TrimSpace(row.Tagline)
	if tagline == "" {
		if isBuiltIn {
			tagline = meta.Tagline
		} else {
			tagline = "解答本部门制度规范与日常业务流程"
		}
	}
	icon := strings.TrimSpace(row.Icon)
	if icon == "" {
		if isBuiltIn {
			icon = meta.Icon
		} else {
			icon = "Bot"
		}
	}
	accent := strings.TrimSpace(row.Accent)
	if accent == "" {
		if isBuiltIn {
			accent = meta.Accent
		} else {
			accent = "brand"
		}
	}
	prompt := strings.TrimSpace(row.Prompt)
	if prompt == "" && isBuiltIn {
		prompt = meta.SystemPrompt
	}
	prompt = redact(prompt)
	if !isAdmin {
		prompt = ""
	}
	welcome := strings.TrimSpace(row.WelcomeMessage)
	if welcome == "" {
		if isBuiltIn {
			welcome = meta.WelcomeMessage
		} else {
			welcome = "您好，我可以为您解答本部门常用流程与管理规范。"
		}
	}
	quickPrompts := parseStringSlice(row.QuickPromptsJSON)
	if len(quickPrompts) == 0 && isBuiltIn && len(meta.QuickPrompts) > 0 {
		quickPrompts = append([]string{}, meta.QuickPrompts...)
	}
	if len(quickPrompts) == 0 {
		quickPrompts = []string{"本部门日常审批流程怎么走？", "有哪些常见业务规范需要注意？"}
	}

	items := make([]knowledgeItem, 0, len(dbKBs)+len(meta.KnowledgeItems))
	items = append(items, dbKBs...)
	if isBuiltIn {
		for _, defKB := range meta.KnowledgeItems {
			if !defaults[defKB.ID] {
				continue
			}
			cp := defKB
			cp.Keywords = append([]string{}, defKB.Keywords...)
			if len(defKB.Highlights) > 0 {
				cp.Highlights = append([]highlightItem{}, defKB.Highlights...)
			}
			items = append(items, cp)
		}
	}

	return agentResponse{
		ID:             row.ID,
		Kind:           kind,
		Name:           redact(row.Name),
		DeptID:         row.DeptID,
		Department:     redact(department),
		Tagline:        redact(tagline),
		Icon:           icon,
		Accent:         accent,
		Enabled:        row.Enabled,
		BuiltIn:        isBuiltIn,
		Prompt:         prompt,
		SystemPrompt:   prompt,
		WelcomeMessage: redact(welcome),
		QuickPrompts:   quickPrompts,
		KnowledgeItems: items,
		APIKey:         row.APIKey,
	}
}

func (m module) loadAgentRows(db *gorm.DB, u *shared.AuthUser) ([]agentDBRow, error) {
	hasExtended := db.Migrator().HasColumn("ai_agent_profiles", "welcome_message")
	selectCols := "id,name,dept_id,prompt,enabled,CASE WHEN api_key_enc<>'' THEN 'sk-****' ELSE '' END AS api_key"
	if hasExtended {
		selectCols += ",kind,department,tagline,icon,accent,welcome_message,quick_prompts_json,deleted_default_kbs_json"
	}
	var rows []agentDBRow
	err := agentScope(db, u).Select(selectCols).Order("id").Find(&rows).Error
	return rows, err
}

func (m module) loadKnowledgeByAgent(db *gorm.DB, u *shared.AuthUser, agentID string) (map[string][]knowledgeItem, error) {
	byAgent := map[string][]knowledgeItem{}
	if !db.Migrator().HasTable("ai_knowledge_entries") {
		return byAgent, nil
	}
	hasExt := db.Migrator().HasColumn("ai_knowledge_entries", "category")
	selectCols := "id,agent_id,title,content,visibility"
	if hasExt {
		selectCols += ",category,keywords_json,updated_at"
	}
	var rows []knowledgeDBRow
	q := knowledgeScope(db, u, agentID).Select(selectCols).Order("created_at DESC,id")
	if err := q.Find(&rows).Error; err != nil {
		return nil, err
	}
	today := time.Now().Format("2006-01-02")
	for _, r := range rows {
		title := redact(r.Title)
		content := redact(r.Content)
		if !u.IsAdmin && restrictedReason(db, u, title+" "+content) != "" {
			continue
		}
		cat := redact(strings.TrimSpace(r.Category))
		if cat == "" {
			cat = "制度问答"
		}
		kws := parseStringSlice(r.KeywordsJSON)
		for i := range kws {
			kws[i] = redact(kws[i])
		}
		if !u.IsAdmin && restrictedReason(db, u, cat+" "+strings.Join(kws, " ")) != "" {
			continue
		}
		upd := strings.TrimSpace(r.UpdatedAt)
		if upd == "" {
			upd = today
		}
		item := knowledgeItem{
			ID:         r.ID,
			AgentID:    r.AgentID,
			Category:   cat,
			Title:      title,
			Keywords:   kws,
			Answer:     content,
			Content:    content,
			Visibility: r.Visibility,
			UpdatedAt:  upd,
		}
		byAgent[r.AgentID] = append(byAgent[r.AgentID], item)
	}
	return byAgent, nil
}

func (m module) agents(c *gin.Context) {
	u := shared.CurrentUser(c)
	db := m.db(c)
	ensureAISchema(db)

	rows, err := m.loadAgentRows(db, u)
	if err != nil {
		result(c, nil, err)
		return
	}
	kbByAgent, err := m.loadKnowledgeByAgent(db, u, "")
	if err != nil {
		result(c, nil, err)
		return
	}

	defaults := defaultsForRows(db, rows)
	out := make([]agentResponse, 0, len(rows))
	for _, row := range rows {
		out = append(out, buildAgentResponse(row, kbByAgent[row.ID], u.IsAdmin, defaults))
	}
	sort.SliceStable(out, func(i, j int) bool {
		mi, oki := builtInAgentsCatalog[out[i].ID]
		mj, okj := builtInAgentsCatalog[out[j].ID]
		if oki && okj {
			return mi.Order < mj.Order
		}
		if oki != okj {
			return oki
		}
		return out[i].ID < out[j].ID
	})
	result(c, out, nil)
}
