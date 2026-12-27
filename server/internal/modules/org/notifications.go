package org

import (
	"math"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

type notificationItem struct {
	ID        string    `json:"id"`
	Category  string    `json:"category"`
	Title     string    `json:"title"`
	Content   string    `json:"content"`
	BizType   string    `json:"bizType"`
	BizID     string    `json:"bizId"`
	LinkPath  string    `json:"linkPath"`
	IsRead    bool      `json:"isRead"`
	CreatedAt time.Time `json:"createdAt"`
}

func pageLimit(c *gin.Context, fallback string) (int, error) {
	n, err := strconv.Atoi(c.DefaultQuery("limit", fallback))
	if err != nil || n < 1 || n > 500 {
		return 0, bad("条数须为 1 至 500")
	}
	return n, nil
}

func notifications(db *gorm.DB, c *gin.Context) (any, error) {
	limit, err := pageLimit(c, "50")
	if err != nil {
		return nil, err
	}
	only, err := strconv.ParseBool(c.DefaultQuery("unreadOnly", "false"))
	if err != nil {
		return nil, bad("未读筛选无效")
	}
	user := shared.CurrentUser(c).ID
	var unread int64
	if err := db.Table("sys_notifications").Where("user_id=? AND NOT is_read", user).Count(&unread).Error; err != nil {
		return nil, err
	}
	q := db.Table("sys_notifications").Where("user_id=?", user)
	switch category := c.Query("category"); category {
	case "":
	case "workflow", "urge", "alert", "system":
		q = q.Where("category=?", category)
	default:
		return nil, bad("通知分类无效")
	}
	if only {
		q = q.Where("NOT is_read")
	}
	rows := []notificationItem{}
	err = q.Select("id,category,title,content,biz_type,biz_id,link_path,is_read,created_at").Order("created_at DESC,id DESC").Limit(limit).Scan(&rows).Error
	return gin.H{"items": rows, "unreadCount": unread}, err
}

func markRead(db *gorm.DB, c *gin.Context) (any, error) {
	q := db.Table("sys_notifications").Where("user_id=?", shared.CurrentUser(c).ID)
	id := c.Param("id")
	if id != "" {
		q = q.Where("id=?", id)
	} else {
		q = q.Where("NOT is_read")
	}
	r := q.Update("is_read", true)
	if r.Error == nil && id != "" && r.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	return gin.H{"updated": r.RowsAffected}, r.Error
}

type monitorEvent struct {
	ID         string    `json:"id"`
	Source     string    `json:"source"`
	EventType  string    `json:"eventType"`
	Channel    string    `json:"channel"`
	Target     string    `json:"target"`
	InstanceID string    `json:"instanceId,omitempty"`
	BizType    string    `json:"bizType,omitempty"`
	BizID      string    `json:"bizId,omitempty"`
	Status     string    `json:"status"`
	RetryCount int       `json:"retryCount"`
	LastError  string    `json:"lastError"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

func monitorEvents(db *gorm.DB, c *gin.Context) (any, error) {
	limit, err := pageLimit(c, "80")
	if err != nil {
		return nil, err
	}
	rows := []monitorEvent{}
	err = db.Raw(`SELECT message_id AS id,'workflow' AS source,payload->>'event' AS event_type,'RabbitMQ' AS channel,
 instance_id AS target,instance_id,payload->>'relatedBizType' AS biz_type,payload->>'relatedBizId' AS biz_id,
 CASE WHEN published_at IS NOT NULL THEN 'sent' WHEN discarded_at IS NOT NULL THEN 'discarded'
 WHEN attempts>0 THEN 'failed' ELSE 'pending' END AS status,greatest(attempts-1,0) AS retry_count,
 CASE WHEN attempts>0 AND published_at IS NULL AND discarded_at IS NULL THEN '消息未确认入队' ELSE '' END AS last_error,
 created_at,coalesce(published_at,discarded_at,attempted_at,created_at) AS updated_at FROM wf_event_outbox
 UNION ALL
 SELECT id,'notification',event_type,channel,target,'','','',status,0,detail,created_at,created_at
 FROM sys_notification_deliveries ORDER BY updated_at DESC,id DESC LIMIT ?`, limit).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	var success, failed, pending, skipped int
	for _, v := range rows {
		switch v.Status {
		case "sent", "delivered", "success":
			success++
		case "failed", "error":
			failed++
		case "skipped", "discarded":
			skipped++
		default:
			pending++
		}
	}
	rate := 100.0
	if n := len(rows) - skipped; n > 0 {
		rate = math.Round(float64(success)*1000/float64(n)) / 10
	}
	return gin.H{"items": rows, "summary": gin.H{"total": len(rows), "successCount": success, "failedCount": failed, "pendingCount": pending, "skippedCount": skipped, "successRate": rate}}, nil
}
