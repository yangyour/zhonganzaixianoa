package serviceticket

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type monitorAlert struct {
	TenantID string
	SNCode, GatewayID, CustomerName, VendorBrand, AlertCode, Severity, Title, Detail, Status string
}

type alertResult struct {
	Action           string `json:"action"`
	TicketID         string `json:"ticketId"`
	TicketNo         string `json:"ticketNo"`
	MergedAlertCount int    `json:"mergedAlertCount"`
}

type runbook struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Summary   string   `json:"-"`
	Brand     string   `json:"brand"`
	AlertCode string   `json:"alertCode" gorm:"-"`
	Steps     []string `json:"steps" gorm:"-"`
}

func (s service) alert(c *gin.Context) {
	var in monitorAlert
	if !read(c, &in) {
		return
	}
	in.SNCode, in.GatewayID, in.CustomerName = strings.TrimSpace(in.SNCode), strings.TrimSpace(in.GatewayID), strings.TrimSpace(in.CustomerName)
	in.AlertCode, in.Title = strings.TrimSpace(in.AlertCode), strings.TrimSpace(in.Title)
	priority := map[string]string{"P1": "紧急", "P2": "高优", "P3": "常规", "P4": "常规"}[in.Severity]
	if in.AlertCode == "" || in.Title == "" || priority == "" || (in.Status != "firing" && in.Status != "resolved") || (in.SNCode == "" && in.GatewayID == "" && in.CustomerName == "") {
		response.BadRequest(c, "请核对告警内容和设备信息")
		return
	}
	u := shared.CurrentUser(c)
	var out alertResult
	tenant := shared.TenantOf(c)
	// 只有通过网关签名校验的完整报文可指定租户。员工演练始终沿用登录身份。
	if u == nil {
		tenant = shared.TenantID(in.TenantID)
	}
	err := database.WithTenantTx(c.Request.Context(), s.db(c), tenant, func(tx *gorm.DB) error {
		if u == nil && tenant != "default" {
			var id string
			if err := tx.Table("sys_tenants").Select("id").Where("id=? AND status='active' AND (expire_date IS NULL OR expire_date>=CURRENT_DATE)", tenant).Take(&id).Error; err != nil {
				return err
			}
		}
		t, err := s.alertTicket(tx, u, in, tenant)
		if err != nil {
			return err
		}
		t.Severity = priority
		fp := t.AlertFingerprint
		if tx.Dialector.Name() == "postgres" {
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", fp).Error; err != nil {
				return err
			}
		}
		// 等锁后再取收件时间，迟到的恢复报文仍可命中最近一张未关闭工单。
		now := time.Now()
		q := tx.Model(&Ticket{}).Where("tenant_id=? AND customer_id=? AND alert_fingerprint<>'' AND alert_fingerprint=? AND status<>'已关闭'", t.TenantID, t.CustomerID, fp)
		if in.Status == "firing" {
			q = q.Where("COALESCE(last_alert_at,created_at)>=?", now.Add(-15*time.Minute))
		}
		var current Ticket
		err = q.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id,ticket_no,merged_alert_count").Order("COALESCE(last_alert_at,created_at) DESC,id").Take(&current).Error
		if err == nil {
			out = alertResult{"auto_recovered", current.ID, current.TicketNo, current.MergedAlertCount}
			existing := tx.Model(&current).Where("tenant_id=?", t.TenantID)
			if in.Status == "resolved" {
				return existing.UpdateColumn("auto_recovered", true).Error
			}
			out.Action = "merged"
			out.MergedAlertCount++
			return existing.UpdateColumns(map[string]any{"merged_alert_count": gorm.Expr("merged_alert_count+1"), "last_alert_at": now}).Error
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if in.Status == "resolved" {
			out.Action = "ignored_resolved"
			return nil
		}
		t.LastAlertAt = &now
		t.MergedAlertCount = 1
		if err := loadRunbooks(tx, &t, in.AlertCode); err != nil {
			return err
		}
		if err := insertTicket(tx, &t, uuid.NewString()); err != nil {
			return err
		}
		out = alertResult{"created", t.ID, t.TicketNo, 1}
		return nil
	})
	s.done(c, out.TicketID, out, err)
}

func (s service) alertTicket(tx *gorm.DB, u *shared.AuthUser, in monitorAlert, tenant string) (Ticket, error) {
	t := Ticket{TenantID: tenant, WarrantyStatus: "未知", TicketInput: TicketInput{Source: "监控告警", Title: in.Title, Description: in.Detail, VendorBrand: in.VendorBrand}}
	customers := s.customers(tx, u).Where("tenant_id=?", tenant)
	device := ""
	if in.SNCode != "" || in.GatewayID != "" {
		var a struct {
			CustomerID, VendorBrand, GatewayID string
			SNCode                             string `gorm:"column:sn_code"`
			ServiceEnd                         date
		}
		q := tx.Table("crm_customer_assets").Select("customer_id,vendor_brand,sn_code,gateway_id,service_end").Where("tenant_id=? AND customer_id IN (?)", tenant, customers.Session(&gorm.Session{}).Select("id"))
		if in.SNCode != "" {
			q = q.Where("sn_code=?", in.SNCode)
		}
		if in.GatewayID != "" {
			q = q.Where("gateway_id=?", in.GatewayID)
		}
		if err := q.Take(&a).Error; err != nil {
			return t, err
		}
		customers = customers.Where("id=?", a.CustomerID)
		device = "sn:" + a.SNCode
		if a.SNCode == "" {
			device = "gw:" + a.GatewayID
		}
		t.SNCode, t.VendorBrand, t.ServiceEnd = a.SNCode, a.VendorBrand, &a.ServiceEnd
		t.WarrantyStatus = "在保"
		if string(a.ServiceEnd) < serviceDay() {
			t.WarrantyStatus = "已过保"
		}
	}
	if in.CustomerName != "" {
		customers = customers.Where("name=?", in.CustomerName)
	}
	var row struct{ ID, Name, DeliveryOwnerID string }
	if err := customers.Select("id,name,delivery_owner_id").Take(&row).Error; err != nil {
		return t, err
	}
	t.Customer = Customer{row.ID, row.Name}
	if row.DeliveryOwnerID != "" {
		var staff struct{ ID, Name string }
		if err := tx.Table("sys_users").Select("id,name").Where("tenant_id=? AND id=? AND status='active'", tenant, row.DeliveryOwnerID).Limit(1).Find(&staff).Error; err != nil {
			return t, err
		}
		t.AssigneeID, t.AssigneeName = staff.ID, staff.Name
	}
	t.AlertFingerprint = fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join([]string{tenant, row.ID, device, in.AlertCode}, "\x00"))))
	return t, nil
}

// 经验卡会随工单长期可见，只能引用同客户已关闭工单的脱敏摘要。
func loadRunbooks(tx *gorm.DB, t *Ticket, code string) error {
	pattern := func(s string) string {
		return "%" + strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(strings.ToLower(s)) + "%"
	}
	score := `CASE WHEN lower(k.title || ' ' || k.sanitized_summary) LIKE ? ESCAPE '!' THEN 4 ELSE 0 END
 + CASE WHEN lower(k.title || ' ' || k.sanitized_summary) LIKE ? ESCAPE '!' THEN 2 ELSE 0 END
 + CASE WHEN k.vendor_brand<>'' AND k.vendor_brand=? THEN 1 ELSE 0 END`
	ranked := tx.Table("ai_knowledge_chunks AS k").Select("k.id,k.title,k.vendor_brand AS brand,k.sanitized_summary AS summary,"+score+" AS score", pattern(code), pattern(t.Title), t.VendorBrand).
		Joins("JOIN srv_tickets_400 AS src ON src.id=k.source_biz_id AND src.tenant_id=k.tenant_id").
		Where("k.tenant_id=? AND k.source_type='ticket_troubleshooting' AND k.visibility_scope='source' AND src.customer_id=? AND src.status='已关闭'", t.TenantID, t.CustomerID)
	if err := tx.Table("(?) AS ranked", ranked).Select("id,title,brand,summary").Where("score>0 AND summary<>''").Order("score DESC,id").Limit(2).Find(&t.AIRunbookJSON).Error; err != nil {
		return err
	}
	for i := range t.AIRunbookJSON {
		card := &t.AIRunbookJSON[i]
		card.AlertCode = code
		for _, line := range strings.FieldsFunc(card.Summary, func(r rune) bool { return r == '\n' || r == ';' || r == '；' }) {
			if step := strings.TrimSpace(line); step != "" {
				card.Steps = append(card.Steps, step)
			}
			if len(card.Steps) == 3 {
				break
			}
		}
	}
	return nil
}
