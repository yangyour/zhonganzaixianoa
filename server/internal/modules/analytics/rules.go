package analytics

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"
)

// LoadBusinessRule 叠加已保存的字段，未迁移或未配置时使用调用方提供的默认值。
func LoadBusinessRule(db *gorm.DB, key string, dst any) error {
	if !db.Migrator().HasTable("sys_business_rule_sets") {
		return nil
	}
	var row struct{ Payload string }
	res := db.Table("sys_business_rule_sets").Select("payload").Where("rule_key=?", key).Limit(1).Find(&row)
	if res.Error != nil || res.RowsAffected == 0 {
		return res.Error
	}
	return json.Unmarshal([]byte(row.Payload), dst)
}

// NextBusinessNumber 和 054 业务规则中心按完整前缀共享计数器，建单回滚不占号。
func NextBusinessNumber(tx *gorm.DB, kind, fallback string, now time.Time) (string, error) {
	if !tx.Migrator().HasTable("sys_numbering_rules") {
		return fallback, nil
	}
	var r struct {
		Prefix, DateFormat, Separator string
		SeqDigits                     int
	}
	res := tx.Table("sys_numbering_rules").Where("biz_type=?", kind).Limit(1).Find(&r)
	if res.Error != nil || res.RowsAffected == 0 {
		return fallback, res.Error
	}
	layout, ok := map[string]string{"YYYYMMDD": "20060102", "YYYYMM": "200601", "YYYY": "2006", "NONE": ""}[r.DateFormat]
	if !ok || r.SeqDigits < 4 || r.SeqDigits > 8 {
		return "", errors.New("编号规则无效")
	}
	stem := r.Prefix + r.Separator
	if layout != "" {
		stem += now.In(shanghai).Format(layout) + r.Separator
	}
	var seq int64
	err := tx.Raw(`INSERT INTO sys_numbering_counters(stem,last_value) VALUES (?,1)
 ON CONFLICT(stem) DO UPDATE SET last_value=sys_numbering_counters.last_value+1 RETURNING last_value`, stem).Row().Scan(&seq)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s%0*d", stem, r.SeqDigits, seq), nil
}
