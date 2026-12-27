package worker

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"log"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/shared"
)

const (
	workflowQueue = "zhonganoa.workflow.events"
	commerceQueue = "zhonganoa.commerce.urge"
	kickoffQueue  = "zhonganoa.delivery.kickoff.email"
	replyQueue    = "zhonganoa.wecom.ticket.reply"
)

func StartDispatcher(ctx context.Context, d *shared.Deps) {
	if d == nil || d.DB == nil || d.RabbitMQ == nil || d.RabbitMQ.Config.Vhost != "/zhonganoa" {
		return
	}
	go mailLoop(ctx, d.DB)
	for ctx.Err() == nil && !d.RabbitMQ.IsClosed() {
		consume(ctx, d)
		if ctx.Err() != nil {
			return
		}
		log.Print("通知队列连接中断")
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func consume(ctx context.Context, d *shared.Deps) {
	ch, err := d.RabbitMQ.Channel()
	if err != nil {
		return
	}
	defer ch.Close()
	streams, err := subscribe(ctx, ch, [4]string{workflowQueue, commerceQueue, kickoffQueue, replyQueue})
	if err != nil {
		return
	}
	for {
		var msg amqp.Delivery
		var ok bool
		select {
		case <-ctx.Done():
			return
		case msg, ok = <-streams[0]:
		case msg, ok = <-streams[1]:
		case msg, ok = <-streams[2]:
		case msg, ok = <-streams[3]:
		}
		if !ok {
			return
		}
		work, stop := context.WithTimeout(ctx, 10*time.Second)
		err = dispatch(d.DB.WithContext(work), msg.ConsumerTag, msg)
		stop()
		if err != nil {
			// 事务失败时重新入队。退出本轮消费，防止数据库故障时连续空转。
			_ = msg.Nack(false, true)
			return
		}
		if msg.Ack(false) != nil {
			return
		}
	}
}

func subscribe(ctx context.Context, ch *amqp.Channel, names [4]string) ([4]<-chan amqp.Delivery, error) {
	var streams [4]<-chan amqp.Delivery
	if err := ch.ExchangeDeclare(names[0], "topic", true, false, false, false, nil); err != nil {
		return streams, err
	}
	if err := ch.Qos(8, 0, false); err != nil {
		return streams, err
	}
	for _, name := range names {
		if _, err := ch.QueueDeclare(name, true, false, false, false, nil); err != nil {
			return streams, err
		}
	}
	if err := ch.QueueBind(names[0], "#", names[0], false, nil); err != nil {
		return streams, err
	}
	for i, name := range names {
		stream, err := ch.ConsumeWithContext(ctx, name, name, false, false, false, false, nil)
		if err != nil {
			return streams, err
		}
		streams[i] = stream
	}
	return streams, nil
}

type eventBody struct {
	Event, InstanceID, TaskID, ContractID, Node, OrderID, BatchID, TicketID string
}

type recipient struct{ ID, MailTarget string }
type notice struct{ event, category, title, content, bizType, bizID, path string }

func resolve(db *gorm.DB, queue string, b eventBody) (notice, []recipient, error) {
	var n notice
	var recipients []recipient
	users := db.Table("sys_users u").Select("u.id,u.id AS mail_target").Where("u.status='active'")
	switch queue {
	case workflowQueue:
		n = notice{b.Event, "workflow", "", "", "workflow", b.InstanceID, "/workflow-center/my-workflow"}
		switch b.Event {
		case "workflow.approved":
			n.title = "流程已通过"
			users = users.Joins("JOIN wf_instances i ON i.initiator_id IN (u.id,regexp_replace(u.id,'^user:',''))").Where("i.id=? AND i.status='APPROVED'", b.InstanceID)
		case "workflow.cc", "workflow.urge":
			n.title, n.path = "有新的传阅", "/workflow-center/my-unread-workitem"
			kind := "CC"
			if b.Event == "workflow.urge" {
				kind = "APPROVE"
				n.category, n.title, n.path = "urge", "审批催办", "/workflow-center/my-unfinished-workitem"
			}
			// 待办可能已转派，始终按当前任务归属投递。
			users = users.Joins("JOIN wf_tasks t ON t.assignee_id IN (u.id,regexp_replace(u.id,'^user:',''))").
				Where("t.id=? AND t.instance_id=? AND t.state='PENDING' AND t.task_type=?", b.TaskID, b.InstanceID, kind)
		default:
			return notice{}, nil, nil
		}
		n.content = "流程编号 " + b.InstanceID
	case commerceQueue:
		n = notice{"commerce.urge", "urge", "合同催办", b.Node, "salesContract", b.ContractID, "/application/commerce/contractsOverview"}
		users = users.Joins("JOIN com_sales_contracts s ON s.owner_id=u.id").Where("s.id=?", b.ContractID)
	case kickoffQueue:
		n = notice{"delivery.kickoff", "system", "项目启动会通知", "请确认项目启动安排", "delivery", b.OrderID, "/application/consign/projectDeliveryOverview"}
		// 仅信任已登记的批次收件人。外部联系人没有站内账号，邮件只引用登记记录 ID。
		err := db.Raw(`SELECT coalesce(u.id,'') AS id,'stakeholder:'||s.id AS mail_target
 FROM del_pmp_stakeholders s LEFT JOIN sys_users u ON lower(u.email)=lower(s.email) AND u.status='active'
 WHERE s.order_id=? AND s.batch_id=? AND s.status IN ('queued','pending') AND s.email<>''`, b.OrderID, b.BatchID).Scan(&recipients).Error
		return n, recipients, err
	case replyQueue:
		n = notice{"wecom.ticket.reply", "alert", "工单有新回复", "请查看工单处理记录", "ticket400", b.TicketID, "/application/consign/serviceManagementOverview"}
		users = users.Joins("JOIN srv_tickets_400 t ON t.assignee_id=u.id").Where("t.id=?", b.TicketID)
	default:
		return notice{}, nil, nil
	}
	err := users.Scan(&recipients).Error
	return n, recipients, err
}

func dispatch(db *gorm.DB, queue string, msg amqp.Delivery) error {
	key := msg.MessageId
	if key == "" {
		key = fmt.Sprintf("%x", sha256.Sum256(msg.Body))
	}
	key = queue + ":" + key
	return db.Transaction(func(tx *gorm.DB) error {
		var b eventBody
		if json.Unmarshal(msg.Body, &b) != nil {
			return record(tx, key, "rabbitmq", queue, "", "failed", "消息格式无效")
		}
		n, receivers, err := resolve(tx, queue, b)
		if err != nil {
			return err
		}
		if n.event == "" || n.bizID == "" {
			return record(tx, key, "rabbitmq", queue, "", "failed", "事件类型或业务编号无效")
		}
		var settings org.Settings
		if err := tx.Select("general").First(&settings, 1).Error; err != nil {
			return err
		}
		notify, _ := settings.General["notify"].(map[string]any)
		if len(receivers) == 0 {
			return record(tx, key, "inApp", n.event, "", "skipped", "无有效接收人或任务已处理")
		}
		for _, r := range receivers {
			if r.ID != "" {
				status, detail := "delivered", ""
				if notify["inApp"] == false {
					status, detail = "skipped", "站内通知已关闭"
				} else {
					if err := tx.Exec(`INSERT INTO sys_notifications(id,user_id,category,title,content,biz_type,biz_id,link_path,dedupe_key)
 VALUES(gen_random_uuid()::text,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,dedupe_key) WHERE dedupe_key<>'' DO NOTHING`,
						r.ID, n.category, n.title, n.content, n.bizType, n.bizID, n.path, key).Error; err != nil {
						return err
					}
				}
				if err := record(tx, key, "inApp", n.event, r.ID, status, detail); err != nil {
					return err
				}
			}
			if notify["email"] == true || queue == kickoffQueue {
				status, detail := "pending", ""
				if notify["email"] != true {
					status, detail = "skipped", "邮件通知已关闭"
				}
				if err := record(tx, key, "email", n.event, r.MailTarget, status, detail); err != nil {
					return err
				}
			}
		}
		if queue == replyQueue {
			if notify["wecom"] != true {
				return record(tx, key, "wecom", n.event, b.TicketID, "skipped", "企微通知已关闭")
			}
			return record(tx, key, "wecom", n.event, b.TicketID, "failed", "未获得企微送达回执")
		}
		return nil
	})
}

func record(db *gorm.DB, key, channel, event, target, status, detail string) error {
	id := fmt.Sprintf("%x", sha256.Sum256([]byte(key+"\x00"+channel+"\x00"+target)))
	return db.Exec(`INSERT INTO sys_notification_deliveries(id,channel,event_type,target,status,detail)
 VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`, id, channel, event, target, status, detail).Error
}
