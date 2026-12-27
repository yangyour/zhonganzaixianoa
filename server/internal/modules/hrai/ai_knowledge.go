package hrai

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type entry struct {
	SourceType string `json:"sourceType,omitempty"`
	UpdatedAt  string `json:"updatedAt,omitempty"`
	ID         string `json:"id"`
	AgentID    string `json:"agentId"`
	Title      string `json:"title"`
	Content    string `json:"content"`
	Answer     string `json:"answer,omitempty"`
	Category   string `json:"category,omitempty"`
	Visibility string `json:"visibility"`
}

func knowledgeScope(db *gorm.DB, u *shared.AuthUser, agentID string) *gorm.DB {
	allowed := agentScope(db, u).Select("id").Where("enabled = ?", true)
	q := db.Table("ai_knowledge_entries").Where("agent_id IN (?)", allowed).
		Where("(owner_id=? OR visibility='public' OR (visibility='department' AND dept_id<>'' AND dept_id=?))", u.ID, u.DeptID)
	if u.TenantID != "" {
		q = q.Where("tenant_id=?", u.TenantID)
	}
	if agentID != "" {
		q = q.Where("agent_id=?", agentID)
	}
	return q
}

func snippets(q *gorm.DB) ([]entry, error) {
	var items []entry
	err := q.Select("id,agent_id,title,content,visibility").Limit(20).Find(&items).Error
	for i, v := range items {
		items[i].Title = redact(v.Title)
		items[i].Content = redact(v.Content)
		items[i].Answer = items[i].Content
	}
	return items, err
}

func (m module) knowledge(c *gin.Context) {
	db := m.db(c)
	ensureAISchema(db)
	u := shared.CurrentUser(c)
	rows, err := snippets(knowledgeScope(db, u, c.Query("agentId")).Order("created_at DESC,id"))
	rows = slices.DeleteFunc(rows, func(v entry) bool { return restrictedReason(db, u, v.Title+" "+v.Content) != "" })
	result(c, rows, err)
}

func (m module) addKnowledge(c *gin.Context) {
	var in struct {
		ID         string   `json:"id"`
		AgentID    string   `json:"agentId"`
		Category   string   `json:"category"`
		Title      string   `json:"title"`
		Content    string   `json:"content"`
		Answer     string   `json:"answer"`
		Keywords   []string `json:"keywords"`
		Visibility string   `json:"visibility"`
		UpdatedAt  string   `json:"updatedAt"`
	}
	in.Visibility = "private"
	in.AgentID = "agent-personal"
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查标题和正文")
		return
	}
	body := strings.TrimSpace(in.Content)
	if body == "" {
		body = strings.TrimSpace(in.Answer)
	}
	title := strings.TrimSpace(in.Title)
	if title == "" || body == "" || len(body) > 64000 {
		response.BadRequest(c, "请检查标题和正文")
		return
	}
	if strings.TrimSpace(in.AgentID) == "" {
		in.AgentID = "agent-personal"
	}
	u := shared.CurrentUser(c)
	if !slices.Contains([]string{"public", "private", "department"}, in.Visibility) {
		result(c, nil, errInvalid)
		return
	}
	if in.Visibility != "private" && !u.IsAdmin {
		response.Forbidden(c, "无权发布共享知识")
		return
	}
	db := m.db(c)
	ensureAISchema(db)

	var target agentDBRow
	if err := agentScope(db, u).Select("dept_id").Where("id=? AND enabled=?", in.AgentID, true).Take(&target).Error; err != nil {
		response.Forbidden(c, "智能体不可用")
		return
	}

	deptID := u.DeptID
	if in.Visibility == "department" {
		if target.DeptID != "" {
			deptID = target.DeptID
		}
		if deptID == "" {
			response.Forbidden(c, "请选择所属部门")
			return
		}
	}
	id := strings.TrimSpace(in.ID)
	if id == "" {
		id = uuid.NewString()
	} else {
		var exists int64
		_ = db.Table("ai_knowledge_entries").Where("id=?", id).Count(&exists).Error
		if exists > 0 {
			id = uuid.NewString()
		}
	}
	title, body = redact(title), redact(body)
	category := strings.TrimSpace(in.Category)
	if category == "" {
		category = "制度问答"
	}
	kws := in.Keywords
	if kws == nil {
		kws = []string{}
	}
	for i := range kws {
		kws[i] = redact(kws[i])
	}
	rawKws, _ := json.Marshal(kws)
	updatedAt := strings.TrimSpace(in.UpdatedAt)
	if updatedAt == "" {
		updatedAt = time.Now().Format("2006-01-02")
	}

	fields := map[string]any{
		"id":         id,
		"agent_id":   in.AgentID,
		"title":      title,
		"content":    body,
		"visibility": in.Visibility,
		"owner_id":   u.ID,
		"dept_id":    deptID,
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "category") {
		fields["category"] = redact(category)
		fields["keywords_json"] = string(rawKws)
		fields["updated_at"] = updatedAt
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if v := m.embedding(c.Request.Context(), title+" "+body); v != "" {
			fields["embedding"] = gorm.Expr("?::vector", v)
		}
	}
	err := db.Table("ai_knowledge_entries").Create(&fields).Error
	result(c, knowledgeItem{
		ID:         id,
		AgentID:    in.AgentID,
		Category:   redact(category),
		Title:      title,
		Keywords:   kws,
		Answer:     body,
		Content:    body,
		Visibility: in.Visibility,
		UpdatedAt:  updatedAt,
	}, err)
}

func (m module) updateKnowledge(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	var in struct {
		ID         string   `json:"id"`
		AgentID    string   `json:"agentId"`
		Category   string   `json:"category"`
		Title      string   `json:"title"`
		Content    string   `json:"content"`
		Answer     string   `json:"answer"`
		Keywords   []string `json:"keywords"`
		Visibility string   `json:"visibility"`
		UpdatedAt  string   `json:"updatedAt"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查填写内容")
		return
	}
	if id == "" {
		id = strings.TrimSpace(in.ID)
	}
	if id == "" {
		response.BadRequest(c, "请指定知识条目")
		return
	}
	body := strings.TrimSpace(in.Content)
	if body == "" {
		body = strings.TrimSpace(in.Answer)
	}
	title := strings.TrimSpace(in.Title)
	visibilityOnly := title == "" && body == "" && in.Visibility != ""
	if !visibilityOnly && (title == "" || body == "" || len(body) > 64000) {
		response.BadRequest(c, "请检查标题和正文")
		return
	}
	u := shared.CurrentUser(c)
	db := m.db(c)
	ensureAISchema(db)

	title, body = redact(title), redact(body)
	category := strings.TrimSpace(in.Category)
	if category == "" {
		category = "制度问答"
	}
	kws := in.Keywords
	if kws == nil {
		kws = []string{}
	}
	for i := range kws {
		kws[i] = redact(kws[i])
	}
	rawKws, _ := json.Marshal(kws)
	updatedAt := strings.TrimSpace(in.UpdatedAt)
	if updatedAt == "" {
		updatedAt = time.Now().Format("2006-01-02")
	}
	vis := strings.TrimSpace(in.Visibility)
	var saved struct{ AgentID, Visibility, OwnerID, DeptID, Title, Content, Category, KeywordsJSON string }
	err := db.Table("ai_knowledge_entries").Select("agent_id,visibility,owner_id,dept_id,title,content,category,keywords_json").Where("id=?", id).Take(&saved).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		result(c, nil, err)
		return
	}
	if visibilityOnly && err != nil {
		result(c, nil, err)
		return
	}
	if vis == "" {
		vis = saved.Visibility
		if vis == "" {
			vis = "public"
		}
	}
	if !slices.Contains([]string{"public", "private", "department"}, vis) {
		result(c, nil, errInvalid)
		return
	}
	deptID := u.DeptID
	if vis == "department" {
		agent := strings.TrimSpace(in.AgentID)
		if agent == "" {
			agent = saved.AgentID
		}
		if agent == "" {
			agent = defaultAgent(id)
		}
		if saved.Visibility == "department" && saved.AgentID == agent {
			deptID = saved.DeptID
		} else {
			var target agentDBRow
			if e := agentScope(db, u).Select("dept_id").Where("id=?", agent).Take(&target).Error; e != nil {
				result(c, nil, e)
				return
			}
			if target.DeptID != "" {
				deptID = target.DeptID
			}
		}
		if deptID == "" {
			response.Forbidden(c, "请选择所属部门")
			return
		}
	}
	if err == nil && saved.Visibility != "public" && saved.OwnerID != u.ID && !(saved.Visibility == "department" && saved.DeptID != "" && saved.DeptID == u.DeptID) {
		response.Forbidden(c, "无权修改该知识")
		return
	}
	if err == nil {
		if strings.TrimSpace(in.AgentID) == "" {
			in.AgentID = saved.AgentID
		}
		fields := map[string]any{
			"title":      title,
			"content":    body,
			"visibility": vis,
		}
		if visibilityOnly {
			fields = map[string]any{"visibility": vis}
			title, body, category, kws = redact(saved.Title), redact(saved.Content), redact(saved.Category), parseStringSlice(saved.KeywordsJSON)
		}
		if vis != saved.Visibility && vis != "public" || vis == "department" && saved.DeptID != deptID {
			fields["dept_id"] = deptID
			fields["owner_id"] = u.ID
		}
		if agent := strings.TrimSpace(in.AgentID); agent != saved.AgentID {
			var n int64
			if e := agentScope(db, u).Where("id=? AND enabled=?", agent, true).Count(&n).Error; e != nil || n != 1 {
				response.Forbidden(c, "智能体不可用")
				return
			}
			fields["agent_id"] = agent
		}
		if db.Migrator().HasColumn("ai_knowledge_entries", "category") {
			if !visibilityOnly {
				fields["category"] = redact(category)
				fields["keywords_json"] = string(rawKws)
			}
			fields["updated_at"] = updatedAt
		}
		if !visibilityOnly && db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
			fields["embedding"] = nil
			if v := m.embedding(c.Request.Context(), title+" "+body); v != "" {
				fields["embedding"] = gorm.Expr("?::vector", v)
			}
		}
		err := changed(db.Table("ai_knowledge_entries").Where("id=? AND visibility=? AND owner_id=? AND dept_id=? AND agent_id=?", id, saved.Visibility, saved.OwnerID, saved.DeptID, saved.AgentID).Updates(fields))
		result(c, knowledgeItem{
			ID:         id,
			AgentID:    in.AgentID,
			Category:   redact(category),
			Title:      title,
			Keywords:   kws,
			Answer:     body,
			Content:    body,
			Visibility: vis,
			UpdatedAt:  updatedAt,
		}, err)
		return
	}

	// 管理员首次编辑内置默认词条时，持久化覆盖写入 ai_knowledge_entries
	agentID := defaultAgent(id)
	if agentID == "" || (in.AgentID != "" && in.AgentID != agentID) {
		response.NotFound(c, "知识条目不存在")
		return
	}
	var agentExists int64
	if err := db.Table("ai_agent_profiles").Where("id=?", agentID).Count(&agentExists).Error; err != nil || agentExists == 0 {
		response.NotFound(c, "智能体不存在")
		return
	}
	fields := map[string]any{
		"id":         id,
		"agent_id":   agentID,
		"title":      title,
		"content":    body,
		"visibility": vis,
		"owner_id":   u.ID,
		"dept_id":    deptID,
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "category") {
		fields["category"] = redact(category)
		fields["keywords_json"] = string(rawKws)
		fields["updated_at"] = updatedAt
	}
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if v := m.embedding(c.Request.Context(), title+" "+body); v != "" {
			fields["embedding"] = gorm.Expr("?::vector", v)
		}
	}
	err = db.Table("ai_knowledge_entries").Create(&fields).Error
	result(c, knowledgeItem{
		ID:         id,
		AgentID:    agentID,
		Category:   redact(category),
		Title:      title,
		Keywords:   kws,
		Answer:     body,
		Content:    body,
		Visibility: vis,
		UpdatedAt:  updatedAt,
	}, err)
}

func (m module) deleteKnowledge(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.BadRequest(c, "请指定知识条目")
		return
	}
	db := m.db(c)
	ensureAISchema(db)

	err := db.Transaction(func(tx *gorm.DB) error {
		var hidden int64
		u := shared.CurrentUser(c)
		if e := tx.Table("ai_knowledge_entries").Where("id=? AND id NOT IN (?)", id, knowledgeScope(tx, u, "").Select("id")).Count(&hidden).Error; e != nil {
			return e
		}
		if hidden != 0 {
			return gorm.ErrRecordNotFound
		}
		agentID := defaultAgent(id)
		if agentID != "" {
			var agent agentDBRow
			if e := tx.Table("ai_agent_profiles").Clauses(clause.Locking{Strength: "UPDATE"}).Select("deleted_default_kbs_json").Where("id=?", agentID).Take(&agent).Error; e != nil {
				return e
			}
			deleted := parseStringSlice(agent.DeletedDefaultKBsJSON)
			if !slices.Contains(deleted, id) {
				raw, _ := json.Marshal(append(deleted, id))
				if e := changed(tx.Table("ai_agent_profiles").Where("id=?", agentID).Update("deleted_default_kbs_json", string(raw))); e != nil {
					return e
				}
			}
		}
		res := knowledgeScope(tx, u, "").Where("id=?", id).Delete(&map[string]any{})
		if agentID != "" {
			return res.Error
		}
		return changed(res)
	})
	result(c, gin.H{"id": id, "deleted": true}, err)
}
