package operation

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/response"
)

type vendorMaster struct {
	VendorCode         string   `json:"vendorCode" gorm:"primaryKey"`
	DisplayName        string   `json:"displayName"`
	Aliases            []string `json:"aliases" gorm:"column:aliases_json;serializer:json"`
	TierTargetAmount   float64  `json:"tierTargetAmount"`
	RequiredCertsCount int      `json:"requiredCertsCount"`
	IsStrategic        bool     `json:"isStrategic"`
	SortOrder          int      `json:"sortOrder"`
	Enabled            bool     `json:"enabled"`
}

func (vendorMaster) TableName() string { return "sys_upstream_vendors" }

func (s service) vendors(c *gin.Context) {
	db := s.db(c)
	code := c.Param("code")
	switch c.Request.Method {
	case http.MethodGet:
		if strings.HasSuffix(c.FullPath(), "/public/vendors") {
			db = db.Where("enabled")
		}
		rows := []vendorMaster{}
		err := db.Order("sort_order,vendor_code").Find(&rows).Error
		commerce.RuleResult(c, rows, err)
		return
	case http.MethodDelete:
		err := commerce.Changed(db.Delete(&vendorMaster{}, "vendor_code=?", code))
		commerce.RuleResult(c, gin.H{"vendorCode": code}, err)
		return
	}
	v := vendorMaster{Enabled: true}
	if code != "" {
		if err := db.Take(&v, "vendor_code=?", code).Error; err != nil {
			commerce.RuleResult(c, nil, err)
			return
		}
	}
	if c.ShouldBindJSON(&v) != nil {
		response.BadRequest(c, "请检查原厂资料")
		return
	}
	if code != "" {
		v.VendorCode = code
	}
	v.VendorCode = strings.TrimSpace(v.VendorCode)
	v.DisplayName = strings.TrimSpace(v.DisplayName)
	if v.VendorCode == "" || strings.Contains(v.VendorCode, "/") || v.DisplayName == "" || v.TierTargetAmount < 0 || v.RequiredCertsCount < 0 {
		response.BadRequest(c, "请检查原厂名称、编码和保级门槛")
		return
	}
	if v.Aliases == nil {
		v.Aliases = []string{}
	}
	var err error
	if code == "" {
		err = db.Create(&v).Error
	} else {
		err = commerce.Changed(db.Model(&v).Select("*").Updates(&v))
	}
	commerce.RuleResult(c, v, err)
}

func RenewalNoticeDays(db *gorm.DB) (int, error) {
	raw, err := commerce.ConfigValue(db, "operation.renewal.notice_days")
	days, _ := strconv.Atoi(raw)
	if days < 1 || days > 365 {
		days = 90
	}
	return days, err
}

type ChannelRate struct {
	Level                       string
	RebatePct, DefaultTargetWan float64
	CreditDays                  int
}
type CRMRule struct {
	CustomerSilenceDays, LeadRecycleDays, ChannelInactiveWarnDays int
	ChannelRebateRates                                            []ChannelRate
}

func ReadCRM(db *gorm.DB) (CRMRule, error) {
	var rules CRMRule
	if err := commerce.ReadRule(db, "crm", &rules); err != nil {
		return rules, err
	}
	raw, err := commerce.ConfigValue(db, "sales.pool.recycle_days")
	days, _ := strconv.Atoi(raw)
	if days < 1 {
		days = 30
	}
	if rules.CustomerSilenceDays < 1 {
		rules.CustomerSilenceDays = days
	}
	if rules.LeadRecycleDays < 1 || (rules.LeadRecycleDays == 30 && days != 30) {
		rules.LeadRecycleDays = days
	}
	if rules.ChannelInactiveWarnDays < 1 {
		rules.ChannelInactiveWarnDays = 14
	}
	return rules, err
}
