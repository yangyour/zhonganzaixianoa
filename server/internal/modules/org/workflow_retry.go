package org

import (
	"context"
	"errors"
	"time"

	"github.com/gin-gonic/gin"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
)

type pendingEvent struct {
	MessageID string
	Event     string
	Body      []byte
	Stale     bool
}

func (m *Module) retryWorkflow(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	db := m.deps.DB.WithContext(ctx)
	id := c.Param("instanceId")
	var instance string
	err := db.Table("wf_instances").Select("id").Where("id=?", id).Take(&instance).Error
	if err != nil {
		respond(c, nil, err)
		return
	}
	sent, failed, err := retryPending(db, id, func(e pendingEvent) error {
		sendCtx, stop := context.WithTimeout(ctx, 3*time.Second)
		defer stop()
		return publishWorkflow(sendCtx, m.deps.RabbitMQ, e)
	})
	if err == nil && failed > 0 {
		response.Fail(c, 503, 50302, "仍有流程消息未确认入队，请稍后重试")
		return
	}
	respond(c, gin.H{"publishedCount": sent}, err)
}

// 与流程模块使用同一行锁、过期条件和 MessageId，避免并发重推或重复触发业务回写。
func retryPending(db *gorm.DB, id string, send func(pendingEvent) error) (int, int, error) {
	var ids []string
	err := db.Table("wf_event_outbox").Where("instance_id=? AND published_at IS NULL AND discarded_at IS NULL", id).
		Order("created_at,message_id").Pluck("message_id", &ids).Error
	if err != nil {
		return 0, 0, err
	}
	sent, failed := 0, 0
	for _, key := range ids {
		err = db.Transaction(func(tx *gorm.DB) error {
			var e pendingEvent
			r := tx.Raw(`SELECT o.message_id,o.payload->>'event' AS event,o.payload::text AS body,
 o.task_id IS NOT NULL AND (t.state<>'PENDING' OR (o.payload->>'event'='workflow.urge' AND
 (i.status<>'RUNNING' OR (t.delegated_from<>'' AND NOT EXISTS (
 SELECT 1 FROM wf_delegations d WHERE d.active AND d.delegator_id=t.delegated_from
 AND d.delegatee_id=t.assignee_id AND CURRENT_DATE BETWEEN d.start_date AND d.end_date
 AND (d.scope_templates='[]'::jsonb OR jsonb_exists(d.scope_templates,i.template_code))))))) AS stale
 FROM wf_event_outbox o JOIN wf_instances i ON i.id=o.instance_id LEFT JOIN wf_tasks t ON t.id=o.task_id
 WHERE o.message_id=? AND o.instance_id=? AND o.published_at IS NULL AND o.discarded_at IS NULL
 FOR UPDATE OF o SKIP LOCKED`, key, id).Scan(&e)
			if r.Error != nil || r.RowsAffected == 0 {
				return r.Error
			}
			if e.Stale {
				return tx.Exec("UPDATE wf_event_outbox SET discarded_at=clock_timestamp() WHERE message_id=?", key).Error
			}
			ok := send(e) == nil
			if err := tx.Exec(`UPDATE wf_event_outbox SET attempts=attempts+1,attempted_at=clock_timestamp(),
 published_at=CASE WHEN ? THEN clock_timestamp() END WHERE message_id=?`, ok, key).Error; err != nil {
				return err
			}
			if !ok {
				failed++
				return nil
			}
			sent++
			if e.Event == "workflow.approved" {
				return tx.Exec("UPDATE wf_writeback_events SET published_at=clock_timestamp() WHERE instance_id=?", id).Error
			}
			return nil
		})
		if err != nil {
			return sent, failed, err
		}
	}
	return sent, failed, nil
}

func publishWorkflow(ctx context.Context, conn *amqp.Connection, e pendingEvent) error {
	const exchange = "zhonganoa.workflow.events"
	if conn == nil || conn.Config.Vhost != "/zhonganoa" {
		return errors.New("流程队列不可用")
	}
	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()
	if err = ch.ExchangeDeclare(exchange, "topic", true, false, false, false, nil); err != nil {
		return err
	}
	if err = ch.Confirm(false); err != nil {
		return err
	}
	returns := ch.NotifyReturn(make(chan amqp.Return, 1))
	confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, exchange, "zhonganoa."+e.Event, true, false, amqp.Publishing{
		MessageId: e.MessageID, ContentType: "application/json", DeliveryMode: amqp.Persistent, Body: e.Body})
	if err != nil {
		return err
	}
	ack, err := confirm.WaitContext(ctx)
	if err != nil {
		return err
	}
	if !ack || len(returns) > 0 {
		return errors.New("流程消息未确认入队")
	}
	return nil
}
