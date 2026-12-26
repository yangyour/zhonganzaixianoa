package org

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

type AuditService struct{ db *gorm.DB }

func NewAuditService(db *gorm.DB) *AuditService { return &AuditService{db} }

var _ shared.AuditWriter = (*AuditService)(nil)

func (a *AuditService) Record(ctx context.Context, user *shared.AuthUser, module, action, targetID string, detail map[string]any, ip string) {
	err := a.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return appendAudit(tx, user, module, action, targetID, detail, ip)
	})
	if err != nil {
		log.Printf("org: audit append failed (%T)", err)
	}
}

// Hash every persisted payload field, using PostgreSQL timestamp precision and UTC.
// prev_hash is the prefix, not part of the JSON. Sequence gaps after rollbacks are valid.
func (l AuditLog) hash() (string, error) {
	payload, err := json.Marshal(struct {
		ID                                         string
		SeqNo                                      int64
		UserID, UserName, Module, Action, TargetID string
		Detail                                     json.RawMessage
		IP                                         string
		CreatedAt                                  time.Time
	}{l.ID, l.SeqNo, l.UserID, l.UserName, l.Module, l.Action, l.TargetID, l.Detail, l.IP, l.CreatedAt.UTC()})
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(append([]byte(l.PrevHash), payload...))
	return hex.EncodeToString(sum[:]), nil
}

// Other modules may provide nested request details to the shared writer.
func maskCredentials(v any) {
	switch value := v.(type) {
	case map[string]any:
		for key, child := range value {
			k := strings.ToLower(strings.ReplaceAll(key, "_", ""))
			if strings.Contains(k, "password") || strings.Contains(k, "secret") || strings.HasSuffix(k, "token") || k == "authorization" || k == "apikey" {
				value[key] = "****"
			} else {
				maskCredentials(child)
			}
		}
	case []any:
		for _, child := range value {
			maskCredentials(child)
		}
	}
}

func appendAudit(tx *gorm.DB, user *shared.AuthUser, module, action, targetID string, detail map[string]any, ip string) error {
	if detail == nil {
		detail = map[string]any{}
	}
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	var safe map[string]any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err = decoder.Decode(&safe); err != nil {
		return err
	}
	maskCredentials(safe)
	raw, err = json.Marshal(safe)
	if err != nil {
		return err
	}
	// Normalize object order and numeric notation with the same JSONB codec used for reads.
	var canonical string
	if err = tx.Raw("SELECT ?::jsonb::text", string(raw)).Row().Scan(&canonical); err != nil {
		return err
	}
	// The tail lookup must be a separate statement after acquiring the writer lock.
	if err = tx.Exec("LOCK TABLE sys_audit_logs IN SHARE ROW EXCLUSIVE MODE").Error; err != nil {
		return err
	}
	l := AuditLog{ID: uuid.NewString(), Module: module, Action: action, TargetID: targetID, Detail: json.RawMessage(canonical), IP: ip, CreatedAt: time.Now().UTC().Truncate(time.Microsecond)}
	if user != nil {
		l.UserID, l.UserName = user.ID, user.Name
	}
	if err = tx.Raw(`SELECT nextval(pg_get_serial_sequence('sys_audit_logs','seq_no')),
 COALESCE((SELECT curr_hash FROM sys_audit_logs ORDER BY seq_no DESC LIMIT 1),'')`).Row().Scan(&l.SeqNo, &l.PrevHash); err != nil {
		return err
	}
	if l.CurrHash, err = l.hash(); err != nil {
		return err
	}
	return tx.Create(&l).Error
}

func (l AuditLog) validHash() bool {
	hash, err := l.hash()
	return err == nil && l.CurrHash == hash
}

// Verify the complete chain from one snapshot while retaining only the requested page.
func auditPage(db *gorm.DB, page, size int) (any, error) {
	rows, err := db.Model(&AuditLog{}).Order("seq_no DESC").Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	logs := make([]AuditLog, 0, size)
	total := 0
	expected := ""
	broken := 0
	head := ""
	items := make([]map[string]any, 0, size)
	for rows.Next() {
		var l AuditLog
		if err = db.ScanRows(rows, &l); err != nil {
			return nil, err
		}
		if total == 0 {
			head = l.CurrHash
		}
		verified := l.validHash() && (total == 0 || expected == l.CurrHash)
		if !verified {
			broken++
		}
		expected = l.PrevHash
		if total/size == page-1 {
			logs = append(logs, l)
			items = append(items, map[string]any{"id": l.ID, "seqNo": l.SeqNo, "operator": l.UserName, "username": l.UserID, "action": l.Action, "module": l.Module, "target": l.TargetID, "time": l.CreatedAt, "detail": string(l.Detail), "ip": l.IP, "prevHash": l.PrevHash, "currHash": l.CurrHash, "hashVerified": verified})
		}
		total++
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if expected != "" && broken < total {
		broken++
	}
	summary := map[string]any{"total": total, "verifiedCount": total - broken, "brokenCount": broken, "allValid": broken == 0, "headHash": head, "checkedAt": time.Now()}
	return map[string]any{"logs": logs, "items": items, "summary": summary, "verifyChain": broken == 0, "total": total, "page": page, "pageSize": size}, nil
}
