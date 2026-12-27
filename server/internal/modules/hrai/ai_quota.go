package hrai

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var quotaZone = time.FixedZone("Asia/Shanghai", 8*3600)

func quotaDay() string { return time.Now().In(quotaZone).Format(time.DateOnly) }

type modelUsage struct {
	Prompt     int64 `json:"prompt_tokens"`
	Completion int64 `json:"completion_tokens"`
	Total      int64 `json:"total_tokens"`
}

func tenantTokens(db *gorm.DB, id, day string, lock bool) (used, limit int64, err error) {
	q := db.Table("sys_tenants").Select("daily_ai_token_limit").Where("id=?", id)
	if lock {
		q = q.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	if err = q.Row().Scan(&limit); err != nil {
		return
	}
	err = db.Table("ai_token_usage_daily").Select("coalesce(sum(total_tokens),0)").Where("tenant_id=? AND usage_date=?", id, day).Row().Scan(&used)
	return
}

// 只在预留额度时锁定租户行，外部请求结束后按供应商用量结算。
func reserveTokens(db *gorm.DB, u *shared.AuthUser, day string, want int64) (bool, error) {
	allowed := false
	id := shared.TenantID(u.TenantID)
	err := db.Transaction(func(tx *gorm.DB) error {
		used, limit, err := tenantTokens(tx, id, day, true)
		if err != nil {
			return err
		}
		allowed = limit-used >= want
		calls, blocked := 1, 0
		if !allowed {
			want, calls, blocked = 0, 0, 1
		}
		return tx.Exec(`INSERT INTO ai_token_usage_daily(tenant_id,usage_date,user_id,total_tokens,call_count,blocked_count,updated_at)
 VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant_id,usage_date,user_id) DO UPDATE SET
 total_tokens=ai_token_usage_daily.total_tokens+excluded.total_tokens,
 call_count=ai_token_usage_daily.call_count+excluded.call_count,
 blocked_count=ai_token_usage_daily.blocked_count+excluded.blocked_count,updated_at=excluded.updated_at`, id, day, u.ID, want, calls, blocked, time.Now()).Error
	})
	return allowed, err
}

func settleTokens(db *gorm.DB, u *shared.AuthUser, day string, reserved int64, v modelUsage) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(db.Statement.Context), 3*time.Second)
	defer cancel()
	return db.WithContext(ctx).Exec(`UPDATE ai_token_usage_daily SET prompt_tokens=prompt_tokens+?,
 completion_tokens=completion_tokens+?,total_tokens=total_tokens+?,updated_at=?
 WHERE tenant_id=? AND usage_date=? AND user_id=?`, v.Prompt, v.Completion, v.Total-reserved, time.Now(), shared.TenantID(u.TenantID), day, u.ID).Error
}

func (m module) usageSummary(c *gin.Context) {
	db, u := m.db(c), shared.CurrentUser(c)
	id := shared.TenantOf(c)
	now := time.Now().In(quotaZone)
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, quotaZone)
	used, limit, err := tenantTokens(db, id, start.Format(time.DateOnly), false)
	if err != nil {
		result(c, nil, err)
		return
	}
	q := db.Table("ai_tool_audit_logs").Where("tenant_id=? AND created_at>=? AND created_at<?", id, start, start.AddDate(0, 0, 1))
	if !u.IsAdmin {
		q = q.Where("user_id=?", u.ID)
	}
	var calls, adopted int64
	if err = q.Select("count(*),count(CASE WHEN action_adopted THEN 1 END)").Row().Scan(&calls, &adopted); err != nil {
		result(c, nil, err)
		return
	}
	pct := func(a, b int64) float64 {
		if b == 0 {
			return 0
		}
		return 100 * float64(a) / float64(b)
	}
	response.OK(c, gin.H{"todayTokensUsed": used, "dailyTokenLimit": limit, "usagePct": pct(used, limit), "toolCallsToday": calls, "adoptedCount": adopted, "adoptionRatePct": pct(adopted, calls), "mcpEndpointPath": "/api/v1/ai/mcp"})
}

func (m module) auditTool(c *gin.Context, channel, name string, n int, started time.Time, failed, preview bool) (string, error) {
	id := uuid.NewString()
	// 仅保留确认标记，问题、参数、模型输出和业务原文都不进审计。
	metadata := "{}"
	if preview {
		metadata = `{"preview":true}`
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 3*time.Second)
	defer cancel()
	err := m.db(c).WithContext(ctx).Table("ai_tool_audit_logs").Create(map[string]any{
		"id": id, "tenant_id": shared.TenantOf(c), "user_id": shared.CurrentUser(c).ID, "channel": channel, "tool_name": name,
		"row_count": n, "args_redacted_json": metadata, "duration_ms": time.Since(started).Milliseconds(), "is_error": failed, "created_at": time.Now(),
	}).Error
	return id, err
}

func (m module) adopt(c *gin.Context) {
	q := m.db(c).Table("ai_tool_audit_logs").Where("tenant_id=? AND user_id=? AND id=? AND channel='chat_stream' AND NOT is_error", shared.TenantOf(c), shared.CurrentUser(c).ID, c.Param("id"))
	if q.Dialector.Name() == "postgres" {
		q = q.Where("args_redacted_json @> ?::jsonb", `{"preview":true}`)
	} else {
		q = q.Where("args_redacted_json=?", `{"preview":true}`)
	}
	result(c, gin.H{"adopted": true}, changed(q.Update("action_adopted", true)))
}
