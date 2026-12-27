package hrai

import (
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m module) ragSearch(c *gin.Context) {
	var in struct {
		IncludeArticles *bool  `json:"includeArticles"`
		AgentID         string `json:"agentId"`
		Question        string `json:"question"`
		Query           string `json:"query"`
		Message         string `json:"message"`
		TopK            int    `json:"topK"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写检索内容")
		return
	}
	query := strings.TrimSpace(strings.Join([]string{in.Question, in.Query, in.Message}, " "))
	if query == "" || len(query) > 8192 {
		response.BadRequest(c, "请检查检索长度")
		return
	}
	u := shared.CurrentUser(c)
	ledger := func(agentID, mode string, hits int) error {
		if m.DB == nil || !m.db(c).Migrator().HasTable("ai_call_ledgers") {
			return nil
		}
		return m.db(c).Exec("INSERT INTO ai_call_ledgers(user_id,agent_id,mode,hit_count) VALUES(?,?,?,?)", u.ID, agentID, mode, hits).Error
	}

	if denyMsg := restrictedReason(m.db(c), u, query); denyMsg != "" {
		_ = ledger("", "blocked", 0)
		response.Fail(c, 403, 40301, denyMsg)
		return
	}

	agentID := strings.TrimSpace(in.AgentID)
	if agentID != "" && agentID != "all" {
		var n int64
		if err := agentScope(m.db(c), u).Where("id=? AND enabled=?", agentID, true).Count(&n).Error; err != nil || n != 1 {
			_ = ledger("", "denied", 0)
			response.Forbidden(c, "智能体不可用")
			return
		}
	} else {
		agentID = ""
	}

	articles, _, err := aiSources(m.db(c), in.IncludeArticles, nil)
	if err != nil {
		result(c, nil, err)
		return
	}
	limit := in.TopK
	if limit <= 0 || limit > 10 {
		limit = 5
	}
	query = redact(query)
	hits, mode, err := m.search(c, u, agentID, query, articles, limit)
	if err != nil {
		_ = ledger(agentID, "error", 0)
		result(c, nil, err)
		return
	}

	today := time.Now().Format("2006-01-02")
	formatted := make([]gin.H, 0, len(hits))
	for i, h := range hits {
		agentName := h.AgentID
		if meta, ok := builtInAgentsCatalog[h.AgentID]; ok {
			agentName = meta.Name
		}
		sourceType, category, updated := "knowledge", "知识库", today
		if h.SourceType == "article" {
			sourceType, category, agentName, updated = "article", h.Category, "企业公告", h.UpdatedAt
		}
		snippet := strings.ReplaceAll(h.Content, "\n", " ")
		if runes := []rune(snippet); len(runes) > 120 {
			snippet = string(runes[:120])
		}
		score := 92 - i*6
		if score < 55 {
			score = 55
		}
		formatted = append(formatted, gin.H{
			"id":           h.ID,
			"agentId":      h.AgentID,
			"agentName":    agentName,
			"category":     category,
			"title":        h.Title,
			"snippet":      snippet,
			"score":        score,
			"sourceType":   sourceType,
			"matchedTerms": []string{query},
			"updatedAt":    updated,
		})
	}

	if len(formatted) == 0 {
		visible := m.visibleDefaults(m.db(c), u)
		qLower := strings.ToLower(query)
		for aid, meta := range builtInAgentsCatalog {
			if agentID != "" && aid != agentID {
				continue
			}
			for _, kb := range meta.KnowledgeItems {
				if !visible[kb.ID] {
					continue
				}
				if !u.IsAdmin && restrictedReason(nil, u, kb.Title+" "+kb.Answer) != "" && kb.ID != "hr-salary" {
					continue
				}
				matched := []string{}
				score := 0
				if strings.Contains(strings.ToLower(kb.Title), qLower) || strings.Contains(qLower, strings.ToLower(kb.Title)) {
					score += 48
					matched = append(matched, kb.Title)
				}
				for _, kw := range kb.Keywords {
					k := strings.ToLower(kw)
					if k != "" && (strings.Contains(qLower, k) || strings.Contains(k, qLower)) {
						score += 24
						matched = append(matched, kw)
					}
				}
				if score == 0 && strings.Contains(strings.ToLower(kb.Answer), qLower) {
					score = 62
					matched = append(matched, query)
				}
				if score >= 24 {
					if score > 96 {
						score = 96
					}
					snippet := strings.ReplaceAll(kb.Answer, "\n", " ")
					if runes := []rune(snippet); len(runes) > 120 {
						snippet = string(runes[:120])
					}
					formatted = append(formatted, gin.H{
						"id":           kb.ID,
						"agentId":      aid,
						"agentName":    meta.Name,
						"category":     kb.Category,
						"title":        kb.Title,
						"snippet":      snippet,
						"score":        score,
						"sourceType":   "knowledge",
						"matchedTerms": matched,
						"updatedAt":    kb.UpdatedAt,
					})
					hits = append(hits, entry{
						ID:         kb.ID,
						AgentID:    aid,
						Title:      kb.Title,
						Content:    kb.Answer,
						Answer:     kb.Answer,
						Category:   kb.Category,
						Visibility: "public",
					})
				}
			}
		}
		sort.SliceStable(formatted, func(i, j int) bool {
			return formatted[i]["score"].(int) > formatted[j]["score"].(int)
		})
		byID := map[string]entry{}
		for _, h := range hits {
			byID[h.ID] = h
		}
		for i, item := range formatted {
			hits[i] = byID[item["id"].(string)]
		}
	}
	if len(formatted) > limit {
		formatted = formatted[:limit]
		hits = hits[:limit]
	}
	answer := "未找到相关知识"
	if len(hits) > 0 {
		answer = hits[0].Content
	}
	err = ledger(agentID, mode, len(hits))
	result(c, gin.H{
		"answer":   answer,
		"mode":     mode,
		"sources":  hits,
		"hits":     formatted,
		"hitCount": len(hits),
	}, err)
}
