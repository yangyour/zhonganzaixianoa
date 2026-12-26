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

func (v money) String() string                { return fmt.Sprintf("%d.%02d", v/100, v%100) }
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

type contract struct {
	ID                 string          `json:"id"`
	ContractNo         string          `json:"code"`
	Title              string          `json:"title"`
	ProjectID          string          `json:"linkedProjectId"`
	CustomerID         string          `json:"customerId"`
	CustomerName       string          `json:"customer"`
	OwnerID            string          `json:"ownerId"`
	OwnerName          string          `json:"owner"`
	DeptID             string          `json:"deptId"`
	Brand              string          `json:"brand"`
	ContractMode       string          `json:"businessType"`
	TotalAmount        money           `json:"amount"`
	ReceivedAmount     money           `json:"receivedAmount"`
	InvoicedAmount     money           `json:"invoiceAmount"`
	PaymentTermDays    int             `json:"paymentTermDays"`
	DueDate            string          `json:"expiryDate"`
	FulfillmentNode    string          `json:"contractStageNode"`
	ProgressPct        int             `json:"progress"`
	Sealed             bool            `json:"sealed"`
	SealedAt           *time.Time      `json:"sealedAt"`
	SealedBy           string          `json:"sealedBy"`
	SignerName         string          `json:"signerName"`
	SealedPDFKey       string          `json:"sealedPdfKey"`
	DeliveredAt        *time.Time      `json:"deliveredAt"`
	ERPSynced          bool            `json:"erpSynced"`
	FinanceSynced      bool            `json:"financeSynced"`
	Status             string          `json:"status"`
	CreatedAt          time.Time       `json:"date"`
	LastReminder       json.RawMessage `json:"lastReminder,omitempty" gorm:"type:jsonb"`
	Attachments        json.RawMessage `json:"attachments" gorm:"type:jsonb"`
	AddressRecords     json.RawMessage `json:"addressRecords" gorm:"type:jsonb"`
	Warning            string          `json:"warning" gorm:"-"`
	DaysToExpiry       *int            `json:"daysToExpiry" gorm:"-"`
	PurchaseAmount     *money          `json:"purchaseAmount,omitempty"`
	LinkedPurchaseCode string          `json:"linkedPurchaseCode,omitempty"`
	PendingInbound     int             `json:"-"`
	PendingOutbound    int             `json:"-"`
}

type purchase struct {
	ID                 string    `json:"id"`
	OrderNo            string    `json:"code"`
	ContractID         string    `json:"contractId"`
	LinkedContractCode string    `json:"linkedContractCode"`
	Title              string    `json:"title"`
	SupplierName       string    `json:"customer"`
	Brand              string    `json:"brand"`
	TotalAmount        money     `json:"-"`
	PaidAmount         money     `json:"-"`
	Amount             any       `json:"amount" gorm:"-"`
	Paid               any       `json:"paidAmount" gorm:"-"`
	Status             string    `json:"status"`
	CreatedAt          time.Time `json:"date"`
}

type item struct {
	ProductName string `json:"productName"`
	UnitPrice   money  `json:"unitPrice"`
	Quantity    int    `json:"quantity"`
}
type purchaseInput struct {
	ContractID, LinkedContractCode, Title, SupplierName, Brand string
	Amount                                                     money
	Items                                                      []item
}
type stockInput struct {
	ContractID, PurchaseOrderID, Hub, Warehouse, ProductName, Remark string
	SNCodes                                                          []string
	WarrantyMonths, WarrantyYears                                    int
}

type financeInput struct {
	ContractID, ContractNo, PurchaseOrderID, CashFlowID, BankFlowNo  string
	InvoiceNo, InvoiceType, Remark                                   string
	FlowNo, Direction, AccountName, Counterparty, TradeDate, Summary string
	Amount                                                           money
}
type features struct{ purchase, finance, delivery, price bool }
