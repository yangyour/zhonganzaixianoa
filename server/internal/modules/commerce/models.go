package commerce

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"zhonganoa-server/internal/shared"
)

type module struct{ deps *shared.Deps }

type badRequest string

func (e badRequest) Error() string { return string(e) }

// 数据库存元，Go 内部按分运算。拒绝需四舍五入的输入，避免浮点和隐式截断。
type money int64

// Yuan 供原厂返点与采购共用同一分位金额格式。
type Yuan = money

func (v money) String() string {
	if v < 0 {
		return fmt.Sprintf("-%d.%02d", -(v / 100), -(v % 100))
	}
	return fmt.Sprintf("%d.%02d", v/100, v%100)
}
func (v money) Value() (driver.Value, error)  { return v.String(), nil }
func (v money) MarshalJSON() ([]byte, error)  { return []byte(v.String()), nil }
func (v *money) UnmarshalJSON(b []byte) error { return v.Scan(strings.Trim(string(b), "\"")) }
func (v *money) Scan(src any) error {
	var s string
	switch x := src.(type) {
	case string:
		s = x
	case []byte:
		s = string(x)
	default:
		return fmt.Errorf("金额格式错误 %T", src)
	}
	whole, part, dot := strings.Cut(s, ".")
	if len(whole) == 0 || len(whole) > 16 || len(part) > 2 || (dot && part == "") || strings.Trim(whole+part, "0123456789") != "" {
		return badRequest("金额最多保留两位小数")
	}
	n, err := strconv.ParseInt(whole+(part + "00")[:2], 10, 64)
	if err == nil {
		*v = money(n)
	}
	return err
}

func formatDateOnly(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.In(beijing).Format(time.DateOnly)
}

func formatDateTime(t *time.Time) string {
	if t == nil || t.IsZero() {
		return ""
	}
	return t.In(beijing).Format("2006-01-02 15:04")
}

func defaultPurchaseOwner(names ...string) string {
	for _, name := range names {
		trimmed := strings.TrimSpace(name)
		if trimmed != "" && trimmed != "未知" && trimmed != "未分配" {
			return trimmed
		}
	}
	return "未分配"
}

type contract struct {
	DeliveryAddress string `json:"deliveryAddress,omitempty" gorm:"-"`
	SalesTerms
	CommerceHandlerID      string          `json:"commerceHandlerId"`
	CommerceHandlerName    string          `json:"commerceHandlerName"`
	WorkflowID             string          `json:"workflowId,omitempty" gorm:"->"`
	ID                     string          `json:"id"`
	ContractNo             string          `json:"code"`
	Title                  string          `json:"title"`
	ProjectID              string          `json:"linkedProjectId"`
	CustomerID             string          `json:"customerId"`
	CustomerName           string          `json:"customer"`
	OwnerID                string          `json:"ownerId"`
	OwnerName              string          `json:"owner"`
	DeptID                 string          `json:"deptId"`
	Brand                  string          `json:"brand"`
	ContractMode           string          `json:"businessType"`
	TotalAmount            money           `json:"amount"`
	ReceivedAmount         money           `json:"receivedAmount"`
	InvoicedAmount         money           `json:"invoiceAmount"`
	PaymentTermDays        int             `json:"paymentTermDays"`
	DueDate                string          `json:"expiryDate"`
	FulfillmentNode        string          `json:"contractStageNode"`
	ProgressPct            int             `json:"progress"`
	Sealed                 bool            `json:"sealed"`
	SealedAt               *time.Time      `json:"-"`
	SealedBy               string          `json:"sealedBy"`
	SignerName             string          `json:"signerName"`
	SealCode               string          `json:"sealCode,omitempty"`
	SealedTemplateSnapshot json.RawMessage `json:"-" gorm:"type:jsonb"`
	SealTemplate           string          `json:"templateType"`
	PerforationSeal        bool            `json:"includePerforationSeal"`
	SealedPDFKey           string          `json:"sealedPdfKey"`
	DeliveredAt            *time.Time      `json:"-"`
	ERPSynced              bool            `json:"erpSynced"`
	FinanceSynced          bool            `json:"financeSynced"`
	Status                 string          `json:"status"`
	CreatedAt              time.Time       `json:"-"`
	LastReminder           json.RawMessage `json:"lastReminder,omitempty" gorm:"type:jsonb"`
	Attachments            json.RawMessage `json:"attachments" gorm:"type:jsonb"`
	AddressRecords         json.RawMessage `json:"addressRecords" gorm:"type:jsonb"`
	Warning                string          `json:"warning" gorm:"-"`
	DaysToExpiry           *int            `json:"daysToExpiry" gorm:"-"`
	PurchaseAmount         *money          `json:"purchaseAmount,omitempty"`
	LinkedPurchaseCode     string          `json:"linkedPurchaseCode,omitempty"`
	PendingInbound         int             `json:"-"`
	PendingOutbound        int             `json:"-"`
}

func (s contract) MarshalJSON() ([]byte, error) {
	type alias contract
	a := alias(s)
	if len(a.DueDate) >= 10 {
		a.DueDate = a.DueDate[:10]
	}
	var addresses []struct{ Address string }
	if len(s.AddressRecords) > 0 {
		if err := json.Unmarshal(s.AddressRecords, &addresses); err == nil && len(addresses) > 0 {
			a.DeliveryAddress = addresses[0].Address
		}
	}
	var sealedAt, deliveredAt *string
	if v := formatDateTime(s.SealedAt); v != "" {
		sealedAt = &v
	}
	if s.DeliveredAt != nil && !s.DeliveredAt.IsZero() {
		v := formatDateOnly(*s.DeliveredAt)
		deliveredAt = &v
	}
	return json.Marshal(struct {
		alias
		Date        string  `json:"date"`
		SealedAt    *string `json:"sealedAt"`
		DeliveredAt *string `json:"deliveredAt"`
	}{
		alias:       a,
		Date:        formatDateOnly(s.CreatedAt),
		SealedAt:    sealedAt,
		DeliveredAt: deliveredAt,
	})
}

type purchase struct {
	Warning            string     `json:"warning" gorm:"-"`
	DaysToExpiry       *int       `json:"daysToExpiry" gorm:"-"`
	ReviewStatus       string     `json:"-" gorm:"->"`
	WorkflowID         string     `json:"workflowId,omitempty" gorm:"->"`
	ID                 string     `json:"id"`
	OrderNo            string     `json:"code"`
	ContractID         string     `json:"contractId"`
	LinkedContractCode string     `json:"linkedContractCode" gorm:"->;column:linked_contract_code"`
	Title              string     `json:"title"`
	SupplierName       string     `json:"customer"`
	OwnerName          string     `json:"-" gorm:"->;column:owner_name"`
	Brand              string     `json:"brand"`
	TotalAmount        money      `json:"-"`
	InvoicedAmount     money      `json:"-"`
	InvoiceAmount      any        `json:"invoiceAmount" gorm:"-"`
	Remark             string     `json:"remark"`
	ERPSynced          bool       `json:"erpSynced"`
	PaidAmount         money      `json:"-"`
	DueDate            *time.Time `json:"-" gorm:"type:date"`
	Amount             any        `json:"amount" gorm:"-"`
	Paid               any        `json:"paidAmount" gorm:"-"`
	Status             string     `json:"status"`
	InboundBatches     int        `json:"inboundBatches" gorm:"->;column:inbound_batches"`
	InboundSnCount     int        `json:"inboundSnCount" gorm:"->;column:inbound_sn_count"`
	OutboundBatches    int        `json:"outboundBatches" gorm:"->;column:outbound_batches"`
	InboundStatus      string     `json:"inboundStatus" gorm:"-"`
	InboundProgress    int        `json:"inboundProgress" gorm:"-"`
	Progress           int        `json:"progress" gorm:"-"`
	CreatedAt          time.Time  `json:"-"`
}

func (p *purchase) enrich(fallbackOwners ...string) {
	candidates := make([]string, 0, 1+len(fallbackOwners))
	candidates = append(candidates, p.OwnerName)
	candidates = append(candidates, fallbackOwners...)
	if p.ReviewStatus != "" {
		p.Status = p.ReviewStatus
	}
	p.OwnerName = defaultPurchaseOwner(candidates...)

	switch strings.TrimSpace(p.Status) {
	case "草稿":
		p.InboundStatus, p.InboundProgress, p.Progress = "待到货", 0, 10
	case "待审批", "审批中":
		p.InboundStatus, p.InboundProgress, p.Progress = "待到货", 0, 20
	case "待入库":
		if p.InboundBatches > 0 {
			p.InboundStatus, p.InboundProgress, p.Progress = "部分入库", 55, 55
		} else {
			p.InboundStatus, p.InboundProgress, p.Progress = "待到货", 0, 45
		}
	case "部分入库":
		p.InboundStatus, p.InboundProgress, p.Progress = "部分入库", 60, 60
	case "已入库", "待出库":
		p.InboundStatus, p.InboundProgress, p.Progress = "已入库", 100, 75
	case "已出库":
		p.InboundStatus, p.InboundProgress = "已入库", 100
		if p.TotalAmount > 0 && p.PaidAmount >= p.TotalAmount {
			p.Progress = 100
		} else {
			p.Progress = 90
		}
	case "已完成":
		p.InboundStatus, p.InboundProgress, p.Progress = "已入库", 100, 100
	default:
		if p.OutboundBatches > 0 {
			p.InboundStatus, p.InboundProgress, p.Progress = "已入库", 100, 85
		} else if p.InboundBatches > 0 {
			p.InboundStatus, p.InboundProgress, p.Progress = "已入库", 100, 70
		} else {
			p.InboundStatus, p.InboundProgress, p.Progress = "待到货", 0, 40
		}
	}
}

func (p purchase) MarshalJSON() ([]byte, error) {
	if p.InboundStatus == "" || strings.TrimSpace(p.OwnerName) == "" {
		p.enrich()
	}
	type alias purchase
	owner := defaultPurchaseOwner(p.OwnerName)
	var expiry *string
	if p.DueDate != nil {
		date := p.DueDate.Format(time.DateOnly)
		expiry = &date
	}
	return json.Marshal(struct {
		alias
		Owner      string  `json:"owner"`
		OwnerName  string  `json:"ownerName"`
		ExpiryDate *string `json:"expiryDate"`
		Date       string  `json:"date"`
	}{
		alias:      alias(p),
		Owner:      owner,
		OwnerName:  owner,
		ExpiryDate: expiry,
		Date:       formatDateOnly(p.CreatedAt),
	})
}

type item struct {
	ProductName string `json:"productName"`
	UnitPrice   money  `json:"unitPrice"`
	Quantity    int    `json:"quantity"`
}
type purchaseInput struct {
	DueDate                                                            *time.Time
	ContractID, LinkedContractCode, Title, SupplierName, Brand, Remark string
	Amount                                                             money
	Items                                                              []item
}
type stockInput struct {
	ContractID, PurchaseOrderID, Hub, Warehouse, ProductName, Remark, LogisticsNo, Recipient string
	SNCodes                                                                                  []string
	WarrantyMonths, WarrantyYears                                                            int
}

type financeInput struct {
	IdempotencyKey                                                   string
	Hub, ContractCode                                                string
	TaxRate                                                          *float64
	ContractID, ContractNo, PurchaseOrderID, CashFlowID, BankFlowNo  string
	InvoiceNo, InvoiceType, Remark                                   string
	FlowNo, Direction, AccountName, Counterparty, TradeDate, Summary string
	Amount                                                           money
}
type features struct{ purchase, finance, delivery, price bool }
