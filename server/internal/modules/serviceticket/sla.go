package serviceticket

import (
	"math"
	"strings"
	"time"

	"gorm.io/gorm"

	"zhonganoa-server/internal/modules/analytics"
)

type slaLimit struct {
	Priority        string
	ResponseMinutes int
	ResolveHours    float64
}

func ticketLimit(priority string, limits []slaLimit) slaLimit {
	if priority == "高危" {
		priority = "高优"
	}
	if priority != "紧急" && priority != "高优" {
		priority = "常规"
	}
	for _, v := range limits {
		if v.Priority == priority && v.ResponseMinutes > 0 && v.ResolveHours > 0 {
			return v
		}
	}
	switch priority {
	case "紧急":
		return slaLimit{priority, 15, 4}
	case "高优":
		return slaLimit{priority, 30, 8}
	default:
		return slaLimit{priority, 120, 24}
	}
}

func insertTicket(db *gorm.DB, t *Ticket, id string) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var rules struct{ SLAByPriority []slaLimit }
		if err := analytics.LoadBusinessRule(tx, "serviceticket", &rules); err != nil {
			return err
		}
		t.ID, t.Status, t.CreatedAt = id, "待受理", time.Now()
		no, err := analytics.NextBusinessNumber(tx, "ticket_400", "400-"+strings.ToUpper(strings.ReplaceAll(id, "-", "")), t.CreatedAt)
		if err != nil {
			return err
		}
		t.TicketNo = no
		limit := ticketLimit(t.Severity, rules.SLAByPriority)
		response := t.CreatedAt.Add(time.Duration(limit.ResponseMinutes) * time.Minute)
		resolution := t.CreatedAt.Add(time.Duration(limit.ResolveHours * float64(time.Hour)))
		t.ResponseDeadlineAt, t.ResolveDeadlineAt = &response, &resolution
		t.updateSLA(t.CreatedAt)
		// 普通工单沿用表默认值，兼容仍在使用旧工单表的交付流程。
		if t.AlertFingerprint == "" {
			t.MergedAlertCount = 1
			t.AIRunbookJSON = []runbook{}
			omit := []string{"AlertFingerprint", "MergedAlertCount", "LastAlertAt", "AutoRecovered", "AIRunbookJSON"}
			if t.TenantID == "" || t.TenantID == "default" {
				omit = append(omit, "TenantID")
			}
			return tx.Omit(omit...).Create(t).Error
		}
		return tx.Create(t).Error
	})
}

// 首响前以两个截止时间中较早者为准。已超时的首响不能因及时结单变为达标。
func (t *Ticket) updateSLA(now time.Time) {
	t.SLAStatus, t.SLARemainingMinutes = "NORMAL", 0
	if t.ResponseDeadlineAt == nil || t.ResolveDeadlineAt == nil {
		return
	}
	deadline := *t.ResolveDeadlineAt
	if t.FirstRespondedAt == nil && t.Status == "待受理" && t.ResponseDeadlineAt.Before(deadline) {
		deadline = *t.ResponseDeadlineAt
	}
	if t.ClosedAt != nil {
		now = *t.ClosedAt
	}
	remaining := deadline.Sub(now)
	if t.ClosedAt == nil {
		t.SLARemainingMinutes = int(math.Ceil(remaining.Minutes()))
	}
	switch {
	case remaining < 0 || (t.FirstRespondedAt != nil && t.FirstRespondedAt.After(*t.ResponseDeadlineAt)):
		t.SLAStatus = "OVERDUE"
	case t.ClosedAt != nil:
		t.SLAStatus = "MET"
	case remaining <= deadline.Sub(t.CreatedAt)/5:
		t.SLAStatus = "WARNING"
	}
}

func recordDelivered(tx *gorm.DB, ticketID string) error {
	return tx.Model(&Ticket{}).Where("id=? AND first_responded_at IS NULL", ticketID).UpdateColumn("first_responded_at", time.Now()).Error
}
