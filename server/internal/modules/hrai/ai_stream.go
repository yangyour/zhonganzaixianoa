package hrai

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var planIntent = regexp.MustCompile(`(新增|创建|新建|生成|安排|添加|制定|登记|起草|建个|建一).*(计划|跟进|催收|回访|提醒|待办)`)
var writeIntent = regexp.MustCompile(`删除|修改|更新|审批通过|同意审批|发起|发送|提交|驳回|改为|转账|付款给|新增|创建|新建`)

func streamEvent(c *gin.Context, event string, value any) bool {
	if c.Request.Context().Err() != nil {
		return false
	}
	data, err := json.Marshal(value)
	if err != nil {
		return false
	}
	if _, err = fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", event, data); err != nil {
		return false
	}
	c.Writer.Flush()
	return true
}
func (m module) stream(c *gin.Context) {
	var in struct {
		AgentID, Message string
		History          []struct{ Role, Content string }
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10)
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Message) == "" || len(in.Message) > 8192 {
		response.BadRequest(c, "请检查问题长度")
		return
	}
	if in.AgentID == "" {
		in.AgentID = "agent-personal"
	}
	db, u := m.db(c), shared.CurrentUser(c)
	if m.Perm == nil {
		response.Forbidden(c, "暂时无法核实访问权限")
		return
	}
	msg := strings.TrimSpace(in.Message)
	if reason := restrictedReason(db, u, msg); reason != "" {
		response.Forbidden(c, reason)
		return
	}
	var agent agentDBRow
	if err := agentScope(db, u).Select("id,name,prompt").Where("id=? AND enabled", in.AgentID).Take(&agent).Error; err != nil {
		response.Forbidden(c, "智能体不可用")
		return
	}
	articles, live, e := aiSources(db, nil, nil)
	if e != nil {
		articles, live = false, false
	}
	prompt := strings.TrimSpace(agent.Prompt)
	if prompt == "" {
		prompt = builtInAgentsCatalog[agent.ID].SystemPrompt
	}
	if onlyKnowledge(prompt) {
		articles, live = false, false
	}
	c.Header("Content-Type", "text/event-stream; charset=utf-8")
	c.Header("Cache-Control", "no-cache")
	c.Header("X-Accel-Buffering", "no")
	if !streamEvent(c, "status", gin.H{"step": "search", "label": "正在核对可见资料"}) {
		return
	}
	var usage modelUsage
	sources := []gin.H{}
	var reply toolReply
	mode := "local_rag"
	preview := planIntent.MatchString(msg) && live && m.Features.IsEnabled(c.Request.Context(), "synergy.dailyReport") && m.Perm.HasAction(c.Request.Context(), u, "synergy.dailyReport", "edit")
	var tool string
	if live && caseIntent.MatchString(msg) {
		tool = "case_search"
	} else if live {
		for _, s := range aiTools {
			if s.match.MatchString(msg) {
				tool = s.name
				break
			}
		}
	}
	switch {
	case (writeIntent.MatchString(msg) || planIntent.MatchString(msg)) && !preview:
		reply.Answer = "请在对应业务页面核对后操作。"
	case tool != "":
		if !streamEvent(c, "status", gin.H{"step": "tool_call", "label": "正在核对业务记录"}) {
			return
		}
		reply, e = m.runTool(c, "chat_stream", tool, toolArgs{Query: msg}, preview)
		if e != nil {
			preview = false
			reply = toolReply{Answer: "暂时无法读取该项记录。"}
			if e == errToolDenied {
				reply.Answer = errToolDenied.Error()
			}
		} else {
			mode = "tool_rag"
			for _, r := range reply.Items {
				title := ""
				for _, key := range []string{"title", "name", "customerName", "brand", "model"} {
					if v, ok := r[key].(string); ok {
						title = v
						break
					}
				}
				if title != "" {
					sources = append(sources, gin.H{"title": title, "type": tool, "id": r["id"]})
				}
			}
		}
	case preview:
		reply.AuditID, e = m.auditTool(c, "chat_stream", "work_plan_preview", 0, time.Now(), false, true)
		if e != nil {
			preview = false
			reply.Answer = "暂时无法生成计划，请稍后重试。"
		} else {
			reply.Answer = "请确认工作计划。"
		}
	default:
		hits, _, err := m.search(c, u, agent.ID, redact(msg), articles, 5)
		reply.Answer = "未找到相关知识。"
		if err == nil && len(hits) > 0 {
			reply.Answer = hits[0].Content
			for _, v := range hits {
				sources = append(sources, gin.H{"title": m.safeToolText(c, v.Title), "type": "knowledge", "id": v.ID})
			}
		} else if kb, ok := m.matchBuiltInKnowledge(db, u, agent.ID, msg); ok && (!onlyKnowledge(prompt) || kb.AgentID == agent.ID) {
			reply.Answer = kb.Answer
			sources = append(sources, gin.H{"title": kb.Title, "type": "knowledge", "id": kb.ID})
		}
		if err == nil && (!onlyKnowledge(prompt) || len(hits) > 0) && (len(hits) == 0 || hits[0].Visibility == "public") && restrictedReason(nil, &shared.AuthUser{}, msg) == "" {
			if answer, _ := m.modelAnswer(c.Request.Context(), db, modelTransport, prompt, msg, hits, u, &usage); answer != "" && restrictedReason(db, u, answer) == "" {
				reply.Answer = answer
				mode = "custom_api"
			}
		}
		reply.Answer = m.safeToolText(c, reply.Answer)
	}
	// 只有经过完整敏感信息检查的文本才可分段送出。
	chars := []rune(reply.Answer)
	for len(chars) > 0 {
		n := min(12, len(chars))
		if !streamEvent(c, "delta", gin.H{"text": string(chars[:n])}) {
			return
		}
		chars = chars[n:]
	}
	if reply.Widget != "" && !streamEvent(c, "widget", gin.H{"type": reply.Widget, "items": reply.Items}) {
		return
	}
	if preview && reply.AuditID != "" {
		day := time.Now().In(quotaZone)
		if strings.Contains(msg, "明天") || strings.Contains(msg, "明日") {
			day = day.AddDate(0, 0, 1)
		}
		title := m.safeToolText(c, msg)
		if runes := []rune(title); len(runes) > 100 {
			title = string(runes[:100])
		}
		if !streamEvent(c, "action_confirm", gin.H{"actionId": uuid.NewString(), "auditId": reply.AuditID, "title": "创建工作计划", "summary": title, "method": "POST", "endpoint": "/api/v1/synergy/work-plans", "payload": gin.H{"title": title, "date": day.Format(time.DateOnly), "targetMonth": day.Format("2006-01")}}) {
			return
		}
	}
	used, limit, _ := tenantTokens(db, shared.TenantOf(c), quotaDay(), false)
	streamEvent(c, "done", gin.H{"mode": mode, "tokensUsed": usage.Total, "quotaRemaining": max(0, limit-used), "sources": sources})
}
