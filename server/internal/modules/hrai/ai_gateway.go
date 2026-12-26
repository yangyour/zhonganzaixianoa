package hrai

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const maskedKey = "sk-****"

var secretPattern = regexp.MustCompile(`(?i)\bsk-[a-z0-9_.*-]+|(?:api[_ -]?key|appsecret|clientsecret|bearer)["' :=]+[^\s"'，。;]+`)

func redact(s string) string {
	s = secretPattern.ReplaceAllString(s, maskedKey)
	if key := os.Getenv("EMBEDDING_API_KEY"); key != "" {
		s = strings.ReplaceAll(s, key, maskedKey)
	}
	return s
}

// Credentials never enter the prompt, model response, or ledger.
func sealKey(key string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(os.Getenv("AI_KEY_ENCRYPTION_KEY"))
	if err != nil || len(raw) != 32 {
		return "", errors.New("key storage not configured")
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return "", err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(aead.Seal(nonce, nonce, []byte(key), nil)), nil
}

type agent struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	DeptID  string `json:"deptId"`
	Prompt  string `json:"prompt"`
	Enabled bool   `json:"enabled"`
	APIKey  string `json:"apiKey"`
}

func agentScope(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Table("ai_agent_profiles")
	if !u.IsAdmin {
		q = q.Where("enabled AND (dept_id='' OR dept_id=?)", u.DeptID)
	}
	return q
}
func (m module) agents(c *gin.Context) {
	u := shared.CurrentUser(c)
	var rows []agent
	err := agentScope(m.db(c), u).Select("id,name,dept_id,prompt,enabled,CASE WHEN api_key_enc<>'' THEN 'sk-****' ELSE '' END AS api_key").Order("id").Find(&rows).Error
	for i, r := range rows {
		rows[i].Name = redact(r.Name)
		rows[i].Prompt = redact(r.Prompt)
		if !u.IsAdmin {
			rows[i].Prompt = ""
		}
	}
	result(c, rows, err)
}
func (m module) saveAgent(c *gin.Context) {
	in := agent{Enabled: true}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Name) == "" {
		response.BadRequest(c, "请填写智能体名称")
		return
	}
	if id := c.Param("id"); id != "" {
		in.ID = id
	}
	if in.APIKey != "" && in.APIKey != maskedKey {
		in.Name = strings.ReplaceAll(in.Name, in.APIKey, maskedKey)
		in.Prompt = strings.ReplaceAll(in.Prompt, in.APIKey, maskedKey)
		if strings.Contains(in.DeptID, in.APIKey) {
			response.BadRequest(c, "请检查部门")
			return
		}
	}
	fields := map[string]any{"name": redact(in.Name), "prompt": redact(in.Prompt), "enabled": in.Enabled, "dept_id": in.DeptID}
	if in.APIKey != "" && in.APIKey != maskedKey {
		enc, err := sealKey(in.APIKey)
		if err != nil {
			response.ServerError(c, "密钥保管服务未配置")
			return
		}
		fields["api_key_enc"] = enc
	}
	db := m.db(c).Table("ai_agent_profiles")
	var err error
	if c.Request.Method == "POST" {
		in.ID = "agent-" + uuid.NewString()
		fields["id"] = in.ID
		err = db.Create(&fields).Error
	} else {
		if in.ID == "" {
			response.BadRequest(c, "请选择智能体")
			return
		}
		err = changed(db.Where("id=?", in.ID).Updates(fields))
	}
	result(c, gin.H{"id": redact(in.ID), "apiKey": maskedKey}, err)
}

var gatewayClient = &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (m module) embedding(ctx context.Context, input string) string {
	url, model, key := os.Getenv("EMBEDDING_API_URL"), "qwen3-embedding:0.6b", os.Getenv("EMBEDDING_API_KEY")
	if m.Cfg != nil {
		if url == "" {
			url = m.Cfg.EmbeddingBaseURL
		}
		if m.Cfg.EmbeddingModel != "" {
			model = m.Cfg.EmbeddingModel
		}
		if key == "" && m.Cfg.EmbeddingAPIKeyRef != "" {
			if secret, e := os.ReadFile(m.Cfg.EmbeddingAPIKeyRef); e == nil {
				key = strings.TrimSpace(string(secret))
			}
		}
	}
	if url == "" {
		url = "http://127.0.0.1:11434/v1/embeddings"
	}
	data, _ := json.Marshal(gin.H{"input": redact(input), "model": model})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(data))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	res, err := gatewayClient.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	var body struct {
		Data []struct{ Embedding []float64 }
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body) != nil || len(body.Data) == 0 {
		return ""
	}
	vector := body.Data[0].Embedding
	if len(vector) != 1024 {
		return ""
	}
	var norm float64
	for _, n := range vector {
		norm += n * n
	}
	if norm == 0 || math.IsInf(norm, 0) {
		return ""
	}
	raw, _ := json.Marshal(vector)
	return string(raw)
}

type entry struct {
	ID         string `json:"id"`
	AgentID    string `json:"agentId"`
	Title      string `json:"title"`
	Content    string `json:"content"`
	Visibility string `json:"visibility"`
}

func knowledgeScope(db *gorm.DB, u *shared.AuthUser, agentID string) *gorm.DB {
	allowed := agentScope(db, u).Select("id").Where("enabled")
	q := db.Table("ai_knowledge_entries").Where("agent_id IN (?)", allowed).
		Where("(owner_id=? OR visibility='public' OR (visibility='department' AND dept_id<>'' AND dept_id=?))", u.ID, u.DeptID)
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
	}
	return items, err
}
func (m module) knowledge(c *gin.Context) {
	rows, err := snippets(knowledgeScope(m.db(c), shared.CurrentUser(c), c.Query("agentId")).Order("created_at DESC,id"))
	result(c, rows, err)
}

func (m module) addKnowledge(c *gin.Context) {
	in := entry{Visibility: "private", AgentID: "agent-personal"}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Title) == "" || strings.TrimSpace(in.Content) == "" || len(in.Content) > 64000 {
		response.BadRequest(c, "请检查标题和正文")
		return
	}
	u := shared.CurrentUser(c)
	if (in.Visibility != "private" && !u.IsAdmin) || (in.Visibility == "department" && u.DeptID == "") {
		response.Forbidden(c, "无权发布共享知识")
		return
	}
	db := m.db(c)
	var n int64
	if err := agentScope(db, u).Where("id=? AND enabled", in.AgentID).Count(&n).Error; err != nil || n != 1 {
		response.Forbidden(c, "智能体不可用")
		return
	}
	in.ID = uuid.NewString()
	in.Title, in.Content = redact(in.Title), redact(in.Content)
	fields := map[string]any{"id": in.ID, "agent_id": in.AgentID, "title": in.Title, "content": in.Content, "visibility": in.Visibility, "owner_id": u.ID, "dept_id": u.DeptID}
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if v := m.embedding(c.Request.Context(), in.Title+" "+in.Content); v != "" {
			fields["embedding"] = gorm.Expr("?::vector", v)
		}
	}
	err := db.Table("ai_knowledge_entries").Create(&fields).Error
	result(c, in, err)
}

func restricted(u *shared.AuthUser, s string) bool {
	s = strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.IsControl(r) || unicode.In(r, unicode.Cf) {
			return -1
		}
		return unicode.ToLower(r)
	}, s)
	if !isHR(u) {
		for _, w := range []string{"薪", "工资", "收入排行", "年化成本", "个人成本", "人力成本", "奖金", "salary", "payroll", "compensation"} {
			if strings.Contains(s, w) {
				return true
			}
		}
	}
	if !u.IsAdmin {
		for _, w := range []string{"私海", "私有客户", "其他销售", "他人名下", "同事名下", "他人客户", "同事的客户", "别人名下", "他人的客户", "全司客户", "采购价", "进价", "底价", "采购成本", "毛利", "签了哪些单", "privatecustomer"} {
			if strings.Contains(s, w) {
				return true
			}
		}
	}
	return false
}

func (m module) search(c *gin.Context, u *shared.AuthUser, agentID, query string) ([]entry, string, error) {
	db := m.db(c)
	scope := func() *gorm.DB { return knowledgeScope(db, u, agentID) }
	var matches []entry
	mode := "keyword"
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if vector := m.embedding(c.Request.Context(), query); vector != "" {
			items, err := snippets(scope().Where("embedding IS NOT NULL AND (embedding <=> ?::vector) < 0.65", vector).
				Order(clause.OrderBy{Expression: clause.Expr{SQL: "embedding <=> ?::vector, id", Vars: []any{vector}}}))
			if err == nil && len(items) > 0 {
				matches = items
				mode = "vector"
			}
		}
	}
	// Literal matching also covers entries written during embedding outages.
	q := scope().Where("strpos(lower(title||' '||content),lower(?))>0 OR strpos(lower(?),lower(title))>0", query, query)
	items, err := snippets(q.Order("created_at DESC,id"))
	if err != nil {
		return nil, mode, err
	}
	seen := map[string]bool{}
	out := make([]entry, 0, 5)
	for _, v := range append(items, matches...) {
		if !seen[v.ID] && !restricted(u, v.Title+" "+v.Content) {
			out = append(out, v)
			seen[v.ID] = true
		}
		if len(out) == 5 {
			break
		}
	}
	return out, mode, nil
}

func (m module) summary(c *gin.Context, u *shared.AuthUser) (gin.H, error) {
	card := gin.H{}
	if m.Perm == nil {
		return card, nil
	}
	cols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators", DeptCol: "dept_id"}
	for _, s := range []struct{ table, flag, name string }{{"crm_customers", "basics.customer", "customers"}, {"sal_projects", "sales.projects", "projects"}} {
		if !m.Features.IsEnabled(c.Request.Context(), s.flag) {
			continue
		}
		if s.table == "sal_projects" && !m.Perm.HasAction(c.Request.Context(), u, s.flag, "view") {
			continue
		}
		q := m.Perm.ApplyDataScope(m.db(c).Table(s.table), u, cols)
		if s.table == "sal_projects" {
			q = q.Where(activeProjects)
		}
		var n int64
		if err := q.Count(&n).Error; err != nil {
			return nil, err
		}
		card[s.name] = n
	}
	return card, nil
}

func (m module) chat(c *gin.Context) {
	var in struct{ AgentID, Question, Query, Message string }
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写问题")
		return
	}
	question := strings.TrimSpace(strings.Join([]string{in.Question, in.Query, in.Message}, " "))
	if question == "" || len(question) > 8192 {
		response.BadRequest(c, "请检查问题长度")
		return
	}
	if in.AgentID == "" {
		in.AgentID = "agent-personal"
	}
	u := shared.CurrentUser(c)
	ledger := func(agentID, mode string, hits int) error {
		if m.DB == nil {
			return nil
		}
		return m.db(c).Exec("INSERT INTO ai_call_ledgers(user_id,agent_id,mode,hit_count) VALUES(?,?,?,?)", u.ID, agentID, mode, hits).Error
	}
	if restricted(u, question) {
		_ = ledger("", "blocked", 0)
		response.Fail(c, 403, 40301, "无权查询该信息")
		return
	}
	var n int64
	if err := agentScope(m.db(c), u).Where("id=? AND enabled", in.AgentID).Count(&n).Error; err != nil || n != 1 {
		_ = ledger("", "denied", 0)
		response.Forbidden(c, "智能体不可用")
		return
	}
	hits, mode, err := m.search(c, u, in.AgentID, redact(question))
	if err != nil {
		_ = ledger(in.AgentID, "error", 0)
		result(c, nil, err)
		return
	}
	card := gin.H{}
	if strings.HasSuffix(c.FullPath(), "/chat") {
		card, err = m.summary(c, u)
		if err != nil {
			_ = ledger(in.AgentID, "error", 0)
			result(c, nil, err)
			return
		}
	}
	answer := "未找到相关知识"
	highlights := []gin.H{}
	var facts []string
	for _, field := range []struct{ key, label string }{{"customers", "可见客户"}, {"projects", "在途商机"}} {
		if count, exists := card[field.key]; exists {
			highlights = append(highlights, gin.H{"label": field.label, "value": fmt.Sprint(count)})
			facts = append(facts, fmt.Sprintf("%s %v 个", field.label, count))
		}
	}
	if len(facts) > 0 {
		answer = strings.Join(facts, "，")
	}
	if len(hits) > 0 {
		answer = hits[0].Content
	}
	err = ledger(in.AgentID, mode, len(hits))
	result(c, gin.H{"answer": answer, "mode": mode, "sources": hits, "hitCount": len(hits), "card": card, "highlights": highlights}, err)
}
