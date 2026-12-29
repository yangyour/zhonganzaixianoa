package methodology

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func loadPricing(db *gorm.DB) (pricingRules, error) {
	p := pricingRules{DefaultMarginRedlinePct: "18", SpecialDiscountThresholdPct: "80", DefaultTaxRate: "13"}
	if db == nil {
		return p, nil
	}
	if err := commerce.ReadRule(db, "pricing", &p); err != nil {
		return p, err
	}
	p.ruleDefault = percentToRate(p.DefaultMarginRedlinePct)
	value, err := commerce.ConfigValue(db, "sales.margin.redline_pct")
	if err != nil {
		return p, err
	}
	if n := json.Number(value); validPercent(n) && (n != "18" || p.DefaultMarginRedlinePct == "18") {
		p.DefaultMarginRedlinePct = n
	}
	return p, nil
}

func quoteRules(tx *gorm.DB, items []PriceItem) (pricingRules, json.Number, error) {
	p, err := loadPricing(tx)
	if err != nil {
		return p, "", err
	}
	for i := range items {
		if items[i].TaxRate == "" {
			items[i].TaxRate = percentToRate(p.DefaultTaxRate)
		}
	}
	rate, err := redlineFor(tx, items, p)
	return p, rate, err
}

var ruleNames = map[string]string{
	"sales_renewal_ops": "销售与续费", "custom_fields": "自定义字段",
	"pricing": "报价规则", "commerce": "商务财务", "crm": "客户与渠道", "delivery": "交付管理",
	"serviceticket": "服务工单", "calendar": "工作日历", "hr": "人事管理", "kpi": "绩效考核",
}

type pricingRules struct {
	ruleDefault                 json.Number
	DefaultMarginRedlinePct     json.Number
	SpecialDiscountThresholdPct json.Number
	DefaultTaxRate              json.Number
	RequireVoucherForSpecial    bool
}

func validPercent(v json.Number) bool {
	return amountPattern.MatchString(v.String()) && ratePattern.MatchString(percentToRate(v).String())
}

func validRule(key string, raw []byte) bool {
	switch key {
	case "sales_renewal_ops":
		return validOpsRules(raw)
	case "custom_fields":
		return validCustomFields(raw)
	case "pricing":
		var p pricingRules
		if json.Unmarshal(raw, &p) != nil {
			return false
		}
		for _, v := range []json.Number{p.DefaultMarginRedlinePct, p.SpecialDiscountThresholdPct, p.DefaultTaxRate} {
			if v != "" && !validPercent(v) {
				return false
			}
		}
	case "commerce":
		var r struct {
			OverdueWarningDays, PurchaseOverdueWarningDays  int
			DiscountAlertThresholdPct                       float64
			AbnormalContractTypes, ContractRejectCategories []string
			DefaultInvoiceType                              string
			InvoiceTypeOptions                              []struct {
				Label   string
				TaxRate float64
			}
		}
		if json.Unmarshal(raw, &r) != nil || r.OverdueWarningDays < 0 || r.PurchaseOverdueWarningDays < 0 || r.DiscountAlertThresholdPct < 0 || r.DiscountAlertThresholdPct > 100 {
			return false
		}
		for _, o := range r.InvoiceTypeOptions {
			if strings.TrimSpace(o.Label) == "" || o.TaxRate < 0 || o.TaxRate > 100 {
				return false
			}
		}
	case "crm":
		var r struct {
			CustomerSilenceDays, LeadRecycleDays, ChannelInactiveWarnDays int
			ChannelRebateRates                                            []struct {
				Level                       string
				RebatePct, DefaultTargetWan float64
				CreditDays                  int
			}
		}
		if json.Unmarshal(raw, &r) != nil || r.CustomerSilenceDays <= 0 || r.LeadRecycleDays <= 0 || r.ChannelInactiveWarnDays <= 0 {
			return false
		}
		for _, o := range r.ChannelRebateRates {
			if o.Level == "" || o.RebatePct < 0 || o.RebatePct > 100 || o.DefaultTargetWan < 0 || o.CreditDays < 0 {
				return false
			}
		}
	case "delivery":
		var r struct {
			KcpRequiredGrades      []string
			OverdueRiskBucketsDays []int
		}
		if json.Unmarshal(raw, &r) != nil {
			return false
		}
		for _, day := range r.OverdueRiskBucketsDays {
			if day <= 0 {
				return false
			}
		}
	}
	return true
}
func (s service) ruleSet(c *gin.Context) {
	key := c.Param("key")
	name, ok := ruleNames[key]
	if !ok {
		response.NotFound(c, "规则不存在")
		return
	}
	db := s.deps.DB.WithContext(c.Request.Context())
	storageKey := key
	if tenant := shared.TenantOf(c); tenant != "default" && (key == "sales_renewal_ops" || key == "custom_fields") {
		storageKey += ":" + tenant
	}
	var payload json.RawMessage
	if c.Request.Method == http.MethodGet {
		var row struct {
			Payload json.RawMessage `gorm:"type:jsonb"`
		}
		query := db.Table("sys_business_rule_sets").Select("payload")
		if storageKey != key {
			query = query.Where("rule_key IN ?", []string{storageKey, key + "_seed"}).Order(clause.OrderBy{Expression: clause.Expr{SQL: "CASE WHEN rule_key=? THEN 0 ELSE 1 END", Vars: []any{storageKey}}})
		} else {
			query = query.Where("rule_key=?", key)
		}
		err := query.Take(&row).Error
		commerce.RuleResult(c, row.Payload, err)
		return
	}
	var fields map[string]json.RawMessage
	if c.ShouldBindJSON(&fields) != nil {
		response.BadRequest(c, "请检查规则内容")
		return
	}
	if nested, ok := fields["payload"]; ok {
		fields = nil
		if json.Unmarshal(nested, &fields) != nil {
			response.BadRequest(c, "请检查规则内容")
			return
		}
	}
	if len(fields) == 0 {
		response.BadRequest(c, "请检查规则内容")
		return
	}
	actor := shared.CurrentUser(c).ID
	err := db.Transaction(func(tx *gorm.DB) error {
		if storageKey != key {
			if err := tx.Exec("INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload) SELECT ?,rule_name,payload FROM sys_business_rule_sets WHERE rule_key=? ON CONFLICT DO NOTHING", storageKey, key+"_seed").Error; err != nil {
				return err
			}
		}
		var existing struct {
			Payload json.RawMessage `gorm:"type:jsonb"`
		}
		if err := tx.Table("sys_business_rule_sets").Clauses(clause.Locking{Strength: "UPDATE"}).Where("rule_key=?", storageKey).Limit(1).Find(&existing).Error; err != nil {
			return err
		}
		merged := map[string]json.RawMessage{}
		if len(existing.Payload) > 0 {
			if err := json.Unmarshal(existing.Payload, &merged); err != nil {
				return err
			}
		}
		for k, v := range fields {
			if string(v) == "null" || (key == "pricing" && (k == "defaultMarginRedlinePct" || k == "specialDiscountThresholdPct" || k == "defaultTaxRate") && !validPercent(json.Number(v))) {
				return invalid("请检查规则内容")
			}
			merged[k] = v
		}
		raw, err := json.Marshal(merged)
		if err != nil || !validRule(key, raw) {
			return invalid("请检查规则内容")
		}
		payload = raw
		if err := tx.Exec(`INSERT INTO sys_business_rule_sets(rule_key,rule_name,payload,updated_by)
    VALUES (?,?,?::jsonb,?) ON CONFLICT(rule_key) DO UPDATE SET payload=EXCLUDED.payload,
    version=sys_business_rule_sets.version+1,updated_by=EXCLUDED.updated_by,updated_at=now()`, storageKey, name, string(raw), actor).Error; err != nil {
			return err
		}
		binding := map[string][2]string{
			"pricing":  {"defaultMarginRedlinePct", "sales.margin.redline_pct"},
			"crm":      {"leadRecycleDays", "sales.pool.recycle_days"},
			"delivery": {"kcpRequiredGrades", "consign.kcp.required_grades"},
		}[key]
		if v := fields[binding[0]]; binding[0] != "" && v != nil {
			if key == "pricing" {
				if err := tx.Exec("UPDATE sys_margin_redlines SET min_margin_rate=?::numeric/100,updated_at=now() WHERE product_line='' AND vendor_brand=''", string(v)).Error; err != nil {
					return err
				}
			}
			return commerce.SyncConfig(tx, binding[1], string(v), actor)
		}
		return nil
	})
	reply(c, payload, err)
}

type marginItem struct {
	ID           string      `json:"id"`
	ProductLine  string      `json:"productLine"`
	VendorBrand  string      `json:"vendorBrand"`
	MinMarginPct json.Number `json:"minMarginPct"`
	Enabled      bool        `json:"enabled"`
	Remark       string      `json:"remark"`
	UpdatedAt    time.Time   `json:"updatedAt"`
}

const marginColumns = "id,product_line,vendor_brand,round(min_margin_rate*100,2) AS min_margin_pct,enabled,remark,updated_at"

func (s service) margins(c *gin.Context) {
	db := s.deps.DB.WithContext(c.Request.Context())
	q := db.Table("sys_margin_redlines")
	id := c.Param("id")
	switch c.Request.Method {
	case http.MethodGet:
		if strings.HasSuffix(c.FullPath(), "/sales/margin-redlines") {
			q = q.Where("enabled")
		}
		rows := []marginItem{}
		err := q.Select(marginColumns).Order("product_line,vendor_brand").Find(&rows).Error
		commerce.RuleResult(c, rows, err)
		return
	case http.MethodDelete:
		err := commerce.Changed(q.Where("id=?", id).Delete(&marginItem{}))
		commerce.RuleResult(c, gin.H{"id": id}, err)
		return
	}
	v := marginItem{Enabled: true}
	if id != "" {
		if err := q.Select(marginColumns).Where("id=?", id).Take(&v).Error; err != nil {
			commerce.RuleResult(c, nil, err)
			return
		}
	}
	if c.ShouldBindJSON(&v) != nil || !validPercent(v.MinMarginPct) {
		response.BadRequest(c, "毛利红线须在 0% 至 100% 之间")
		return
	}
	if id == "" {
		id = uuid.NewString()
	}
	v.ID = id
	v.ProductLine = strings.TrimSpace(v.ProductLine)
	v.VendorBrand = strings.TrimSpace(v.VendorBrand)
	v.UpdatedAt = time.Now()
	data := map[string]any{"id": id, "product_line": v.ProductLine, "vendor_brand": v.VendorBrand, "min_margin_rate": percentToRate(v.MinMarginPct), "enabled": v.Enabled, "remark": v.Remark, "updated_at": v.UpdatedAt}
	var err error
	if c.Request.Method == http.MethodPost {
		err = db.Table("sys_margin_redlines").Create(data).Error
	} else {
		err = commerce.Changed(db.Table("sys_margin_redlines").Where("id=?", id).Updates(data))
	}
	commerce.RuleResult(c, v, err)
}
