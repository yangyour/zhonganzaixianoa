package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
)

const exchange = "zhonganoa.workflow.events"

type workflowEvent struct {
	MessageID  string
	RoutingKey string
	Body       []byte
}

// 终审和事件共用事务。下游模块关闭时保留终审记录，跳过该模块的业务操作。
func (s *Service) record(tx *gorm.DB, i *Instance) (*workflowEvent, error) {
	var t Template
	if err := tx.Select("feature_key").Take(&t, "code=?", i.TemplateCode).Error; err != nil {
		return nil, err
	}
	enabled := func(key string) bool {
		return s.deps.Features == nil || s.deps.Features.IsEnabled(tx.Statement.Context, key)
	}
	operations := []string{}
	if enabled(t.FeatureKey) {
		op := map[string]string{
			"wf_client_apply":      "basics.upDataClientByOwner",
			"wf_stock_in":          "commerce.updatedProductInfo",
			"wf_purchase_contract": "commerce.updateFinalPayEndDate",
			"wf_sales_contract":    "commerce.updateDataChannelRecipient",
			"wf_price_approval":    "sales.unlockContract",
			"wf_receipt_check":     "commerce.applyReceipt",
			"wf_pay_check":         "commerce.applyPayment",
		}[i.TemplateCode]
		if i.TemplateCode == "wf_delivery" && i.RelatedBizType == "delivery" {
			op = "consign.deliveryApproval"
		}
		if op == "" {
			op = i.TemplateCode + ".approved"
		}
		operations = append(operations, op)
		if i.TemplateCode == "wf_sales_contract" && enabled("consign.pmpDelivery") {
			operations = append(operations, "consign.pmpDelivery")
		}
	}
	body, err := json.Marshal(map[string]any{"event": "workflow.approved", "instanceId": i.ID, "instanceNo": i.InstanceNo,
		"templateCode": i.TemplateCode, "relatedBizType": i.RelatedBizType, "relatedBizId": i.RelatedBizID,
		"amount": i.Amount, "operations": operations})
	if err != nil {
		return nil, err
	}
	if err := tx.Exec("INSERT INTO wf_writeback_events(instance_id,payload) VALUES (?,?::jsonb)", i.ID, string(body)).Error; err != nil {
		return nil, err
	}
	return &workflowEvent{i.ID, "zhonganoa.workflow.approved", body}, nil
}

func reminder(i *Instance, t *Task, entry ApprovalLog) (*workflowEvent, error) {
	body, err := json.Marshal(map[string]any{"event": "workflow.urge", "instanceId": i.ID, "taskId": t.ID,
		"actorId": entry.ActorID, "assigneeId": t.AssigneeID, "logId": entry.ID})
	if err != nil {
		return nil, err
	}
	return &workflowEvent{fmt.Sprintf("urge-%d", entry.ID), "zhonganoa.workflow.urge", body}, nil
}

// 提交后才投递。确认失败时事件仍保留在表中，消费者可按 MessageId 去重。
func (s *Service) publish(e workflowEvent) {
	if s.deps.RabbitMQ == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := s.send(ctx, e); err != nil {
		log.Printf("workflow event %s remains unpublished: %v", e.MessageID, err)
		return
	}
	if e.RoutingKey != "zhonganoa.workflow.approved" {
		return
	}
	if err := s.deps.DB.WithContext(ctx).Exec("UPDATE wf_writeback_events SET published_at=now() WHERE instance_id=?", e.MessageID).Error; err != nil {
		log.Printf("workflow acknowledgement %s: %v", e.MessageID, err)
	}
}
func (s *Service) send(ctx context.Context, e workflowEvent) error {
	if s.deps.RabbitMQ.Config.Vhost != "/zhonganoa" {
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
	confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, exchange, e.RoutingKey, false, false, amqp.Publishing{
		MessageId: e.MessageID, ContentType: "application/json", DeliveryMode: amqp.Persistent, Body: e.Body})
	if err != nil {
		return err
	}
	ack, err := confirm.WaitContext(ctx)
	if err != nil {
		return err
	}
	if !ack {
		return errors.New("workflow message not acknowledged")
	}
	return nil
}
