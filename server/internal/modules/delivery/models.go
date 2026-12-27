package delivery

import "time"

// 创建时只接收业务字段，归属、定级、阶段和勾选状态由服务端生成。
type OrderInput struct {
	OrderType           string            `json:"orderType" binding:"required,oneof=DELIVERY POC_TEST"`
	ProjectID           string            `json:"projectId"`
	ContractID          string            `json:"contractId"`
	CustomerID          string            `json:"customerId" binding:"required"`
	CustomerName        string            `json:"customerName" binding:"required"`
	ContractAmount      float64           `json:"contractAmount" binding:"gte=0,lt=10000000000000000"`
	IsIronTriangle      bool              `json:"isIronTriangle"`
	ServiceProviderType string            `json:"serviceProviderType" binding:"required,oneof=原厂服务 我司服务 第三方服务"`
	TechLeadID          string            `json:"techLeadId"`
	TechLeadName        string            `json:"techLeadName"`
	Collaborators       []string          `json:"collaborators" gorm:"serializer:json;type:jsonb"`
	HandoverSummary     map[string]string `json:"handoverSummary" gorm:"column:handover_summary_json;serializer:json;type:jsonb"`
}

type order struct {
	BudgetManDays  float64 `json:"budgetManDays" gorm:"<-:update"`
	ActualManDays  float64 `json:"actualManDays" gorm:"<-:update"`
	ApprovalStatus string  `json:"approvalStatus,omitempty" gorm:"->"`
	ID             string  `json:"id" gorm:"primaryKey"`
	OrderNo        string  `json:"orderNo"`
	OrderInput     `gorm:"embedded"`
	GradeLevel     string          `json:"gradeLevel"`
	PMPStage       string          `json:"pmpStage" gorm:"column:pmp_stage"`
	OwnerID        string          `json:"ownerId"`
	DeptID         string          `json:"deptId"`
	Checklist      map[string]bool `json:"checklist" gorm:"column:checklist_json;serializer:json;type:jsonb"`
	KCPGates       map[string]bool `json:"kcpGates" gorm:"column:kcp_gates_json;serializer:json;type:jsonb"`
	CreatedAt      time.Time       `json:"createdAt"`
	UpdatedAt      time.Time       `json:"updatedAt"`
	Risks          []risk          `json:"risks" gorm:"foreignKey:OrderID"`
	Review         *review         `json:"review" gorm:"foreignKey:OrderID"`
	Stakeholders   []stakeholder   `json:"stakeholders" gorm:"foreignKey:OrderID"`
}

func (order) TableName() string { return "del_pmp_orders" }

type risk struct {
	ID             string    `json:"id"`
	OrderID        string    `json:"orderId"`
	RiskLevel      string    `json:"riskLevel"`
	Description    string    `json:"description"`
	ImpactDays     *int      `json:"impactDays,omitempty"`
	Owner          string    `json:"owner,omitempty" gorm:"column:owner_name"`
	MitigationPlan string    `json:"mitigationPlan"`
	Resolved       bool      `json:"resolved"`
	ReportedBy     string    `json:"reportedBy"`
	CreatedAt      time.Time `json:"createdAt"`
}

func (risk) TableName() string { return "del_pmp_risk_logs" }

type Ratings struct {
	Timeliness     int    `json:"timeliness" binding:"min=1,max=5"`
	Recommendation int    `json:"recommendation" binding:"min=1,max=5"`
	ProblemSolving int    `json:"problemSolving" binding:"min=1,max=5"`
	Expertise      int    `json:"expertise" binding:"min=1,max=5"`
	Attitude       int    `json:"attitude" binding:"min=1,max=5"`
	Comment        string `json:"comment"`
}

type review struct {
	ID        string `json:"id"`
	OrderID   string `json:"orderId"`
	Ratings   `gorm:"embedded"`
	AvgScore  float64   `json:"avgScore"`
	CreatedAt time.Time `json:"createdAt"`
}

func (review) TableName() string { return "del_customer_reviews" }

type Recipient struct {
	Name  string `json:"name" binding:"required"`
	Email string `json:"email" binding:"required,email"`
}

type stakeholder struct {
	ID        string `json:"id"`
	OrderID   string `json:"orderId"`
	BatchID   string `json:"batchId"`
	Recipient `gorm:"embedded"`
	SentBy    string    `json:"sentBy"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
}

func (stakeholder) TableName() string { return "del_pmp_stakeholders" }
