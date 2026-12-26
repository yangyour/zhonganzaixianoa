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
			k := strings.ToLower(strings.NewReplacer("_", "", "-", "", " ", "").Replace(key))
			if strings.Contains(k, "password") || strings.Contains(k, "secret") || strings.HasSuffix(k, "token") || strings.HasSuffix(k, "tokenplain") || k == "authorization" ||
				strings.Contains(k, "apikey") || strings.Contains(k, "accesskey") || strings.Contains(k, "signingkey") || strings.Contains(k, "privatekey") {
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

// AppendAudit 将其他模块的变更与审计链写入同一事务，调用方负责提交或回滚。
func AppendAudit(tx *gorm.DB, user *shared.AuthUser, module, action, targetID string, detail map[string]any, ip string) error {
	return appendAudit(tx, user, module, action, targetID, detail, ip)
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

type auditQueryFilter struct {
	StartDate string
	EndDate   string
	Module    string
	Operator  string
	Keyword   string
}

func parseAuditDetailPayload(raw json.RawMessage) (summary string, beforeData map[string]any, afterData map[string]any) {
	var parsed map[string]any
	if len(raw) == 0 || json.Unmarshal(raw, &parsed) != nil || len(parsed) == 0 {
		return "", nil, nil
	}
	if s, ok := parsed["summary"].(string); ok && strings.TrimSpace(s) != "" {
		summary = strings.TrimSpace(s)
	} else if s, ok := parsed["message"].(string); ok && strings.TrimSpace(s) != "" {
		summary = strings.TrimSpace(s)
	}
	if b, ok := parsed["beforeData"].(map[string]any); ok {
		beforeData = b
	} else if b, ok := parsed["before"].(map[string]any); ok {
		beforeData = b
	}
	if a, ok := parsed["afterData"].(map[string]any); ok {
		afterData = a
	} else if a, ok := parsed["after"].(map[string]any); ok {
		afterData = a
	}
	if beforeData == nil && afterData == nil {
		cleaned := make(map[string]any, len(parsed))
		for k, v := range parsed {
			if k == "summary" || k == "message" || k == "beforeData" || k == "afterData" {
				continue
			}
			cleaned[k] = v
		}
		if len(cleaned) > 0 {
			afterData = cleaned
		}
	}
	if summary == "" && len(raw) > 2 {
		summary = string(raw)
	}
	return summary, beforeData, afterData
}

func matchesAuditFilter(l AuditLog, username, timeStr string, f auditQueryFilter) bool {
	datePart := timeStr
	if len(datePart) >= 10 {
		datePart = datePart[:10]
	}
	if f.StartDate != "" && datePart < f.StartDate {
		return false
	}
	if f.EndDate != "" && datePart > f.EndDate {
		return false
	}
	if f.Module != "" && f.Module != "全部" && !strings.EqualFold(l.Module, f.Module) {
		return false
	}
	if f.Operator != "" {
		op := strings.ToLower(strings.TrimSpace(f.Operator))
		if !strings.Contains(strings.ToLower(l.UserName), op) && !strings.Contains(strings.ToLower(username), op) {
			return false
		}
	}
	if f.Keyword != "" {
		kw := strings.ToLower(strings.TrimSpace(f.Keyword))
		joined := strings.ToLower(strings.Join([]string{l.UserName, username, l.Module, l.Action, l.TargetID, l.IP, string(l.Detail)}, " "))
		if !strings.Contains(joined, kw) {
			return false
		}
	}
	return true
}

// 列表与导出按同一顺序校验完整审计链，筛选只影响输出。
func scanAudit(db *gorm.DB, filter auditQueryFilter, visit func(AuditLog, string, string, bool, int) error) (map[string]any, int, error) {
	usernames := map[string]string{}
	var userRows []struct {
		ID       string
		Username string
	}
	if err := db.Table("sys_users").Select("id, username").Find(&userRows).Error; err != nil {
		return nil, 0, err
	}
	for _, u := range userRows {
		usernames[u.ID] = u.Username
	}

	rows, err := db.Model(&AuditLog{}).Order("seq_no DESC").Rows()
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	total := 0
	matched := 0
	expected := ""
	broken := 0
	head := ""

	for rows.Next() {
		var l AuditLog
		if err = db.ScanRows(rows, &l); err != nil {
			return nil, 0, err
		}
		if total == 0 {
			head = l.CurrHash
		}
		verified := l.validHash() && (total == 0 || expected == l.CurrHash)
		if !verified {
			broken++
		}
		expected = l.PrevHash
		uname := usernames[l.UserID]
		if uname == "" {
			uname = strings.TrimPrefix(l.UserID, "user:")
		}
		timeStr := l.CreatedAt.In(chinaZone).Format("2006-01-02 15:04:05")
		if matchesAuditFilter(l, uname, timeStr, filter) {
			if err := visit(l, uname, timeStr, verified, matched); err != nil {
				return nil, 0, err
			}
			matched++
		}
		total++
	}
	if err = rows.Err(); err != nil {
		return nil, 0, err
	}
	if expected != "" && broken < total {
		broken++
	}
	summary := map[string]any{
		"total":         total,
		"verifiedCount": total - broken,
		"brokenCount":   broken,
		"allValid":      broken == 0,
		"headHash":      head,
		"checkedAt":     time.Now().In(chinaZone).Format("2006-01-02 15:04:05"),
	}
	return summary, matched, nil
}

func auditPage(db *gorm.DB, page, size int, filter auditQueryFilter) (any, error) {
	logs := make([]AuditLog, 0, size)
	items := make([]map[string]any, 0, size)
	summary, matched, err := scanAudit(db, filter, func(l AuditLog, uname, timeStr string, verified bool, matched int) error {
		if matched/size == page-1 {
			summaryText, beforeData, afterData := parseAuditDetailPayload(l.Detail)
			logs = append(logs, l)
			items = append(items, map[string]any{
				"id":           l.ID,
				"seqNo":        l.SeqNo,
				"operator":     l.UserName,
				"username":     uname,
				"action":       l.Action,
				"module":       l.Module,
				"target":       l.TargetID,
				"time":         timeStr,
				"detail":       summaryText,
				"beforeData":   beforeData,
				"afterData":    afterData,
				"ip":           l.IP,
				"prevHash":     l.PrevHash,
				"currHash":     l.CurrHash,
				"hashVerified": verified,
			})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"logs": logs, "items": items, "summary": summary, "verifyChain": summary["allValid"], "total": matched, "page": page, "pageSize": size}, nil
}
