package assetchannel

import (
	"encoding/json"
	"fmt"
	"time"
)

// Date 保留 PostgreSQL DATE 的日历日期，避免转换时区后跨日。
type Date string

func (d *Date) Scan(value any) error {
	switch v := value.(type) {
	case time.Time:
		*d = Date(v.Format(time.DateOnly))
	case string:
		*d = Date(v)
	default:
		return fmt.Errorf("invalid date: %T", value)
	}
	return nil
}

type Record struct {
	ID        string    `json:"id" gorm:"primaryKey"`
	OwnerID   string    `json:"ownerId"`
	DeptID    string    `json:"deptId"`
	CreatedAt time.Time `json:"createdAt"`
}

type Asset struct {
	Record
	CustomerID   string `json:"customerId"`
	CustomerName string `json:"customerName"`
	ProductName  string `json:"productName"`
	ContractName string `json:"contractName"`
	ContractNo   string `json:"contractNo"`
	VendorBrand  string `json:"vendorBrand"`
	ProductModel string `json:"productModel"`
	SNCode       string `json:"snCode" gorm:"column:sn_code"`
	GatewayID    string `json:"gatewayId"`
	Quantity     int    `json:"quantity"`
	ServiceStart Date   `json:"serviceStart" gorm:"type:date"`
	ServiceEnd   Date   `json:"serviceEnd" gorm:"type:date"`
	Remark       string `json:"remark"`
}

func (Asset) TableName() string { return "crm_customer_assets" }

type assetItem struct {
	Asset
	RemainingDays  int    `json:"remainingDays"`
	WarrantyStatus string `json:"warrantyStatus"`
	InWarranty     bool   `json:"inWarranty"`
}

type customerGroup struct {
	CustomerID      string         `json:"customerId"`
	CustomerName    string         `json:"customerName"`
	TotalUnits      int            `json:"totalUnits"`
	Brands          []string       `json:"brands"`
	NearestExpiry   Date           `json:"nearestExpiry"`
	WarrantySummary map[string]int `json:"warrantySummary"`
	Items           []assetItem    `json:"items"`
}

type partner struct {
	Contacts       []partnerContact      `json:"-" gorm:"serializer:json;type:jsonb"`
	Followers      map[string]bool       `json:"-" gorm:"serializer:json;type:jsonb"`
	QActuals       map[string]float64    `json:"qActuals,omitempty" gorm:"-"`
	MonthlyActuals [12]float64           `json:"monthlyActuals" gorm:"-"`
	Relations      map[string]relation   `json:"-" gorm:"serializer:json;type:jsonb"`
	Briefings      []briefing            `json:"-" gorm:"serializer:json;type:jsonb"`
	CoopStage      string                `json:"coopStage"`
	TierGroup      string                `json:"tierGroup"`
	Specialist     string                `json:"serviceSpecialistName"`
	Profile        partnerProfile        `gorm:"serializer:json;type:jsonb" json:"-"`
	Targets        map[int]channelTarget `gorm:"serializer:json;type:jsonb" json:"-"`
	ReportYear     int                   `gorm:"-" json:"-"`
	OwnerName      string                `gorm:"->" json:"owner"`
	Logs           []followLog           `gorm:"foreignKey:PartnerID" json:"followLogs"`
	Record
	Code         string      `json:"code"`
	Name         string      `json:"name"`
	Level        string      `json:"level"`
	Region       string      `json:"region"`
	CreditLimit  json.Number `json:"creditLimit" gorm:"type:numeric(18,2)"`
	ContactName  string      `json:"contactName"`
	ContactPhone string      `json:"contactPhone"`
	LastVisitAt  *time.Time  `json:"lastVisitAt"`
	AnnualOutput json.Number `json:"annualOutput" gorm:"type:numeric(18,2)"`
	Brands       []string    `json:"brands" gorm:"column:brands_json;serializer:json;type:jsonb"`
	Status       string      `json:"status"`
}

func (partner) TableName() string { return "chn_partners" }

type followLog struct {
	ID         string    `json:"id"`
	PartnerID  string    `json:"channelId"`
	OperatorID string    `json:"operatorId"`
	Content    string    `json:"content"`
	CreatedAt  time.Time `json:"createdAt"`
}

func (followLog) TableName() string { return "chn_follow_logs" }

type handoverLog struct {
	ID          string
	PartnerID   string
	FromOwnerID string
	ToOwnerID   string
	OperatorID  string
	Reason      string
	CreatedAt   time.Time
}

func (handoverLog) TableName() string { return "chn_handover_logs" }

type supplier struct {
	Record
	Code         string   `json:"code"`
	Name         string   `json:"name"`
	Tier         string   `json:"tier"`
	BrandLines   []string `json:"brandLines" gorm:"serializer:json;type:jsonb"`
	Bank         string   `json:"bank"`
	Account      string   `json:"account"`
	PaymentTerm  string   `json:"paymentTerm"`
	ContactName  string   `json:"contactName"`
	ContactPhone string   `json:"contactPhone"`
	Status       string   `json:"status"`
}

func (supplier) TableName() string { return "bas_suppliers" }

type product struct {
	Record
	Code           string      `json:"code"`
	Name           string      `json:"name"`
	VendorBrand    string      `json:"vendorBrand"`
	Model          string      `json:"model"`
	InvoiceName    string      `json:"invoiceName"`
	Category       string      `json:"category"`
	Spec           string      `json:"spec"`
	Unit           string      `json:"unit"`
	ListPrice      json.Number `json:"listPrice" gorm:"type:numeric(18,2)"`
	IsStrategic    bool        `json:"isStrategic"`
	WarrantyMonths int         `json:"warrantyMonths"`
	Status         string      `json:"status"`
}

func (product) TableName() string { return "bas_products" }

// The product form uses brand. Keep vendorBrand for existing clients.
func (p product) MarshalJSON() ([]byte, error) {
	type fields product
	return json.Marshal(struct {
		fields
		Brand string `json:"brand"`
	}{fields(p), p.VendorBrand})
}
