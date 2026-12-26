package serviceticket

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

type service struct{ deps *shared.Deps }
type inputError string

func (e inputError) Error() string { return string(e) }

var errIntegration = errors.New("外部服务暂不可用")

// 只有验签通过的回调没有登录用户。其客户归属由群绑定或 MSP 外部单号约束。
func (s service) customers(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Session(&gorm.Session{NewDB: true}).Table("crm_customers")
	if u == nil {
		return q
	}
	return s.deps.Perm.ApplyDataScope(q, u, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id",
		AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"})
}

func (s service) scoped(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	if u == nil {
		return db
	}
	return db.Where("customer_id IN (?)", s.customers(db, u).Select("id"))
}

func (s service) customer(db *gorm.DB, u *shared.AuthUser, c *Customer) error {
	q := s.customers(db, u).Select("id AS customer_id, name AS customer_name")
	if c.CustomerID != "" {
		q = q.Where("id = ?", c.CustomerID)
	} else if strings.TrimSpace(c.CustomerName) != "" {
		q = q.Where("name = ?", strings.TrimSpace(c.CustomerName))
	} else {
		return inputError("请选择客户")
	}
	return q.Take(c).Error
}

var (
	snPattern    = regexp.MustCompile(`(?i)(?:\bS/?N\b|序列号|Serial\s*(?:No\.?|Number))\s*[:：=#]?\s*([A-Z0-9][A-Z0-9._-]{2,63})`)
	modelPattern = regexp.MustCompile(`(?i)(?:型号|model)\s*[:：=]?\s*([A-Z0-9][A-Z0-9._/-]{1,63})`)
	bareModel    = regexp.MustCompile(`(?i)\b(?:AF|IPG|USG|NGFW|aTrust|SafeLine-WAF|S[0-9]{4}|CE[0-9]{4})[-A-Z0-9]*[0-9][-A-Z0-9]*\b`)
	errorPattern = regexp.MustCompile(`(?i)(?:报错码|错误码|故障码|error(?:\s*code)?|deny rule)\s*[:：=#]?\s*([A-Z0-9_-]+)`)
	faultPattern = regexp.MustCompile(`(?i)拒绝访问|无法登录|无法上网|无法连接|连接超时|断网|离线|掉线|丢包|宕机|异常|告警|Deny rule|timeout|offline`)
)

func extract(text string) extraction {
	capture := func(re *regexp.Regexp) string {
		if m := re.FindStringSubmatch(text); len(m) > 1 {
			return m[1]
		}
		return ""
	}
	x := extraction{Source: "截图辅助识别", SNCode: capture(snPattern), Model: capture(modelPattern), ErrorCode: capture(errorPattern), Fault: faultPattern.FindString(text)}
	if x.Model == "" {
		x.Model = bareModel.FindString(snPattern.ReplaceAllString(text, ""))
	}
	return x
}

func (t *Ticket) reminders() {
	t.WarrantyExpired = t.WarrantyStatus == "已过保"
	t.SuggestRenewal = t.WarrantyExpired
}

func (s service) enrich(db *gorm.DB, u *shared.AuthUser, t *Ticket) error {
	t.WarrantyStatus = "未知"
	t.SNCode = strings.TrimSpace(t.SNCode)
	if t.SNCode != "" {
		var a struct {
			CustomerID, VendorBrand string
			ServiceEnd              date
		}
		err := s.scoped(db, u).Table("crm_customer_assets").Select("customer_id,vendor_brand,service_end").Where("sn_code = ?", t.SNCode).Take(&a).Error
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			if t.Source == "SN反查" {
				return inputError("未找到可用的设备序列号")
			}
		case err != nil:
			return err
		default:
			if t.CustomerID != "" && a.CustomerID != t.CustomerID {
				return inputError("设备与客户不匹配，请核对序列号")
			}
			t.CustomerID, t.VendorBrand, t.ServiceEnd = a.CustomerID, a.VendorBrand, &a.ServiceEnd
			t.WarrantyStatus = "在保"
			if string(a.ServiceEnd) < time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly) {
				t.WarrantyStatus = "已过保"
			}
		}
	}
	if t.Severity == "" {
		t.Severity = "常规"
	}
	t.reminders()
	return s.customer(db, u, &t.Customer)
}

// OCR 适配器接收图片字节，返回 {"text":"..."}。禁止跟随重定向转发客户资料。
var gateway = &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func post(ctx context.Context, url, token, kind string, data []byte, out any) error {
	if url == "" {
		return errIntegration
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(data))
	if err != nil {
		return errIntegration
	}
	req.Header.Set("Content-Type", kind)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := gateway.Do(req)
	if err != nil {
		return errIntegration
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out) != nil {
		return errIntegration
	}
	return nil
}

func (s service) draft(db *gorm.DB, u *shared.AuthUser, in screenshot) (Ticket, error) {
	var b binding
	var t Ticket
	hasBinding := false
	if in.ChatID != "" {
		err := s.scoped(db, u).Where("chat_id = ? AND active = ?", in.ChatID, true).Take(&b).Error
		if err == nil {
			hasBinding = true
		} else if !errors.Is(err, gorm.ErrRecordNotFound) || u == nil || (in.CustomerID == "" && strings.TrimSpace(in.CustomerName) == "") {
			return t, err
		}
	} else if u == nil || (in.CustomerID == "" && strings.TrimSpace(in.CustomerName) == "") {
		return t, inputError("请提供企微群标识")
	}
	t.TicketInput = in.TicketInput
	t.Source, t.WecomMsgID = "企微群截图", in.MsgID
	if hasBinding {
		t.WecomChatID = b.ChatID
		t.Customer, t.ChannelName = b.Customer, b.ChannelName
		if u == nil || t.AssigneeID == "" {
			t.AssigneeID = b.DefaultAssigneeID
			t.AssigneeName = ""
		}
		if u != nil && in.CustomerID != "" && in.CustomerID != b.CustomerID {
			// 人工纠正客户后解除原群关联，避免把新客户的信息回推给旧群。
			t.CustomerID, t.ChannelName, t.WecomChatID, t.AssigneeID = in.CustomerID, in.ChannelName, "", in.AssigneeID
		}
	}
	text := strings.TrimSpace(in.OCRText)
	if text == "" {
		text = strings.TrimSpace(in.Text)
	}
	kind := http.DetectContentType(in.Image)
	if len(in.Image) > 0 {
		if kind != "image/png" && kind != "image/jpeg" && kind != "image/webp" {
			return t, inputError("请上传 PNG、JPEG 或 WebP 图片")
		}
		if text == "" {
			var result struct{ Text string }
			if err := post(db.Statement.Context, os.Getenv("WECOM_OCR_URL"), os.Getenv("WECOM_OCR_TOKEN"), kind, in.Image, &result); err != nil {
				return t, err
			}
			text = strings.TrimSpace(result.Text)
		}
	}
	if text == "" && len(in.Image) == 0 {
		text = strings.TrimSpace(in.Description)
	}
	if text == "" {
		return t, inputError("请提供截图或识别文字")
	}
	x := extract(text)
	t.OCRExtractedJSON = x
	if t.SNCode == "" {
		t.SNCode = x.SNCode
	}
	if t.Title == "" {
		t.Title = strings.TrimSpace(strings.Join([]string{x.Model, x.Fault, x.ErrorCode}, " "))
	}
	if t.Title == "" {
		t.Title = "企微群故障报修"
	}
	if t.Description == "" {
		t.Description = text
	}
	if err := s.enrich(db, u, &t); err != nil {
		return t, err
	}
	prefixKey := b.ChatID + "\x00" + b.CustomerID
	if !hasBinding || t.WecomChatID == "" {
		prefixKey = "manual\x00" + t.CustomerID
	}
	prefix := fmt.Sprintf("wecom/%x/", sha256.Sum256([]byte(prefixKey)))
	if len(in.Image) > 0 {
		if s.deps.MinIO == nil {
			return t, errIntegration
		}
		t.ScreenshotKey = fmt.Sprintf("%s%x", prefix, sha256.Sum256(in.Image))
		_, err := s.deps.MinIO.PutObject(db.Statement.Context, "zhonganoa-files", t.ScreenshotKey, bytes.NewReader(in.Image), int64(len(in.Image)), minio.PutObjectOptions{ContentType: kind})
		if err != nil {
			return t, errIntegration
		}
	} else if in.ScreenshotKey != "" {
		if !strings.HasPrefix(in.ScreenshotKey, prefix) || !validHash.MatchString(strings.TrimPrefix(in.ScreenshotKey, prefix)) {
			return t, inputError("截图标识无效")
		}
		t.ScreenshotKey = in.ScreenshotKey
	}
	return t, nil
}

var validHash = regexp.MustCompile("^[0-9a-f]{64}$")

func insertTicket(db *gorm.DB, t *Ticket, id string) error {
	t.ID, t.TicketNo, t.Status = id, "400-"+strings.ToUpper(strings.ReplaceAll(id, "-", "")), "待受理"
	return db.Create(t).Error
}

func (s service) existing(db *gorm.DB, u *shared.AuthUser, msg string) (Ticket, error) {
	var t Ticket
	err := s.scoped(db, u).Where("id = (SELECT ticket_id FROM srv_webhook_idempotency WHERE source = ? AND msg_id = ?)", "wecom", msg).Take(&t).Error
	t.reminders()
	return t, err
}

func (s service) receive(db *gorm.DB, u *shared.AuthUser, in screenshot) (Ticket, error) {
	var t Ticket
	in.MsgID = strings.TrimSpace(in.MsgID)
	if in.MsgID == "" {
		return t, inputError("缺少消息编号")
	}
	// Redis 只加速重试。锁超时、Redis 故障或首请求尚未提交时仍由数据库裁决。
	if s.deps.Redis != nil && s.deps.Cfg != nil {
		ctx, cancel := context.WithTimeout(db.Statement.Context, 300*time.Millisecond)
		locked, err := s.deps.Redis.SetNX(ctx, s.deps.RedisKey("wecom_msg:"+in.MsgID), "1", 5*time.Minute).Result()
		cancel()
		if err == nil && !locked {
			if prev, err := s.existing(db, u, in.MsgID); !errors.Is(err, gorm.ErrRecordNotFound) {
				return prev, err
			}
		}
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		id := uuid.NewString()
		r := tx.Exec("INSERT INTO srv_webhook_idempotency(source,msg_id,ticket_id) VALUES (?,?,?) ON CONFLICT(source,msg_id) DO NOTHING", "wecom", in.MsgID, id)
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected == 0 {
			var err error
			t, err = s.existing(tx, u, in.MsgID)
			return err
		}
		var err error
		t, err = s.draft(tx, u, in)
		if err != nil {
			return err
		}
		return insertTicket(tx, &t, id)
	})
	return t, err
}

// 只有收到 RabbitMQ publisher confirm 后才标记已入队，群回推结果由消费者更新。
func (s service) enqueue(ctx context.Context, queue string, r reply) error {
	if s.deps.RabbitMQ == nil || s.deps.RabbitMQ.Config.Vhost != "/zhonganoa" || !strings.HasPrefix(queue, "zhonganoa.") {
		return errIntegration
	}
	ch, err := s.deps.RabbitMQ.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()
	if _, err = ch.QueueDeclare(queue, true, false, false, false, nil); err != nil {
		return err
	}
	if err = ch.Confirm(false); err != nil {
		return err
	}
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, "", queue, false, false, amqp.Publishing{
		ContentType: "application/json", MessageId: r.ID, DeliveryMode: amqp.Persistent, Body: data})
	if err != nil {
		return err
	}
	ok, err := confirm.WaitContext(ctx)
	if err != nil || !ok {
		return errIntegration
	}
	return nil
}

func (s service) syncMSP(db *gorm.DB, u *shared.AuthUser, t *mspTicket, key string, hoursProvided bool) error {
	t.Title, t.EventType, t.Status = strings.TrimSpace(t.Title), strings.TrimSpace(t.EventType), strings.TrimSpace(t.Status)
	t.ExternalTicketID = strings.TrimSpace(t.ExternalTicketID)
	if u != nil && (t.EventType == "" || t.Title == "") {
		return inputError("请填写派单标题和事件类型")
	}
	if u == nil && (t.ExternalTicketID == "" || strings.TrimSpace(t.CustomerID) == "") {
		return inputError("缺少 MSP 工单号或客户编号")
	}
	if err := s.customer(db, u, &t.Customer); err != nil {
		return err
	}
	columns := []string{"customer_name", "direction"}
	if t.EventType != "" {
		columns = append(columns, "event_type")
	} else {
		// 增量回调可只传状态或工时，不能据此创建无类型的工单。
		if t.Status == "" && !hoursProvided {
			return inputError("请提供工单变更内容")
		}
		var existing mspTicket
		if err := db.Select("event_type").Where("external_ticket_id=? AND customer_id=?", t.ExternalTicketID, t.CustomerID).Take(&existing).Error; err != nil {
			return err
		}
		t.EventType = existing.EventType
	}
	switch t.Status {
	case "已完成", "CLOSED", "closed":
		t.Status = "已闭环"
	}
	statusProvided := t.Status != ""
	if t.Title != "" {
		columns = append(columns, "title")
	}
	if t.EngineerName != "" {
		columns = append(columns, "engineer_name")
	}
	if t.Severity != "" {
		columns = append(columns, "severity")
	}
	if t.Status != "" {
		columns = append(columns, "status")
	}
	if hoursProvided {
		columns = append(columns, "work_hours")
	}
	if t.Severity == "" {
		t.Severity = "常规"
	}
	if t.Status == "" {
		t.Status = "待响应"
	}
	t.ID, t.SyncedAt, t.Direction = uuid.NewString(), time.Now(), "inbound"
	if u != nil {
		t.Direction = "outbound"
		t.ExternalTicketID = ""
		if key != "" {
			t.ID = uuid.NewSHA1(uuid.NameSpaceOID, []byte("msp:"+u.ID+"\x00"+key)).String()
		}
		// Save the local request before dispatch. An empty external number means there is no platform acknowledgement.
		t.Status = "待派发"
		pending := db.Omit("ExternalTicketID").Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).Create(t)
		if pending.Error != nil {
			return pending.Error
		}
		if pending.RowsAffected == 0 {
			var previous mspTicket
			if err := s.scoped(db, u).Where("id=? AND customer_id=?", t.ID, t.CustomerID).Take(&previous).Error; err != nil {
				return err
			}
			if previous.EventType != t.EventType || previous.Title != t.Title {
				return inputError("派单编号已使用，请刷新")
			}
			*t = previous
			return nil
		}
		token := os.Getenv("MSP_API_TOKEN")
		if token == "" || os.Getenv("MSP_DISPATCH_URL") == "" {
			return nil
		}
		t.Status = "待响应"
		data, err := json.Marshal(t)
		if err != nil {
			return err
		}
		var result struct {
			ExternalTicketID string `json:"externalTicketId"`
		}
		if err = post(db.Statement.Context, os.Getenv("MSP_DISPATCH_URL"), token, "application/json", data, &result); err != nil {
			return err
		}
		t.ExternalTicketID = strings.TrimSpace(result.ExternalTicketID)
		if t.ExternalTicketID == "" {
			return errIntegration
		}
		return db.Model(t).Select("external_ticket_id", "status").Updates(t).Error
	}
	// 绩效按 synced_at 归月。闭环重推或工时更正保留原闭环时间。
	updates := clause.AssignmentColumns(columns)
	stamp := "excluded.synced_at"
	if !statusProvided || t.Status == "已闭环" || t.Status == "已关闭" {
		stamp = `CASE WHEN srv_msp_synced_tickets.status IN ('已闭环','已关闭','已完成','closed','CLOSED')
 THEN srv_msp_synced_tickets.synced_at ELSE excluded.synced_at END`
	}
	updates = append(updates, clause.Assignment{Column: clause.Column{Name: "synced_at"}, Value: gorm.Expr(stamp)})
	// 同一外部编号只能更新原客户，不能借回调把工单转到其他客户。
	r := db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "external_ticket_id"}},
		DoUpdates: updates,
		Where:     clause.Where{Exprs: []clause.Expression{clause.Expr{SQL: "srv_msp_synced_tickets.customer_id = excluded.customer_id"}}},
	}, clause.Returning{}).Create(t)
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected == 0 {
		return inputError("MSP 工单与客户不匹配")
	}
	return nil
}
