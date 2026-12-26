package methodology

import (
	"encoding/json"
	"time"

	"zhonganoa-server/internal/shared"
)

type service struct{ deps *shared.Deps }
type invalid string

func (e invalid) Error() string { return string(e) }

type Config struct {
	StageWarnDays       int         `json:"stageWarnDays"`
	StageEscalationDays int         `json:"stageEscalationDays"`
	PresetID            string      `json:"presetId"`
	Stages              []Stage     `json:"stages"`
	AnalysisItems       []Dimension `json:"analysisItems"`
}
type Stage struct {
	StageKey    string       `json:"stageKey"`
	Code        string       `json:"code"`
	Title       string       `json:"title"`
	GroupLabel  string       `json:"groupLabel"`
	WinRate     int          `json:"winRate"`
	Locked      bool         `json:"locked"`
	Checkpoints []Checkpoint `json:"checkpoints"`
}
type Checkpoint struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Required bool   `json:"required"`
}
type Dimension struct {
	ID           string `json:"id"`
	Enabled      bool   `json:"enabled"`
	Section      string `json:"section"`
	IsCenterCore bool   `json:"isCenterCore"`
}
type Entry struct {
	Content   string `json:"content"`
	Achieved  bool   `json:"achieved"`
	UpdatedAt string `json:"updatedAt,omitempty"`
}
type Analysis struct {
	ProjectID string           `json:"projectId" gorm:"primaryKey"`
	Elements  map[string]Entry `json:"elements" gorm:"column:elements_json;serializer:json"`
	Trend     map[string]Entry `json:"trend" gorm:"column:trend_json;serializer:json"`
	Strategy  map[string]Entry `json:"strategy" gorm:"column:strategy_json;serializer:json"`
	WCount    int              `json:"wCount"`
	FCount    int              `json:"fCount"`
	WinLevel  string           `json:"winLevel" gorm:"-"`
	WinGrade  string           `json:"winGrade"`
	UpdatedAt time.Time        `json:"updatedAt"`
	Entries   map[string]Entry `json:"entries" gorm:"-"`
}
type project struct {
	ID, Name, CustomerID, CustomerName, OwnerID, Stage, NextPlan string
	ExpectedAmount                                               json.Number
	ContractID                                                   string `gorm:"-"`
	StageActive, IsIronTriangle, PriceApproved                   bool
}

type PriceItem struct {
	ApprovalID        string      `json:"-"`
	ProductLine       string      `json:"productLine"`
	VendorBrand       string      `json:"vendorBrand"`
	ProductModel      string      `json:"productModel"`
	Quantity          int         `json:"quantity"`
	ListPrice         json.Number `json:"listPrice"`
	SalesUnitPrice    json.Number `json:"salesUnitPrice"`
	PurchaseUnitPrice json.Number `json:"purchaseUnitPrice,omitempty"`
	SalesDiscount     json.Number `json:"salesDiscount"`
	PurchaseDiscount  json.Number `json:"purchaseDiscount,omitempty"`
	TaxRate           json.Number `json:"taxRate"`
	IsStrategic       bool        `json:"isStrategic"`
	IsGift            bool        `json:"isGift"`
	ServiceYears      int         `json:"serviceYears"`
}
type Payment struct {
	ID                   int64        `json:"id,string,omitempty" gorm:"primaryKey;autoIncrement"`
	VoucherName          string       `json:"-"`
	VoucherType          string       `json:"-"`
	VoucherSize          int64        `json:"-"`
	VoucherUploadedBy    string       `json:"-"`
	VoucherUploadedAt    *time.Time   `json:"-"`
	Voucher              *voucherInfo `json:"voucher,omitempty" gorm:"-"`
	CanUploadVoucher     bool         `json:"canUploadVoucher,omitempty" gorm:"-"`
	ApprovalID           string       `json:"-"`
	SupplierName         string       `json:"supplierName"`
	BrandLine            string       `json:"brandLine"`
	PaymentCycle         string       `json:"paymentCycle"`
	DueDate              *string      `json:"dueDate,omitempty"`
	PurchaseAmount       json.Number  `json:"purchaseAmount"`
	PurchaseDiscountRate json.Number  `json:"purchaseDiscountRate"`
	IsSpecialPurchase    bool         `json:"isSpecialPurchase"`
	VendorApprovalNo     string       `json:"vendorApprovalNo"`
	ObjectKey            string       `json:"-"`
}
type Financials struct {
	SalesTotal      json.Number `json:"salesTotal"`
	PurchaseCost    json.Number `json:"purchaseCost,omitempty"`
	ExpenseEstimate json.Number `json:"expenseEstimate"`
	NetMargin       json.Number `json:"netMargin,omitempty"`
	MarginRate      json.Number `json:"marginRate,omitempty"`
	RedlineRate     json.Number `json:"redlineRate"`
	BelowRedline    bool        `json:"belowRedline"`
	StrategicAmount json.Number `json:"strategicAmount"`
	IsSpecial       bool        `json:"isSpecial"`
}
type QuoteFields struct {
	Title             string `json:"title"`
	BusinessType      string `json:"businessType"`
	ServiceType       string `json:"serviceType"`
	ApplyReason       string `json:"applyReason"`
	SalesPaymentCycle string `json:"salesPaymentCycle"`
}

type Approval struct {
	ProjectOwner string `json:"-" gorm:"->"`
	Reviewer     bool   `json:"-" gorm:"->"`
	QuoteFields
	ID                   string `json:"id"`
	ApprovalNo           string `json:"approvalNo"`
	ProjectID            string `json:"projectId"`
	ProjectName          string `json:"projectName"`
	CustomerName         string `json:"customerName"`
	OwnerID              string `json:"ownerId"`
	OwnerName            string `json:"ownerName,omitempty" gorm:"->"`
	Brand                string `json:"brand,omitempty" gorm:"->"`
	Financials           `gorm:"embedded"`
	SalesDiscountRate    json.Number `json:"salesDiscountRate,omitempty" gorm:"-"`
	PurchaseDiscountRate json.Number `json:"purchaseDiscountRate,omitempty" gorm:"-"`
	Status               string      `json:"status"`
	WorkflowID           string      `json:"workflowId"`
	CurrentNodeName      string      `json:"currentNodeName,omitempty" gorm:"->"`
	PendingTaskID        string      `json:"pendingTaskId,omitempty" gorm:"-"`
	PendingTaskAction    string      `json:"pendingTaskAction,omitempty" gorm:"-"`
	CreatedAt            time.Time   `json:"createdAt" gorm:"->"`
	Items                []PriceItem `json:"items,omitempty" gorm:"-"`
	Payments             []Payment   `json:"payments,omitempty" gorm:"-"`
	Excl                 *Financials `json:"excl,omitempty" gorm:"-"`
}

func (a *Approval) mask() {
	a.PurchaseCost, a.NetMargin, a.MarginRate, a.PurchaseDiscountRate = "", "", "", ""
	a.Payments = nil
	a.Excl = nil
	for i := range a.Items {
		a.Items[i].PurchaseUnitPrice, a.Items[i].PurchaseDiscount = "", ""
	}
}
