package hrai

import (
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"

	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func aiSources(db *gorm.DB, articles, live *bool) (bool, bool, error) {
	a := articles == nil || *articles
	l := live == nil || *live
	if db.Migrator().HasTable("ai_llm_configs") {
		var cfg llmConfigRow
		err := db.Table("ai_llm_configs").Select("include_company_articles,include_live_business_data").Where("id=?", database.ContextTenant(db.Statement.Context)).Take(&cfg).Error
		if err == nil {
			return a && cfg.IncludeCompanyArticles, l && cfg.IncludeLiveBusinessData, nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return false, false, err
		}
	}
	return a, l, nil
}

var roiQuestion = regexp.MustCompile(`(?i)人效|\broi\b|投入产出|人力成本`)

func (m module) chat(c *gin.Context) {
	m.chatWithModel(c, modelTransport)
}

func (m module) chatWithModel(c *gin.Context, transport http.RoundTripper) {
	var in struct {
		IncludeCompanyArticles  *bool  `json:"includeCompanyArticles"`
		AgentID                 string `json:"agentId"`
		IncludeLiveBusinessData *bool  `json:"includeLiveBusinessData"`
		Question                string `json:"question"`
		Query                   string `json:"query"`
		Message                 string `json:"message"`
	}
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
		if m.DB == nil || !m.db(c).Migrator().HasTable("ai_call_ledgers") {
			return nil
		}
		return m.db(c).Exec("INSERT INTO ai_call_ledgers(user_id,agent_id,mode,hit_count) VALUES(?,?,?,?)", u.ID, agentID, mode, hits).Error
	}

	if denyMsg := restrictedReason(m.db(c), u, question); denyMsg != "" {
		_ = ledger("", "blocked", 0)
		response.Fail(c, 403, 40301, denyMsg)
		return
	}

	var agent agentDBRow
	if err := agentScope(m.db(c), u).Select("id,name,prompt").Where("id=? AND enabled=?", in.AgentID, true).Take(&agent).Error; err != nil {
		_ = ledger("", "denied", 0)
		response.Forbidden(c, "智能体不可用")
		return
	}
	prompt := strings.TrimSpace(agent.Prompt)
	if prompt == "" {
		prompt = builtInAgentsCatalog[agent.ID].SystemPrompt
	}
	knowledgeOnly := onlyKnowledge(prompt)
	respond := func(local gin.H) {
		mode := local["mode"].(string)
		hits, _ := local["sources"].([]entry)
		text := local["answer"].(string)
		// 本地检索不回显管理员指令。按提示词设置控制资料范围、篇幅和引用。
		if !strings.HasPrefix(mode, "live_") && (strings.Contains(prompt, "简短") || strings.Contains(prompt, "简洁") || strings.Contains(prompt, "一句话")) {
			for i, ch := range text {
				if strings.ContainsRune("。！？\n", ch) {
					text = text[:i+len(string(ch))]
					break
				}
			}
		}
		if len(hits) > 0 && (strings.Contains(prompt, "注明来源") || strings.Contains(prompt, "标注出处")) {
			text += "\n来源：" + hits[0].Title
		}
		if agent.Prompt != "" && text == "未找到相关知识" {
			text = redact(agent.Name) + "未找到相关知识"
		}
		// 私有或部门知识命中时保留本地答案，避免无上下文的外部回答覆盖原始依据。
		if (!knowledgeOnly || len(hits) > 0) && (len(hits) == 0 || hits[0].Visibility == "public") && restrictedReason(nil, &shared.AuthUser{}, question) == "" {
			if answer, configured := m.modelAnswer(c.Request.Context(), m.db(c), transport, prompt, question, hits, u, &modelUsage{}); configured {
				mode = "custom_fallback"
				if answer != "" && restrictedReason(m.db(c), u, answer) == "" {
					mode = "custom_api"
					if strings.HasPrefix(local["mode"].(string), "live_") {
						text += "\n" + answer
					} else {
						text = answer
					}
					local["localMode"], local["mode"] = local["mode"], mode
					local["sourceTag"] = "模型问答"
				}
			}
		}
		local["content"], local["answer"] = text, text
		result(c, local, ledger(in.AgentID, mode, local["hitCount"].(int)))
	}
	articles, live, err := aiSources(m.db(c), in.IncludeCompanyArticles, in.IncludeLiveBusinessData)
	if err != nil {
		result(c, nil, err)
		return
	}
	if knowledgeOnly {
		live, articles = false, false
	}
	if live && roiQuestion.MatchString(question) && isHR(u) && m.Features.IsEnabled(c.Request.Context(), "hr.core") && m.Features.IsEnabled(c.Request.Context(), "hr.talent") {
		rows, e := loadROI(m.db(c))
		if e != nil {
			result(c, nil, e)
			return
		}
		cost, output, avg := roiTotals(rows)
		answer := fmt.Sprintf("在职员工中有 %d 人计入人效统计，年化成本 %.2f 万元，本年新签合同实收 %.2f 万元。", len(rows), cost/10000, output/10000)
		if cost > 0 {
			answer += fmt.Sprintf("投入产出比为 %.2f 倍。", avg)
		}
		result(c, gin.H{"answer": answer, "content": answer, "mode": "live_roi", "sourceTag": "组织人效", "hitCount": len(rows),
			"actions": []gin.H{{"label": "查看组织人效", "type": "navigate", "target": "/application/hr/compensation"}},
			"card":    gin.H{"totalAnnualCostWan": cost / 10000, "totalAttributedWan": output / 10000, "avgRoiMultiple": avg}}, ledger(in.AgentID, "live_roi", len(rows)))
		return
	}
	if live && in.AgentID == "agent-personal" && (strings.Contains(question, "待办") || strings.Contains(strings.ToLower(question), "todo")) &&
		m.Features.IsEnabled(c.Request.Context(), "sales.priceApproval") && m.Perm != nil && m.Perm.HasAction(c.Request.Context(), u, "workflow.todo", "view") {
		started := time.Now()
		reply, e := m.todoReply(c, u)
		if m.db(c).Migrator().HasTable("ai_tool_audit_logs") {
			hits, _ := reply["hitCount"].(int)
			_, auditErr := m.auditTool(c, "chat_sync", "my_todos", hits, started, e != nil, false)
			if e == nil {
				e = auditErr
			}
		}
		if e != nil {
			result(c, nil, e)
			return
		}
		respond(reply)
		return
	}
	if live && isSalesDeliverySummaryQuery(question) {
		if agg, ok, err := m.buildSalesDeliveryAggregate(c, u); err != nil {
			_ = ledger(in.AgentID, "error", 0)
			result(c, nil, err)
			return
		} else if ok {
			respond(agg)
			return
		}
	}

	hits, mode, err := m.search(c, u, in.AgentID, redact(question), articles, 5)
	if err != nil {
		_ = ledger(in.AgentID, "error", 0)
		result(c, nil, err)
		return
	}
	card := gin.H{}
	if live {
		card, err = m.summary(c, u)
	}
	if err != nil {
		_ = ledger(in.AgentID, "error", 0)
		result(c, nil, err)
		return
	}

	answer := ""
	highlights := []gin.H{}
	var facts []string
	for _, field := range []struct{ key, label string }{{"customers", "可见客户"}, {"projects", "在途商机"}} {
		if count, exists := card[field.key]; exists {
			highlights = append(highlights, gin.H{"label": field.label, "value": fmt.Sprint(count)})
			facts = append(facts, fmt.Sprintf("%s %v 个", field.label, count))
		}
	}
	if len(hits) > 0 {
		answer = hits[0].Content
	} else if kb, ok := m.matchBuiltInKnowledge(m.db(c), u, in.AgentID, question); ok && (!knowledgeOnly || kb.AgentID == in.AgentID) {
		answer = kb.Answer
		var kbHighlights []gin.H
		for _, h := range kb.Highlights {
			kbHighlights = append(kbHighlights, gin.H{"label": h.Label, "value": h.Value})
		}
		var kbActions []gin.H
		if kb.ActionLabel != "" && kb.ActionType != "" {
			act := gin.H{"label": kb.ActionLabel, "type": kb.ActionType}
			if kb.ActionTarget != "" {
				act["target"] = kb.ActionTarget
			}
			kbActions = append(kbActions, act)
		}
		resp := gin.H{
			"id":         "ai-kb-" + uuid.NewString(),
			"content":    answer,
			"answer":     answer,
			"mode":       mode,
			"sourceTag":  kb.Category + " · 制度知识",
			"highlights": kbHighlights,
			"actions":    kbActions,
			"sources":    []entry{{ID: kb.ID, AgentID: kb.AgentID, Title: kb.Title, Content: kb.Answer, Answer: kb.Answer, Category: kb.Category, Visibility: "public"}},
			"hitCount":   1,
			"card":       card,
			"timestamp":  time.Now().Format("15:04"),
		}
		if kb.ID == "hr-salary" {
			resp["widget"] = gin.H{"type": "salary_breakdown"}
		} else if kb.ID == "hr-probation" {
			resp["widget"] = gin.H{"type": "probation_readiness"}
		}
		respond(resp)
		return
	} else if len(facts) > 0 {
		answer = strings.Join(facts, "，")
	} else {
		answer = "未找到相关知识"
	}

	respond(gin.H{
		"content":    answer,
		"answer":     answer,
		"mode":       mode,
		"sources":    hits,
		"hitCount":   len(hits),
		"card":       card,
		"highlights": highlights,
		"timestamp":  time.Now().Format("15:04"),
	})
}

func (m module) matchBuiltInKnowledge(db *gorm.DB, u *shared.AuthUser, agentID, question string) (knowledgeItem, bool) {
	qLower := strings.ToLower(strings.TrimSpace(question))
	if qLower == "" {
		return knowledgeItem{}, false
	}
	visible := m.visibleDefaults(db, u)
	bestScore := 0
	var best knowledgeItem
	for aid, meta := range builtInAgentsCatalog {
		bonus := 0
		if aid == agentID {
			bonus = 4
		}
		for _, kb := range meta.KnowledgeItems {
			if !visible[kb.ID] {
				continue
			}
			if !u.IsAdmin && restrictedReason(nil, u, kb.Title+" "+kb.Answer) != "" && kb.ID != "hr-salary" {
				continue
			}
			score := 0
			for _, kw := range kb.Keywords {
				k := strings.ToLower(strings.TrimSpace(kw))
				if k != "" && strings.Contains(qLower, k) {
					if len([]rune(k)) >= 3 {
						score += 6
					} else {
						score += 4
					}
				}
			}
			if strings.Contains(qLower, strings.ToLower(kb.Title)) {
				score += 10
			}
			if score > 0 {
				score += bonus
				if score > bestScore {
					bestScore = score
					best = kb
				}
			}
		}
	}
	return best, bestScore >= 6
}

func onlyKnowledge(prompt string) bool {
	return strings.Contains(prompt, "仅根据知识库") || strings.Contains(prompt, "仅依据知识库") || strings.Contains(prompt, "只使用知识库") || strings.Contains(prompt, "仅限知识库")
}
