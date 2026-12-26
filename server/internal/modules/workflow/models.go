package workflow

import (
	"encoding/json"
	"time"
)

type Person struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type Node struct {
	Label     string   `json:"label"`
	Role      string   `json:"role"`
	Type      string   `json:"type"`
	Assignees []Person `json:"assignees,omitempty"`
	Status    string   `json:"status,omitempty"`
}

type Template struct {
	Code        string `gorm:"primaryKey" json:"code"`
	Name        string `json:"name"`
	Category    string `json:"category"`
	Description string `json:"description"`
	SLAHours    int    `gorm:"column:sla_hours" json:"slaHours"`
	Nodes       []Node `gorm:"column:nodes_json;serializer:json" json:"nodes"`
	IsHot       bool   `json:"isHot"`
	SortOrder   int    `json:"sortOrder"`
	FeatureKey  string `json:"featureKey"`
}

func (Template) TableName() string { return "wf_templates" }

type Instance struct {
	ID               string          `json:"id"`
	InstanceNo       string          `json:"instanceNo"`
	TemplateCode     string          `json:"templateCode"`
	TemplateName     string          `json:"templateName"`
	Title            string          `json:"title"`
	InitiatorID      string          `json:"initiatorId"`
	InitiatorName    string          `json:"initiatorName"`
	DeptName         string          `json:"deptName"`
	Status           string          `json:"status"`
	CurrentNodeIndex int             `json:"currentNodeIndex"`
	Nodes            []Node          `gorm:"column:nodes_json;serializer:json" json:"nodes"`
	FormData         json.RawMessage `gorm:"type:jsonb" json:"formData"`
	Amount           json.Number     `gorm:"type:numeric(18,2)" json:"amount"`
	RelatedBizType   string          `json:"relatedBizType"`
	RelatedBizID     string          `json:"relatedBizId"`
	SLADeadline      time.Time       `gorm:"column:sla_deadline" json:"slaDeadline"`
	Version          int             `json:"version"`
	CreatedAt        time.Time       `json:"createdAt"`
	UpdatedAt        time.Time       `json:"updatedAt"`
}

func (Instance) TableName() string { return "wf_instances" }

type Task struct {
	ID             string     `json:"id"`
	InstanceID     string     `json:"instanceId"`
	NodeIndex      int        `json:"nodeIndex"`
	NodeName       string     `json:"nodeName"`
	AssigneeID     string     `json:"assigneeId"`
	AssigneeName   string     `json:"assigneeName"`
	TaskType       string     `json:"taskType"`
	State          string     `json:"state"`
	Result         string     `json:"result"`
	Comment        string     `json:"comment"`
	IsRead         bool       `json:"isRead"`
	DelegatedFrom  string     `json:"delegatedFrom"`
	IdempotencyKey string     `json:"-"`
	Version        int        `json:"version"`
	ActedAt        *time.Time `json:"actedAt"`
	CreatedAt      time.Time  `json:"createdAt"`
}

func (Task) TableName() string { return "wf_tasks" }

type ApprovalLog struct {
	ID             int64     `json:"id"`
	InstanceID     string    `json:"instanceId"`
	TaskID         *string   `json:"taskId"`
	NodeIndex      int       `json:"nodeIndex"`
	ActorID        string    `json:"actorId"`
	ActorName      string    `json:"actorName"`
	Action         string    `json:"action"`
	Comment        string    `json:"comment"`
	TargetID       string    `json:"targetId,omitempty"`
	TargetName     string    `json:"targetName,omitempty"`
	IdempotencyKey string    `json:"-"`
	CreatedAt      time.Time `json:"createdAt"`
}

func (ApprovalLog) TableName() string { return "wf_approval_logs" }

type Delegation struct {
	ID             string    `json:"id"`
	DelegatorID    string    `json:"delegatorId"`
	DelegatorName  string    `json:"delegatorName"`
	DelegateeID    string    `json:"delegateeId"`
	DelegateeName  string    `json:"delegateeName"`
	DelegationType string    `json:"delegationType"`
	ScopeTemplates []string  `gorm:"serializer:json" json:"scopeTemplates"`
	StartDate      time.Time `json:"startDate"`
	EndDate        time.Time `json:"endDate"`
	Active         bool      `json:"active"`
	CreatedAt      time.Time `json:"createdAt"`
}

func (Delegation) TableName() string { return "wf_delegations" }

type StartRequest struct {
	IdempotencyKey string          `json:"idempotencyKey"`
	TemplateCode   string          `json:"templateCode" binding:"required"`
	Title          string          `json:"title" binding:"required"`
	FormData       json.RawMessage `json:"formData"`
	Amount         json.Number     `json:"amount"`
	RelatedBizType string          `json:"relatedBizType"`
	RelatedBizID   string          `json:"relatedBizId"`
}
type ActionRequest struct {
	RejectNodeName string `json:"rejectNodeName"`
	Action         string `json:"action"`
	Comment        string `json:"comment"`
	TargetID       string `json:"targetId"`
	TargetName     string `json:"targetName"`
	Version        int    `json:"version"`
}
