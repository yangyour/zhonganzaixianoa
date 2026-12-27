package commerce

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// 规则中心独立鉴权，公开选项不要求用户拥有相应业务菜单。
func RuleAccess(admin bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := shared.CurrentUser(c)
		if u == nil || u.ID == "" {
			response.Unauthorized(c, "请先登录")
			c.Abort()
		} else if admin && !u.IsAdmin {
			response.Forbidden(c, "仅管理员可操作")
			c.Abort()
		}
	}
}

func RuleResult(c *gin.Context, data any, err error) {
	var pg *pgconn.PgError
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "规则不存在")
	case errors.As(err, &pg) && pg.Code == "23505":
		response.BadRequest(c, "该规则已存在")
	default:
		_ = c.Error(err)
		response.ServerError(c, "规则操作失败")
	}
}

// 兼容尚未安装规则中心的旧业务库。已安装时读取异常交给调用方处理。
func ReadRule(db *gorm.DB, key string, out any) error {
	ok, err := exists(db, "sys_business_rule_sets")
	if err != nil || !ok {
		return err
	}
	var row struct{ Payload string }
	res := db.Table("sys_business_rule_sets").Select("payload::text AS payload").Where("rule_key=?", key).Limit(1).Find(&row)
	if res.Error != nil || res.RowsAffected == 0 {
		return res.Error
	}
	return json.Unmarshal([]byte(row.Payload), out)
}

func ConfigValue(db *gorm.DB, key string) (string, error) {
	ok, err := exists(db, "sys_configs")
	if err != nil || !ok {
		return "", err
	}
	var row struct{ ConfigValue string }
	err = db.Table("sys_configs").Select("config_value").Where("config_key=?", key).Limit(1).Find(&row).Error
	return strings.TrimSpace(row.ConfigValue), err
}

func SyncConfig(tx *gorm.DB, key, value, actor string) error {
	r := tx.Table("sys_configs").Where("config_key=?", key).Updates(map[string]any{"config_value": value, "updated_by": actor, "updated_at": time.Now()})
	if r.Error == nil && r.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return r.Error
}

type milestone struct {
	Name    string  `json:"name"`
	Ratio   float64 `json:"ratio"`
	Trigger string  `json:"trigger"`
}
type clauseText struct {
	Title   string `json:"title"`
	Content string `json:"content"`
}
type contractTemplate struct {
	ID                string       `json:"id" gorm:"primaryKey"`
	Code              string       `json:"code"`
	Name              string       `json:"name"`
	TemplateType      string       `json:"templateType"`
	IsDefault         bool         `json:"isDefault"`
	Enabled           bool         `json:"enabled"`
	CompanyName       string       `json:"companyName"`
	TaxNo             string       `json:"taxNo"`
	BankName          string       `json:"bankName"`
	BankAccount       string       `json:"bankAccount"`
	SealText          string       `json:"sealText"`
	SealCode          string       `json:"sealCode"`
	PaymentMilestones []milestone  `json:"paymentMilestones" gorm:"serializer:json"`
	Clauses           []clauseText `json:"clauses" gorm:"serializer:json"`
	UpdatedAt         time.Time    `json:"updatedAt"`
}

func (contractTemplate) TableName() string { return "sys_contract_templates" }

func (t *contractTemplate) valid() bool {
	t.Name = strings.TrimSpace(t.Name)
	t.Code = strings.TrimSpace(t.Code)
	t.CompanyName = strings.TrimSpace(t.CompanyName)
	if !t.Enabled {
		t.IsDefault = false
	}
	if t.Name == "" || t.Code == "" || t.CompanyName == "" {
		return false
	}
	if t.TemplateType != "sales" && t.TemplateType != "service" && t.TemplateType != "custom" {
		return false
	}
	if t.PaymentMilestones == nil {
		t.PaymentMilestones = []milestone{}
	}
	if t.Clauses == nil {
		t.Clauses = []clauseText{}
	}
	var total float64
	for _, p := range t.PaymentMilestones {
		if strings.TrimSpace(p.Name) == "" || p.Ratio < 0 || p.Ratio > 100 {
			return false
		}
		total += p.Ratio
	}
	return len(t.PaymentMilestones) == 0 || (total >= 99.999999 && total <= 100.000001)
}

func (m module) templates(c *gin.Context) {
	rows := []contractTemplate{}
	db := m.db(c)
	if c.Request.Method == http.MethodGet {
		if strings.HasSuffix(c.FullPath(), "/commerce/contract-templates") {
			db = db.Where("enabled")
		}
		err := db.Order("is_default DESC,code").Find(&rows).Error
		RuleResult(c, rows, err)
		return
	}
	t := contractTemplate{Enabled: true, TemplateType: "sales"}
	id := c.Param("id")
	if c.Request.Method != http.MethodDelete {
		if id != "" {
			if err := db.Take(&t, "id=?", id).Error; err != nil {
				RuleResult(c, nil, err)
				return
			}
		}
		if c.ShouldBindJSON(&t) != nil || !t.valid() {
			response.BadRequest(c, "请检查模板名称、签约主体和付款比例")
			return
		}
		if id == "" {
			t.ID = uuid.NewString()
		} else {
			t.ID = id
		}
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		if c.Request.Method == http.MethodDelete {
			return Changed(tx.Delete(&contractTemplate{}, "id=?", id))
		}
		if t.IsDefault {
			if err := tx.Model(&contractTemplate{}).Where("is_default AND template_type=? AND id<>?", t.TemplateType, t.ID).Update("is_default", false).Error; err != nil {
				return err
			}
		}
		if id == "" {
			return tx.Create(&t).Error
		}
		return Changed(tx.Model(&t).Select("*").Updates(&t))
	})
	RuleResult(c, t, err)
}

func Changed(res *gorm.DB) error {
	if res.Error == nil && res.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return res.Error
}

type commerceRules struct {
	OverdueWarningDays         int
	PurchaseOverdueWarningDays int
	DefaultInvoiceType         string
	InvoiceTypeOptions         []struct {
		Label   string
		TaxRate float64
	}
}

func loadCommerce(db *gorm.DB) (commerceRules, error) {
	rules := commerceRules{OverdueWarningDays: 7, PurchaseOverdueWarningDays: 7, DefaultInvoiceType: "数电专票 13%"}
	err := ReadRule(db, "commerce", &rules)
	return rules, err
}
func (r commerceRules) invoice(label string) (string, float64) {
	if label == "" {
		label = r.DefaultInvoiceType
	}
	for _, o := range r.InvoiceTypeOptions {
		if o.Label == label {
			return label, o.TaxRate
		}
	}
	if strings.Contains(label, "6%") {
		return label, 6
	}
	return label, 13
}
