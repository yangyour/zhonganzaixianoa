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
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/modules/org"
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

// Keep amounts as decimal strings up to the NUMERIC(18,2) update.
var financeAmount = regexp.MustCompile(`^[0-9]{1,16}(\.[0-9]{1,2})?$`)

const salesReady = "status IN ('已审批','已生效','履约中','已完成')"
const purchaseReady = "status IN ('已审批','已生效','待入库','待出库','已出库','已完成')"

func FinanceWebhook(deps *shared.Deps) gin.HandlerFunc {
	m := module{deps}
	return func(c *gin.Context) {
		secret := os.Getenv("FINANCE_WEBHOOK_SECRET")
		var db *gorm.DB
		if m.DB != nil {
			db = m.DB.WithContext(c.Request.Context())
		}
		if cfg, err := org.LoadExternalGateway(db, "财税同步"); err != nil {
			secret = ""
		} else if cfg != nil {
			secret = cfg.Secret
		}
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
			ContractID string       `json:"contractId"`
			PurchaseID string       `json:"purchaseOrderId"`
			Received   *json.Number `json:"receivedAmount"`
			Paid       *json.Number `json:"paidAmount"`
			Invoiced   *json.Number `json:"invoicedAmount"`
		}
		if json.Unmarshal(body, &in) != nil {
			response.BadRequest(c, "请检查单据与金额")
			return
		}
		table, ready, col, id, amount := "com_sales_contracts", salesReady, "received_amount", strings.TrimSpace(in.ContractID), in.Received
		data := gin.H{"contractId": id, "financeSynced": true}
		if po := strings.TrimSpace(in.PurchaseID); po != "" {
			table, ready, col, id, amount = "com_purchase_orders", purchaseReady, "paid_amount", po, in.Paid
			data["purchaseOrderId"] = id
		}
		if id == "" || (amount == nil && in.Invoiced == nil) || (table == "com_sales_contracts" && in.Paid != nil) || (table == "com_purchase_orders" && in.Received != nil) {
			response.BadRequest(c, "请检查单据与金额")
			return
		}
		changes := map[string]any{"finance_synced": true}
		for name, value := range map[string]*json.Number{col: amount, "invoiced_amount": in.Invoiced} {
			if value == nil {
				continue
			}
			if !financeAmount.MatchString(value.String()) {
				response.BadRequest(c, "金额最多保留两位小数")
				return
			}
			changes[name] = gorm.Expr("greatest("+name+",?::numeric)", value.String())
		}
		// 累计快照分别取最大值。锁定同一业务单据，过期或重复回执不产生更新。
		err = m.db(c).Transaction(func(tx *gorm.DB) error {
			q := tx.Table(table).Where("id=?", id)
			if table == "com_purchase_orders" && data["contractId"] != "" {
				q = q.Where("contract_id=?", data["contractId"])
			}
			var state struct{ Ready, Synced, Advanced bool }
			if e := q.Select(ready+" AS ready,finance_synced AS synced,coalesce(?::numeric>"+col+",false) OR coalesce(?::numeric>invoiced_amount,false) AS advanced", amount, in.Invoiced).
				Clauses(clause.Locking{Strength: "UPDATE"}).Take(&state).Error; e != nil {
				return e
			}
			if !state.Ready {
				return errConflict
			}
			if state.Synced && !state.Advanced {
				return nil
			}
			if err := changed(tx.Table(table).Where("id=?", id).Updates(changes)); err != nil {
				return err
			}
			// 只有已经走到核销的合同才能完结。提前收款不跳过采购、出库或交付。
			if table == "com_sales_contracts" && amount != nil {
				return tx.Exec("UPDATE com_sales_contracts SET fulfillment_node='已完成',progress_pct=100,status='已完成' WHERE id=? AND fulfillment_node='待核销' AND received_amount=total_amount", id).Error
			}
			return nil
		})
		result(c, data, err)
	}
}

func (m module) retry(c *gin.Context) {
	id := c.Param("id")
	err := changed(m.db(c).Exec("UPDATE int_erp_sync_outbox SET next_retry_at=now(),status='pending' WHERE id=? AND status<>'sent'", id))
	if err == nil {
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

var erpTransport http.RoundTripper = org.ExternalTransport{}

func (m module) erpGateway(ctx context.Context) (*org.ExternalGateway, *http.Client) {
	cfg, err := org.LoadExternalGateway(m.DB.WithContext(ctx), "ERP 订单")
	if err != nil {
		return nil, nil
	}
	client := *gatewayClient
	if cfg == nil {
		cfg = &org.ExternalGateway{Endpoint: os.Getenv("ERP_API_URL"), Secret: os.Getenv("ERP_SIGNING_SECRET")}
	} else {
		client.Transport = erpTransport
	}
	if cfg.Endpoint == "" || cfg.Secret == "" {
		return nil, nil
	}
	return cfg, &client
}

func push(ctx context.Context, row order, cfg *org.ExternalGateway, client *http.Client) bool {
	payload := []byte(row.Payload)
	req, err := http.NewRequestWithContext(ctx, "POST", cfg.Endpoint, bytes.NewReader(payload))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", row.ID)
	req.Header.Set("X-Signature", hex.EncodeToString(signature(cfg.Secret, payload)))
	if cfg.Key != "" && cfg.AuthType == "内网令牌" {
		req.Header.Set("Authorization", "Bearer "+cfg.Key)
	} else if cfg.Key != "" {
		req.Header.Set("X-API-Key", cfg.Key)
	}
	res, err := client.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK && res.StatusCode != http.StatusCreated && res.StatusCode != http.StatusNoContent {
		return false
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 65537))
	if err != nil || len(body) > 65536 {
		return false
	}
	// 兼容旧网关的空成功响应。有业务回执时须明确成功，不能把 HTTP 200 的拒单当成已同步。
	if len(bytes.TrimSpace(body)) == 0 {
		return cfg.AuthType == "" || res.StatusCode == http.StatusNoContent
	}
	var ack struct {
		Success *bool
		Code    *int
		OrderID string
		BizID   string
	}
	if json.Unmarshal(body, &ack) != nil || ack.BizID != "" && ack.BizID != row.BizID {
		return false
	}
	if ack.Success != nil && !*ack.Success || ack.Code != nil && *ack.Code != 0 && *ack.Code != 200 {
		return false
	}
	return ack.Success != nil || ack.Code != nil || strings.TrimSpace(ack.OrderID) != ""
}

// The order ID is stable across crashes after HTTP acceptance and before
// commit. SKIP LOCKED serializes manual and scheduled deliveries per order.
func (m module) deliver(ctx context.Context, id string) error {
	if m.Features == nil || !m.Features.IsEnabled(ctx, erpFeature) {
		return nil
	}
	cfg, client := m.erpGateway(ctx)
	if cfg == nil {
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
		table, ready := "com_sales_contracts", salesReady
		if row.BizType == "purchase" {
			table, ready = "com_purchase_orders", purchaseReady
		}
		var eligible bool
		if row.BizType == "sales" || row.BizType == "purchase" {
			err = tx.Raw("SELECT "+ready+" AND NOT erp_synced FROM "+table+" WHERE id=? FOR UPDATE", row.BizID).Row().Scan(&eligible)
		}
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if !eligible {
			return tx.Exec("UPDATE int_erp_sync_outbox SET status='failed',retry_count=retry_count+1,next_retry_at=now()+interval '1 hour',last_error='单据不存在或当前状态不可推送' WHERE id=?", row.ID).Error
		}
		if !push(ctx, row, cfg, client) {
			delay := min(3600, 15<<min(row.RetryCount, 8))
			return tx.Exec(`UPDATE int_erp_sync_outbox SET status='failed',retry_count=retry_count+1,
 next_retry_at=now()+make_interval(secs=>?),last_error='推送失败' WHERE id=?`, delay, id).Error
		}
		if err := changed(tx.Table(table).Where("id=?", row.BizID).Update("erp_synced", true)); err != nil {
			return err
		}
		return tx.Exec("UPDATE int_erp_sync_outbox SET status='sent',last_error='' WHERE id=?", row.ID).Error
	})
}

// Outbox is authoritative. Only IDs travel over the existing private vhost.
// A broker outage leaves due rows available for the next polling cycle or direct delivery from PostgreSQL.
func (m module) startERP() {
	if m.DB == nil || m.Features == nil {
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
	if m.Features == nil || !m.Features.IsEnabled(ctx, erpFeature) {
		return
	}
	if cfg, _ := m.erpGateway(ctx); cfg == nil {
		return
	}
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
