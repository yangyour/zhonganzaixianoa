package workflow

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"time"

	"github.com/gin-gonic/gin"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

const exchange = "zhonganoa.workflow.events"

type workflowEvent struct {
	MessageID  string
	RoutingKey string
	Body       []byte
}

// 终审和事件共用事务。下游模块关闭时保留终审记录，跳过该模块的业务操作。
func (s *Service) record(tx *gorm.DB, i *Instance) error {
	var t Template
	if err := tx.Select("feature_key").Take(&t, "code=?", i.TemplateCode).Error; err != nil {
		return err
	}
	enabled := func(key string) bool {
		return s.deps.Features == nil || s.deps.Features.IsEnabled(tx.Statement.Context, key)
	}
	operations := []string{}
	if enabled(t.FeatureKey) {
		// 只描述本事务已完成的绑定单据操作。库存、流水、核销和客户划转由各自业务接口执行。
		if i.RelatedBizID != "" {
			switch i.RelatedBizType {
			case "delivery":
				operations = append(operations, "consign.deliveryApproval")
			case "salesContract":
				operations = append(operations, "commerce.salesContractApproved")
			case "purchaseContract":
				operations = append(operations, "commerce.purchaseContractApproved")
			case "priceApproval":
				operations = append(operations, "sales.priceApproved")
			case "expense":
				operations = append(operations, "synergy.expenseApproved")
			}
		}
	}
	body, err := json.Marshal(map[string]any{"event": "workflow.approved", "instanceId": i.ID, "instanceNo": i.InstanceNo,
		"templateCode": i.TemplateCode, "relatedBizType": i.RelatedBizType, "relatedBizId": i.RelatedBizID,
		"amount": i.Amount, "operations": operations})
	if err != nil {
		return err
	}
	return tx.Exec("INSERT INTO wf_writeback_events(instance_id,payload) VALUES (?,?::jsonb)", i.ID, string(body)).Error
}

// 只在提交之后尝试投递。失败可由管理员指定实例重试，不在启动时批量重放历史业务。
func (s *Service) publish(id string) {
	if s.deps.RabbitMQ == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := s.dispatchPending(ctx, id, s.send); err != nil {
		log.Printf("workflow delivery pending for instance %s", id)
	}
}

func (m *Module) retry(c *gin.Context) {
	if !shared.CurrentUser(c).IsAdmin {
		finish(c, nil, errForbidden)
		return
	}
	db := m.db(c)
	var i Instance
	if err := db.Select("id").Take(&i, "id=?", c.Param("id")).Error; err != nil {
		finish(c, nil, err)
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	n, err := m.service.dispatchPending(ctx, i.ID, m.service.send)
	finish(c, gin.H{"publishedCount": n}, err)
}

// 每条消息单独确认。并发重试跳过正在发送的行；确认后若数据库提交失败，仍用原 MessageId 去重。
func (s *Service) dispatchPending(ctx context.Context, id string, send func(context.Context, workflowEvent) error) (int, error) {
	db := s.deps.DB.WithContext(ctx)
	count := 0
	var failed []string
	var firstErr error
	for {
		var found, published bool
		var deliveryErr error
		err := db.Transaction(func(tx *gorm.DB) error {
			var e workflowEvent
			var stale bool
			query := `SELECT o.message_id,'zhonganoa.'||(o.payload->>'event'),o.payload::text,
              o.task_id IS NOT NULL AND (t.state<>'PENDING' OR
                (o.payload->>'event'='workflow.urge' AND (i.status<>'RUNNING' OR (
                  t.delegated_from<>'' AND NOT EXISTS (
                    SELECT 1 FROM wf_delegations d WHERE d.active AND d.delegator_id=t.delegated_from
                    AND d.delegatee_id=t.assignee_id AND CURRENT_DATE BETWEEN d.start_date AND d.end_date
                    AND (d.scope_templates='[]'::jsonb OR jsonb_exists(d.scope_templates,i.template_code))
                  )
                ))))
              FROM wf_event_outbox o JOIN wf_instances i ON i.id=o.instance_id
              LEFT JOIN wf_tasks t ON t.id=o.task_id
              WHERE o.instance_id=? AND o.published_at IS NULL AND o.discarded_at IS NULL
              `
			args := []any{id}
			// 一条通知无路由时，仍要尝试同实例的其他事件。
			if len(failed) > 0 {
				query += " AND o.message_id NOT IN ?"
				args = append(args, failed)
			}
			err := tx.Raw(query+" ORDER BY o.created_at,o.message_id LIMIT 1 FOR UPDATE OF o SKIP LOCKED", args...).Row().Scan(&e.MessageID, &e.RoutingKey, &e.Body, &stale)
			if errors.Is(err, sql.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			found = true
			if stale {
				return tx.Exec("UPDATE wf_event_outbox SET discarded_at=clock_timestamp() WHERE message_id=?", e.MessageID).Error
			}
			// 为失败状态的数据库提交保留时间。
			sendCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
			defer cancel()
			deliveryErr = send(sendCtx, e)
			published = deliveryErr == nil
			if !published {
				failed = append(failed, e.MessageID)
			}
			if err := tx.Exec(`UPDATE wf_event_outbox SET attempts=attempts+1,attempted_at=clock_timestamp(),
                published_at=CASE WHEN ? THEN clock_timestamp() END WHERE message_id=?`, published, e.MessageID).Error; err != nil {
				return err
			}
			if published && e.RoutingKey == "zhonganoa.workflow.approved" {
				return tx.Exec("UPDATE wf_writeback_events SET published_at=clock_timestamp() WHERE instance_id=?", id).Error
			}
			return nil
		})
		if err != nil {
			return count, err
		}
		if !found {
			return count, firstErr
		}
		if firstErr == nil {
			firstErr = deliveryErr
		}
		if published {
			count++
		}
	}
}

func (s *Service) send(ctx context.Context, e workflowEvent) error {
	if s.deps.RabbitMQ == nil || s.deps.RabbitMQ.Config.Vhost != "/zhonganoa" {
		return errors.New("unexpected workflow vhost")
	}
	ch, err := s.deps.RabbitMQ.Channel()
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
	returned := ch.NotifyReturn(make(chan amqp.Return, 1))
	confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, exchange, e.RoutingKey, true, false, amqp.Publishing{
		MessageId: e.MessageID, ContentType: "application/json", DeliveryMode: amqp.Persistent, Body: e.Body})
	if err != nil {
		return err
	}
	ack, err := confirm.WaitContext(ctx)
	if err != nil {
		return err
	}
	// 无路由时 RabbitMQ 先 basic.return 再 ack，不能将该确认视为成功。
	select {
	case <-returned:
		return errors.New("workflow message unroutable")
	default:
	}
	if !ack {
		return errors.New("workflow message not acknowledged")
	}
	return nil
}
