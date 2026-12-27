package commerce

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type numberingRule struct {
	BizType       string    `json:"bizType" gorm:"primaryKey"`
	BizName       string    `json:"bizName"`
	Prefix        string    `json:"prefix"`
	DateFormat    string    `json:"dateFormat"`
	Separator     string    `json:"separator"`
	SeqDigits     int       `json:"seqDigits"`
	SamplePreview string    `json:"samplePreview" gorm:"-"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

func (numberingRule) TableName() string { return "sys_numbering_rules" }

var layouts = map[string]string{"YYYYMMDD": "20060102", "YYYYMM": "200601", "YYYY": "2006", "NONE": ""}

func (r numberingRule) valid() bool {
	_, ok := layouts[r.DateFormat]
	return ok && strings.TrimSpace(r.Prefix) != "" && strings.TrimSpace(r.BizName) != "" && r.SeqDigits >= 4 && r.SeqDigits <= 8 && (r.Separator == "" || r.Separator == "-" || r.Separator == "_")
}
func (r numberingRule) stem(now time.Time) string {
	stem := r.Prefix + r.Separator
	if layout := layouts[r.DateFormat]; layout != "" {
		stem += now.In(beijing).Format(layout) + r.Separator
	}
	return stem
}
func (r numberingRule) format(now time.Time, seq int64) string {
	return fmt.Sprintf("%s%0*d", r.stem(now), r.SeqDigits, seq)
}
func (r *numberingRule) applyPrefix(db *gorm.DB) error {
	if r.BizType != "sales_contract" {
		return nil
	}
	prefix, err := ConfigValue(db, "commerce.contract.prefix")
	if prefix != "" && (r.Prefix == "ZA-XS" || prefix != "ZA-XS") {
		r.Prefix = prefix
	}
	return err
}

// NextNumber 在业务写入事务内分配流水；预览只调用 format，不占号。
func NextNumber(tx *gorm.DB, biz string, now time.Time, legacy string) (string, error) {
	ok, err := exists(tx, "sys_numbering_rules")
	if err != nil {
		return "", err
	}
	if !ok {
		if biz == "sales_contract" {
			r := numberingRule{BizType: biz, Prefix: "ZA-XS"}
			if err := r.applyPrefix(tx); err != nil {
				return "", err
			}
			return r.Prefix + strings.TrimPrefix(legacy, "ZA-XS"), nil
		}
		return legacy, nil
	}
	var r numberingRule
	if err := tx.Take(&r, "biz_type=?", biz).Error; err != nil {
		return "", err
	}
	if err := r.applyPrefix(tx); err != nil {
		return "", err
	}
	var seq int64
	err = tx.Raw(`INSERT INTO sys_numbering_counters(stem,last_value) VALUES (?,1)
 ON CONFLICT(stem) DO UPDATE SET last_value=sys_numbering_counters.last_value+1 RETURNING last_value`, r.stem(now)).Row().Scan(&seq)
	if err != nil {
		return "", err
	}
	return r.format(now, seq), nil
}
func (m module) numbering(c *gin.Context) {
	db := m.db(c)
	now := time.Now()
	if c.Request.Method == http.MethodGet {
		var rows []numberingRule
		err := db.Order("biz_type").Find(&rows).Error
		for i := range rows {
			if err != nil {
				break
			}
			err = rows[i].applyPrefix(db)
			rows[i].SamplePreview = rows[i].format(now, 1)
		}
		RuleResult(c, rows, err)
		return
	}
	biz := c.Param("bizType")
	var r numberingRule
	if err := db.Take(&r, "biz_type=?", biz).Error; err != nil {
		RuleResult(c, nil, err)
		return
	}
	if err := r.applyPrefix(db); err != nil {
		RuleResult(c, nil, err)
		return
	}
	if (c.Request.ContentLength == 0 && c.Request.Method == http.MethodPut) || (c.Request.ContentLength != 0 && c.ShouldBindJSON(&r) != nil) || !r.valid() {
		response.BadRequest(c, "请检查前缀、日期格式、分隔符和流水位数")
		return
	}
	r.Prefix = strings.TrimSpace(r.Prefix)
	r.BizType = biz
	r.SamplePreview = r.format(now, 1)
	if c.Request.Method == http.MethodPost {
		response.OK(c, gin.H{"sample": r.SamplePreview})
		return
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := Changed(tx.Model(&r).Select("*").Updates(&r)); err != nil {
			return err
		}
		if biz == "sales_contract" {
			return SyncConfig(tx, "commerce.contract.prefix", r.Prefix, shared.CurrentUser(c).ID)
		}
		return nil
	})
	RuleResult(c, r, err)
}
