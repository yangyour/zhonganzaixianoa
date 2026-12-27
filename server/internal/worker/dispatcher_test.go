package worker

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/shared"
)

func TestNoRabbitMQ(t *testing.T) {
	StartDispatcher(context.Background(), &shared.Deps{})
}

func TestBrokerRouting(t *testing.T) {
	if os.Getenv("B2_TEST_RABBITMQ") != "1" {
		t.Skip("set B2_TEST_RABBITMQ=1 on the development host")
	}
	cfg := config.Load()
	if cfg.RabbitMQVHost != "/zhonganoa" {
		t.Fatal("unexpected virtual host")
	}
	conn, err := infra.ConnectRabbitMQ(cfg)
	if err != nil {
		t.Fatal("broker unavailable")
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		t.Fatal(err)
	}
	defer ch.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	var names [4]string
	prefix := fmt.Sprintf("zhonganoa.b2.test.%d.", time.Now().UnixNano())
	for i := range names {
		names[i] = fmt.Sprintf("%s%d", prefix, i)
	}
	defer func() {
		cleanup, err := conn.Channel()
		if err != nil {
			t.Error(err)
			return
		}
		defer cleanup.Close()
		for _, name := range names {
			if _, err := cleanup.QueueDelete(name, false, false, false); err != nil {
				t.Error(err)
			}
		}
		if err := cleanup.ExchangeDelete(names[0], false, false); err != nil {
			t.Error(err)
		}
	}()
	streams, err := subscribe(ctx, ch, names)
	if err != nil {
		t.Fatal(err)
	}
	if err = ch.Confirm(false); err != nil {
		t.Fatal(err)
	}
	for i, name := range names {
		exchange, key := "", name
		if i == 0 {
			exchange, key = names[0], "zhonganoa.workflow.urge"
		}
		confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, exchange, key, true, false, amqp.Publishing{MessageId: name, Body: []byte("{}")})
		if err != nil {
			t.Fatal(err)
		}
		if ack, err := confirm.WaitContext(ctx); err != nil || !ack {
			t.Fatal("publisher confirm failed", err)
		}
		select {
		case msg := <-streams[i]:
			if msg.ConsumerTag != name || msg.MessageId != name || msg.Ack(false) != nil {
				t.Fatal("delivery mismatch")
			}
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
}

func TestNotificationDispatch(t *testing.T) {
	if os.Getenv("B2_TEST_POSTGRES") != "1" {
		t.Skip("set B2_TEST_POSTGRES=1 on the development host")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" {
		t.Fatal("unexpected database")
	}
	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx := db.Begin()
	defer tx.Rollback()
	exec := func(sql string) {
		t.Helper()
		if err := tx.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	schema := fmt.Sprintf("b2_worker_%d", time.Now().UnixNano())
	exec("CREATE SCHEMA " + schema + "; SET LOCAL search_path=" + schema)
	raw, err := os.ReadFile("../../migrations/053_runtime_config_bridge.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(string(raw))
	exec(`CREATE TABLE sys_settings(id integer PRIMARY KEY,general jsonb);
 INSERT INTO sys_settings VALUES(1,'{"notify":{"email":true}}');
 CREATE TABLE sys_users(id text,status text,email text);
 INSERT INTO sys_users VALUES('user:a','active','a@example.invalid'),('user:b','active','b@example.invalid');
 CREATE TABLE wf_instances(id text,initiator_id text,status text);
 INSERT INTO wf_instances VALUES('i','a','APPROVED');
 CREATE TABLE wf_tasks(id text,instance_id text,assignee_id text,state text,task_type text);
 INSERT INTO wf_tasks VALUES('t','i','user:b','PENDING','CC');
 CREATE TABLE com_sales_contracts(id text,owner_id text);
 INSERT INTO com_sales_contracts VALUES('c','user:a');
 CREATE TABLE srv_tickets_400(id text,assignee_id text);
 INSERT INTO srv_tickets_400 VALUES('s','user:b');
 CREATE TABLE del_pmp_stakeholders(id text,order_id text,batch_id text,email text,status text);
 INSERT INTO del_pmp_stakeholders VALUES('r','o','batch','a@example.invalid','queued')`)
	for _, item := range []struct{ queue, body string }{
		{workflowQueue, `{"event":"workflow.approved","instanceId":"i"}`},
		{workflowQueue, `{"event":"workflow.cc","instanceId":"i","taskId":"t","assigneeId":"user:a"}`},
		{commerceQueue, `{"contractId":"c","node":"发运"}`},
		{kickoffQueue, `{"orderId":"o","batchId":"batch"}`},
		{replyQueue, `{"ticketId":"s"}`},
		{replyQueue, "invalid"},
	} {
		for range 2 {
			if err := dispatch(tx, item.queue, amqp.Delivery{Body: []byte(item.body)}); err != nil {
				t.Fatal(err)
			}
		}
	}
	count := func(table, where string, want int64) {
		t.Helper()
		var n int64
		if err := tx.Table(table).Where(where).Count(&n).Error; err != nil || n != want {
			t.Fatalf("%s: got %d want %d, %v", where, n, want, err)
		}
	}
	count("sys_notifications", "user_id='user:a'", 3)
	count("sys_notifications", "user_id='user:b'", 2)
	count("sys_notification_deliveries", "channel='email' AND status='pending'", 5)
	count("sys_notification_deliveries", "channel='rabbitmq' AND status='failed'", 1)
	count("sys_notification_deliveries", "channel='inApp' AND status='delivered'", 5)
	if ok, err := sendNext(context.Background(), tx); err != nil || !ok {
		t.Fatal("missing email job", err)
	}
	count("sys_notification_deliveries", "channel='email' AND status='failed'", 1)
	exec(`UPDATE sys_settings SET general='{"notify":{"inApp":false,"email":false}}'`)
	if err := dispatch(tx, commerceQueue, amqp.Delivery{MessageId: "new", Body: []byte(`{"contractId":"c"}`)}); err != nil {
		t.Fatal(err)
	}
	count("sys_notifications", "true", 5)
	count("sys_notification_deliveries", "channel='inApp' AND status='skipped'", 1)
}
