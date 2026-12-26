package hrai

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const erpFeature = "integration.erpFinance"
const erpQueue = "zhonganoa.erp.orders"

func (m module) outbox(c *gin.Context) {
	q := m.db(c).Table("int_erp_sync_outbox").Select("id,biz_type,biz_id,status,retry_count,next_retry_at,last_error,created_at")
	if status := c.Query("status"); status != "" {
		q = q.Where("status=?", status)
	}
	rows, err := records(m.db(c).Table("(?) AS t", q.Order("created_at DESC,id").Limit(200)).Order("t.created_at DESC"))
	result(c, rows, err)
}

func signature(secret string, body []byte) []byte {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return mac.Sum(nil)
}
func FinanceWebhook(deps *shared.Deps) gin.HandlerFunc {
	m := module{deps}
	return func(c *gin.Context) {
		secret := os.Getenv("FINANCE_WEBHOOK_SECRET")
		body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10))
		sig, e := hex.DecodeString(strings.TrimPrefix(c.GetHeader("X-Signature"), "sha256="))
		if err != nil || e != nil || secret == "" || !hmac.Equal(signature(secret, body), sig) {
			response.Unauthorized(c, "签名无效")
			return
		}
		if m.Features == nil || !m.Features.IsEnabled(c.Request.Context(), erpFeature) {
			response.Forbidden(c, "财务同步未开通")
			return
		}
		var in struct {
			ContractID string   `json:"contractId"`
			Received   *float64 `json:"receivedAmount"`
			Invoiced   *float64 `json:"invoicedAmount"`
		}
		if json.Unmarshal(body, &in) != nil || strings.TrimSpace(in.ContractID) == "" || (in.Received == nil && in.Invoiced == nil) || (in.Received != nil && *in.Received < 0) || (in.Invoiced != nil && *in.Invoiced < 0) {
			response.BadRequest(c, "请检查合同与金额")
			return
		}
		// Receipts are cumulative snapshots. Replays and stale deliveries can never
		// increment amounts twice or move them backwards.
		err = m.db(c).Transaction(func(tx *gorm.DB) error {
			var contract struct {
				FinanceSynced                  bool
				ReceivedAmount, InvoicedAmount float64
			}
			if e := tx.Raw("SELECT finance_synced,received_amount,invoiced_amount FROM com_sales_contracts WHERE id=? FOR UPDATE", in.ContractID).Take(&contract).Error; e != nil {
				return e
			}
			changes := map[string]any{}
			if !contract.FinanceSynced {
				changes["finance_synced"] = true
			}
			if in.Received != nil && *in.Received > contract.ReceivedAmount {
				changes["received_amount"] = *in.Received
			}
			if in.Invoiced != nil && *in.Invoiced > contract.InvoicedAmount {
				changes["invoiced_amount"] = *in.Invoiced
			}
			if len(changes) == 0 {
				return nil
			}
			return changed(tx.Table("com_sales_contracts").Where("id=?", in.ContractID).Updates(changes))
		})
		result(c, gin.H{"contractId": in.ContractID, "financeSynced": true}, err)
	}
}

func (m module) retry(c *gin.Context) {
	id := c.Param("id")
	err := changed(m.db(c).Exec("UPDATE int_erp_sync_outbox SET next_retry_at=now(),status='pending' WHERE id=? AND status<>'sent'", id))
	if err == nil && os.Getenv("ERP_API_URL") != "" && os.Getenv("ERP_SIGNING_SECRET") != "" {
		err = m.deliver(c.Request.Context(), id)
	}
	if err != nil {
		result(c, nil, err)
		return
	}
	var status string
	err = m.db(c).Raw("SELECT status FROM int_erp_sync_outbox WHERE id=?", id).Row().Scan(&status)
	result(c, gin.H{"id": id, "status": status}, err)
}

type order struct {
	ID, BizType, BizID, Payload string
	RetryCount                  int
}

func push(ctx context.Context, row order) bool {
	url, secret := os.Getenv("ERP_API_URL"), os.Getenv("ERP_SIGNING_SECRET")
	if url == "" || secret == "" {
		return false
	}
	payload := []byte(row.Payload)
	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(payload))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", row.ID)
	req.Header.Set("X-Signature", hex.EncodeToString(signature(secret, payload)))
	res, err := gatewayClient.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode >= 200 && res.StatusCode < 300
}

// The order ID is stable across crashes after HTTP acceptance and before
// commit. SKIP LOCKED serializes manual and scheduled deliveries per order.
func (m module) deliver(ctx context.Context, id string) error {
	if m.Features == nil || !m.Features.IsEnabled(ctx, erpFeature) {
		return nil
	}
	db := m.DB.WithContext(ctx).Session(&gorm.Session{Logger: logger.Discard})
	return db.Transaction(func(tx *gorm.DB) error {
		var row order
		err := tx.Raw(`SELECT id,biz_type,biz_id,payload_json::text,retry_count FROM int_erp_sync_outbox
 WHERE id=? AND status<>'sent' AND next_retry_at<=now() FOR UPDATE SKIP LOCKED`, id).Row().
			Scan(&row.ID, &row.BizType, &row.BizID, &row.Payload, &row.RetryCount)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		// 订单入队后仍可能撤回，发送前重新检查业务状态，不能把已撤回的单据交给 ERP。
		var eligible bool
		switch row.BizType {
		case "sales":
			err = tx.Raw("SELECT status IN ('已审批','已生效','履约中','已完成') AND NOT erp_synced FROM com_sales_contracts WHERE id=? FOR UPDATE", row.BizID).Row().Scan(&eligible)
		case "purchase":
			err = tx.Raw("SELECT status IN ('已审批','已生效','待入库','待出库','已出库','已完成') FROM com_purchase_orders WHERE id=? FOR UPDATE", row.BizID).Row().Scan(&eligible)
		}
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if !eligible {
			return tx.Exec("UPDATE int_erp_sync_outbox SET status='failed',retry_count=retry_count+1,next_retry_at=now()+interval '1 hour',last_error='单据不存在或当前状态不可推送' WHERE id=?", row.ID).Error
		}
		if !push(ctx, row) {
			delay := min(3600, 15<<min(row.RetryCount, 8))
			return tx.Exec(`UPDATE int_erp_sync_outbox SET status='failed',retry_count=retry_count+1,
 next_retry_at=now()+make_interval(secs=>?),last_error='推送失败' WHERE id=?`, delay, id).Error
		}
		if row.BizType == "sales" {
			if err := changed(tx.Exec("UPDATE com_sales_contracts SET erp_synced=true WHERE id=?", row.BizID)); err != nil {
				return err
			}
		}
		return tx.Exec("UPDATE int_erp_sync_outbox SET status='sent',last_error='' WHERE id=?", row.ID).Error
	})
}

// Outbox is authoritative. Only IDs travel over the existing private vhost.
// A broker outage leaves due rows available for the next polling cycle or direct delivery from PostgreSQL.
func (m module) startERP() {
	if m.DB == nil || m.Features == nil || os.Getenv("ERP_API_URL") == "" || os.Getenv("ERP_SIGNING_SECRET") == "" {
		return
	}
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for range ticker.C {
			ctx, cancel := context.WithTimeout(context.Background(), 14*time.Second)
			if m.Features.IsEnabled(ctx, erpFeature) {
				m.dispatch(ctx, erpQueue)
			}
			cancel()
		}
	}()
}

func (m module) dispatch(ctx context.Context, queue string) {
	var ids []string
	if err := m.DB.WithContext(ctx).Raw("SELECT id FROM int_erp_sync_outbox WHERE status<>'sent' AND next_retry_at<=now() ORDER BY next_retry_at LIMIT 10").Scan(&ids).Error; err != nil {
		return
	}
	if m.RabbitMQ == nil || m.RabbitMQ.IsClosed() {
		for _, id := range ids {
			if ctx.Err() != nil {
				return
			}
			_ = m.deliver(ctx, id)
		}
		return
	}
	if m.Cfg == nil || m.Cfg.RabbitMQVHost != "/zhonganoa" {
		return
	}
	ch, err := m.RabbitMQ.Channel()
	if err != nil {
		return
	}
	defer ch.Close()
	q, err := ch.QueueDeclare(queue, true, false, false, false, nil)
	if err != nil {
		return
	}
	if q.Messages == 0 {
		for _, id := range ids {
			if ch.PublishWithContext(ctx, "", queue, false, false, amqp.Publishing{Body: []byte(id), DeliveryMode: amqp.Persistent}) != nil {
				return
			}
		}
	}
	for i := 0; i < 10 && ctx.Err() == nil; i++ {
		d, ok, err := ch.Get(queue, false)
		if err != nil || !ok {
			return
		}
		if m.deliver(ctx, string(d.Body)) != nil {
			return
		}
		if d.Ack(false) != nil {
			return
		}
	}
}
