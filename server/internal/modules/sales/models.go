package sales

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"time"
)

// 金额在 API 和 PostgreSQL 中用元，Go 中用分。拒绝超出分的精度。
type money int64

const maxAmount money = 999999999999999999

func (m *money) parse(s string) error {
	n, ok := new(big.Rat).SetString(s)
	if ok {
		n.Mul(n, big.NewRat(100, 1))
		if n.IsInt() && n.Sign() >= 0 && n.Num().IsInt64() {
			*m = money(n.Num().Int64())
			return nil
		}
	}
	return errors.New("金额不正确")
}

func (m *money) UnmarshalJSON(b []byte) error {
	if err := m.parse(string(b)); err != nil || *m > maxAmount {
		return errors.New("金额不正确")
	}
	return nil
}

func (m money) String() string { return fmt.Sprintf("%d.%02d", m/100, m%100) }

func (m money) MarshalJSON() ([]byte, error) { return []byte(m.String()), nil }

func (m money) Value() (driver.Value, error) { return m.String(), nil }

func (m *money) Scan(v any) error { return m.parse(fmt.Sprint(v)) }

type lead struct {
	RecycleOverdue       bool      `json:"recycleOverdue" gorm:"->;-:migration"`
	ID                   string    `json:"id"`
	LeadNo               string    `json:"leadNo"`
	Title                string    `json:"title"`
	CustomerID           string    `json:"customerId"`
	CustomerName         string    `json:"customerName"`
	Source               string    `json:"source"`
	VendorBrand          string    `json:"vendorBrand"`
	EstimatedAmount      money     `json:"estimatedAmount"`
	Status               string    `json:"status"`
	OwnerID              *string   `json:"ownerId"`
	OwnerName            string    `json:"ownerName"`
	DeptID               string    `json:"deptId"`
	ConvertedProjectCode string    `json:"convertedProjectCode,omitempty" gorm:"->;-:migration"`
	ConvertedProjectID   *string   `json:"convertedProjectId"`
	CreatedAt            time.Time `json:"createdAt"`
	UpdatedAt            time.Time `json:"updatedAt"`
	Comments             []comment `json:"comments" gorm:"foreignKey:LeadID"`
}

func (lead) TableName() string { return "sal_leads" }

type comment struct {
	ID         string    `json:"id"`
	LeadID     string    `json:"leadId"`
	Content    string    `json:"content"`
	AuthorID   string    `json:"authorId"`
	AuthorName string    `json:"authorName"`
	CreatedAt  time.Time `json:"createdAt"`
}

func (comment) TableName() string { return "sal_lead_comments" }

type project struct {
	ChannelFields
	ChannelName   string          `json:"channelName,omitempty"`
	ChannelLevel  string          `json:"channelLevel,omitempty"`
	UrgeCount     int             `json:"urgeCount"`
	LastUrgedAt   *time.Time      `json:"lastUrgedAt,omitempty"`
	ChannelChange json.RawMessage `json:"pendingChange,omitempty" gorm:"type:jsonb"`
	ProjectType   string          `json:"projectType"`
	FollowMode    string          `json:"followMode"`
	Source        string          `json:"source"`
	AdmissionType string          `json:"admissionType"`
	Background    string          `json:"background"`
	Driver        string          `json:"driver"`
	RiskDetail    string          `json:"riskDetail"`
	Collaboration json.RawMessage `json:"collaboration,omitempty" gorm:"type:jsonb;default:'{}'"`
	FollowLogs    json.RawMessage `json:"followLogs,omitempty" gorm:"->;type:jsonb"`
	LastFollowAt  *time.Time      `json:"lastFollowAt,omitempty" gorm:"->"`

	StageChecks      json.RawMessage `json:"stageChecks,omitempty" gorm:"->;type:jsonb"`
	AnalysisEntries  json.RawMessage `json:"analysisEntries,omitempty" gorm:"->;type:jsonb"`
	ClosingSummary   json.RawMessage `json:"closingSummary,omitempty" gorm:"->;type:jsonb"`
	Items            []product       `json:"items,omitempty" gorm:"foreignKey:ProjectID"`
	ID               string          `json:"id"`
	ProjectNo        string          `json:"projectNo"`
	Name             string          `json:"name"`
	CustomerID       string          `json:"customerId"`
	CustomerName     string          `json:"customerName"`
	OwnerID          string          `json:"ownerId"`
	OwnerName        string          `json:"ownerName"`
	DeptID           string          `json:"deptId"`
	DeptName         string          `json:"deptName"`
	PreSalesOwnerID  string          `json:"preSalesOwnerId"`
	DeliveryOwnerID  string          `json:"deliveryOwnerId"`
	Collaborators    []string        `json:"collaborators" gorm:"serializer:json"`
	WinStatus        string          `json:"winStatus"`
	Stage            string          `json:"stage"`
	WinRate          int             `json:"winRate"`
	StageEnteredAt   time.Time       `json:"stageEnteredAt"`
	ExpectedAmount   money           `json:"expectedAmount"`
	ExpectedSignDate *time.Time      `json:"expectedSignDate" gorm:"type:date"`
	RiskType         string          `json:"riskType"`
	StrategyPlan     string          `json:"strategyPlan"`
	NextPlan         string          `json:"nextPlan"`
	IsKeyProject     bool            `json:"isKeyProject"`
	IsIronTriangle   bool            `json:"isIronTriangle"`
	StageActive      bool            `json:"stageActive"`
	PriceApproved    bool            `json:"priceApproved"`
	VendorBrands     []string        `json:"vendorBrands" gorm:"column:vendor_brands_json;serializer:json"`
	CreatedAt        time.Time       `json:"createdAt"`
	UpdatedAt        time.Time       `json:"updatedAt"`
	StageStayDays    int             `json:"stageStayDays" gorm:"-"`
	EscalationLevel  string          `json:"escalationLevel" gorm:"-"`
	RiskGroup        string          `json:"riskGroup" gorm:"-"`
}

func (project) TableName() string { return "sal_projects" }

// EquipmentFields contains the public, non-cost fields of the equipment form.
type EquipmentFields struct {
	OwnerGroup   string `json:"ownerGroup"`
	SalesScene   string `json:"salesScene"`
	ProductName  string `json:"productName"`
	InvoiceName  string `json:"invoiceName"`
	Spec         string `json:"spec"`
	Unit         string `json:"unit"`
	ListPrice    money  `json:"listPrice"`
	TaxRate      money  `json:"taxRate"`
	ServiceYears int    `json:"serviceYears"`
}

type product struct {
	EquipmentFields
	LineNo       int    `json:"-"`
	ID           string `json:"id"`
	ProjectID    string `json:"projectId"`
	VendorBrand  string `json:"brand"`
	ProductModel string `json:"model"`
	Quantity     int64  `json:"qty"`
	UnitPrice    money  `json:"unitPrice"`
	Subtotal     money  `json:"subtotal"`
	IsStrategic  bool   `json:"isStrategic"`
	IsGift       bool   `json:"isGift"`
}

func (product) TableName() string { return "sal_project_products" }

type productInput struct {
	EquipmentFields
	VendorBrand  string `json:"vendorBrand"`
	ProductModel string `json:"productModel"`
	Quantity     int64  `json:"quantity"`
	UnitPrice    money  `json:"unitPrice"`
	IsStrategic  bool   `json:"isStrategic"`
	IsGift       bool   `json:"isGift"`
	Brand        string `json:"brand"`
	Model        string `json:"model"`
	Qty          int64  `json:"qty"`
}

type projectInput struct {
	ChannelFields
	ExpectedAmount   *money         `json:"expectedAmount"`
	ProjectType      string         `json:"projectType"`
	FollowMode       string         `json:"followMode"`
	Source           string         `json:"source"`
	AdmissionType    string         `json:"admissionType"`
	Background       string         `json:"background"`
	Driver           string         `json:"driver"`
	RiskDetail       string         `json:"riskDetail"`
	Name             string         `json:"name"`
	ProjectName      string         `json:"projectName"`
	CustomerID       string         `json:"customerId"`
	CustomerName     string         `json:"customerName"`
	PreSalesOwnerID  string         `json:"preSalesOwnerId"`
	DeliveryOwnerID  string         `json:"deliveryOwnerId"`
	Collaborators    []string       `json:"collaborators"`
	WinStatus        string         `json:"winStatus"`
	ExpectedSignDate string         `json:"expectedSignDate"`
	RiskType         string         `json:"riskType"`
	StrategyPlan     string         `json:"strategyPlan"`
	NextPlan         string         `json:"nextPlan"`
	IsKeyProject     bool           `json:"isKeyProject"`
	IsIronTriangle   bool           `json:"isIronTriangle"`
	Products         []productInput `json:"products"`
	Items            []productInput `json:"items"`
}

type collaborationPatch struct {
	ForecastMonth            *string              `json:"forecastMonth,omitempty"`
	ForecastBucket           *string              `json:"forecastBucket,omitempty"`
	ForecastAmountWan        *float64             `json:"forecastAmountWan,omitempty"`
	CoachCriteriaChecks      []bool               `json:"coachCriteriaChecks,omitempty"`
	DecisionChainSelection   *[]map[string]string `json:"decisionChainSelection,omitempty"`
	DeliveryPreReviews       map[string]bool      `json:"deliveryPreReviews,omitempty"`
	PocMeetings              map[string]bool      `json:"pocMeetings,omitempty"`
	EvidenceFiles            map[string]bool      `json:"evidenceFiles,omitempty"`
	HandoverSigned           *bool                `json:"handoverSigned,omitempty"`
	HandoverClientGoal       *string              `json:"handoverClientGoal,omitempty"`
	HandoverSolutionBoundary *string              `json:"handoverSolutionBoundary,omitempty"`
	HandoverPocConclusion    *string              `json:"handoverPocConclusion,omitempty"`
}

type strategyPatch struct {
	Background       *string             `json:"background"`
	Driver           *string             `json:"driver"`
	RiskDetail       *string             `json:"riskDetail"`
	Collaboration    *collaborationPatch `json:"collaboration"`
	CustomerID       *string             `json:"customerId"`
	Items            []productInput      `json:"items"`
	Products         []productInput      `json:"products"`
	Name             *string             `json:"name"`
	ExpectedSignDate *string             `json:"expectedSignDate"`
	IsKeyProject     *bool               `json:"isKeyProject"`
	WinStatus        *string             `json:"winStatus,omitempty"`
	RiskType         *string             `json:"riskType,omitempty"`
	StrategyPlan     *string             `json:"strategyPlan,omitempty"`
	NextPlan         *string             `json:"nextPlan,omitempty"`
}

type Metric struct {
	Count  int   `json:"count"`
	Amount money `json:"amount"`
}

func (m *Metric) add(amount money) { m.Count++; m.Amount += amount }

type pool struct {
	Metric
	Rows []project `json:"rows"`
}
type funnelStage struct {
	Stage string `json:"stage"`
	Metric
	WeightedAmount money `json:"weightedAmount"`
}
type track struct {
	ID        string
	ProjectID string
	ActorID   string
	ActorName string
	Action    string
	Detail    json.RawMessage `gorm:"type:jsonb"`
}

func (track) TableName() string { return "sal_project_tracks" }
