package hrai

import (
	"fmt"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/shared"
)

// 对齐流程中心待办。历史任务可能仍记录旧受托人，每次都按原处理人和当前有效委托判定。
func (m module) todoReply(c *gin.Context, u *shared.AuthUser) (gin.H, error) {
	ids := []string{}
	for _, v := range []string{u.ID, u.Username} {
		if name := strings.TrimPrefix(strings.TrimSpace(v), "user:"); name != "" {
			ids = append(ids, name, "user:"+name)
		}
	}
	db := m.db(c)
	var rows []struct {
		ID, Title, TemplateName, Initiator string
		CreatedAt                          time.Time
		Total                              int
	}
	err := db.Raw(`SELECT t.id,i.title,i.template_name,i.initiator_name AS initiator,t.created_at,count(*) OVER() AS total
      FROM wf_tasks t JOIN wf_instances i ON t.instance_id=i.id
      WHERE t.state='PENDING' AND t.task_type='APPROVE'
        AND (coalesce(nullif(t.delegated_from,''),t.assignee_id) IN ? OR EXISTS (
          SELECT 1 FROM wf_delegations d WHERE d.delegatee_id IN ? AND d.active
            AND current_date BETWEEN d.start_date AND d.end_date
            AND regexp_replace(d.delegator_id,'^user:','')=regexp_replace(coalesce(nullif(t.delegated_from,''),t.assignee_id),'^user:','')
            AND (d.scope_templates='[]'::jsonb OR jsonb_exists(d.scope_templates,i.template_code))))
      ORDER BY t.created_at DESC,t.id LIMIT 5`, ids, ids).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	items := make([]gin.H, 0, len(rows))
	total := 0
	for _, row := range rows {
		total = row.Total
		title := redact(row.Title)
		if restrictedReason(db, u, title) != "" {
			title = row.TemplateName
		}
		items = append(items, gin.H{"id": row.ID, "title": title, "templateName": row.TemplateName, "initiator": redact(row.Initiator), "receivedAt": row.CreatedAt, "status": "待处理"})
	}
	answer := fmt.Sprintf("你有 %d 项待办审批。", total)
	return gin.H{"answer": answer, "content": answer, "mode": "live_todo", "sourceTag": "我的待办", "hitCount": total,
		"widget":  gin.H{"type": "todo_tasks_list", "items": items},
		"actions": []gin.H{{"label": "查看待办", "type": "navigate", "target": "/workflow-center/my-unfinished-workitem"}}}, nil
}
