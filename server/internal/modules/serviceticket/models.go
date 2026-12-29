package serviceticket

import (
	"fmt"
	"time"
)

// PostgreSQL DATE 按日历日返回，不转换时区。
type date string

func (d *date) Scan(value any) error {
	switch v := value.(type) {
	case time.Time:
		*d = date(v.Format(time.DateOnly))
	case string:
		*d = date(v)
	case nil:
		*d = ""
	default:
		return fmt.Errorf("invalid date: %T", value)
	}
	return nil
}

type Customer struct {
	CustomerID   string `json:"customerId"`
	CustomerName string `json:"customerName"`
}

type TicketInput struct {
	Customer
	ChannelName  string `json:"channelName"`
	VendorBrand  string `json:"vendorBrand"`
	SNCode       string `json:"snCode" gorm:"column:sn_code"`
	Source       string `json:"source"`
	Severity     string `json:"severity"`
	Title        string `json:"title"`
	Description  string `json:"description"`
	AssigneeID   string `json:"assigneeId"`
	AssigneeName string `json:"assigneeName"`
}

type extraction struct {
	Category  string `json:"category,omitempty"`
	IssueType string `json:"issueType,omitempty"`
	Summary   string `json:"summary,omitempty"`
	Source    string `json:"source,omitempty"`
	SNCode    string `json:"snCode,omitempty"`
	Model     string `json:"model,omitempty"`
	ErrorCode string `json:"errorCode,omitempty"`
	Fault     string `json:"fault,omitempty"`
}

type Ticket struct {
	TenantID            string     `json:"-" gorm:"default:default"`
	AlertFingerprint    string     `json:"-"`
	MergedAlertCount    int        `json:"mergedAlertCount" gorm:"default:1"`
	LastAlertAt         *time.Time `json:"lastAlertAt"`
	AutoRecovered       bool       `json:"autoRecovered"`
	AIRunbookJSON       []runbook  `json:"aiRunbookJson" gorm:"column:ai_runbook_json;serializer:json;type:jsonb"`
	ID                  string     `json:"id" gorm:"primaryKey"`
	TicketNo            string     `json:"ticketNo" gorm:"uniqueIndex"`
	ResponseDeadlineAt  *time.Time `json:"responseDeadlineAt"`
	ResolveDeadlineAt   *time.Time `json:"resolveDeadlineAt"`
	FirstRespondedAt    *time.Time `json:"firstRespondedAt"`
	SLAStatus           string     `json:"slaStatus" gorm:"-"`
	SLARemainingMinutes int        `json:"slaRemainingMinutes" gorm:"-"`
	TicketInput
	WarrantyStatus   string     `json:"warrantyStatus"`
	ServiceEnd       *date      `json:"serviceEnd" gorm:"type:date"`
	WarrantyExpired  bool       `json:"warrantyExpired" gorm:"-"`
	SuggestRenewal   bool       `json:"suggestRenewal" gorm:"-"`
	WecomChatID      string     `json:"wecomChatId"`
	WecomGroupName   string     `json:"wecomGroupName,omitempty" gorm:"-"`
	WecomMsgID       string     `json:"wecomMsgId"`
	ScreenshotKey    string     `json:"screenshotKey"`
	OCRExtractedJSON extraction `json:"ocrExtractedJson" gorm:"column:ocr_extracted_json;serializer:json;type:jsonb"`
	Status           string     `json:"status"`
	WorkHours        float64    `json:"workHours"`
	WecomReplies     []reply    `json:"wecomReplies,omitempty" gorm:"-"`
	CreatedAt        time.Time  `json:"createdAt"`
	ClosedAt         *time.Time `json:"closedAt"`
}

func (Ticket) TableName() string { return "srv_tickets_400" }

type screenshot struct {
	MSPTicketID string `json:"mspTicketId"`
	Category    string `json:"category"`
	IssueType   string `json:"issueType"`
	TicketInput
	ChatID        string `json:"chatId"`
	MsgID         string `json:"msgId"`
	Text          string `json:"text"`
	OCRText       string `json:"ocrText"`
	Image         []byte `json:"imageBase64"`
	ScreenshotKey string `json:"screenshotKey"`
}

type binding struct {
	ID        string `json:"id"`
	ChatID    string `json:"chatId" gorm:"uniqueIndex"`
	GroupName string `json:"groupName"`
	Customer
	ChannelName       string `json:"channelName"`
	DefaultAssigneeID string `json:"defaultAssigneeId"`
	Active            bool   `json:"active"`
}

func (binding) TableName() string { return "srv_wecom_group_bindings" }

type reply struct {
	ID         string    `json:"id"`
	TicketID   string    `json:"ticketId"`
	ChatID     string    `json:"chatId"`
	SenderID   string    `json:"senderId"`
	Sender     string    `json:"sender"`
	Content    string    `json:"text"`
	PushStatus string    `json:"pushStatus"`
	CreatedAt  time.Time `json:"createdAt"`
}

func (reply) TableName() string { return "srv_ticket_wecom_replies" }

type inspection struct {
	ID     string `json:"id"`
	Brand  string `json:"brand"`
	SNCode string `json:"snCode" gorm:"column:sn_code"`
	Customer
	Title         string    `json:"title"`
	ScheduledDate date      `json:"scheduledDate" gorm:"type:date"`
	EngineerName  string    `json:"engineerName"`
	Status        string    `json:"status"`
	Report        string    `json:"report"`
	CreatedAt     time.Time `json:"createdAt"`
}

func (inspection) TableName() string { return "srv_inspections" }

type mspTicket struct {
	ChannelID        string   `json:"channelId,omitempty"`
	ChannelName      string   `json:"channelName,omitempty"`
	ContractNo       string   `json:"contractNo,omitempty"`
	AssetSN          string   `json:"assetSn,omitempty"`
	ProductLine      string   `json:"productLine,omitempty"`
	ServiceMode      string   `json:"serviceMode,omitempty"`
	PlannedManDays   *float64 `json:"plannedManDays,omitempty"`
	ActualManDays    *float64 `json:"actualManDays,omitempty"`
	SourcePlatform   string   `json:"sourcePlatform,omitempty"`
	ID               string   `json:"id"`
	ExternalTicketID string   `json:"externalTicketId" gorm:"uniqueIndex"`
	Customer
	Title        string    `json:"title"`
	EventType    string    `json:"eventType"`
	Severity     string    `json:"severity"`
	Status       string    `json:"status"`
	EngineerName string    `json:"engineerName"`
	WorkHours    float64   `json:"workHours"`
	Direction    string    `json:"direction"`
	SyncedAt     time.Time `json:"syncedAt"`
}

func (mspTicket) TableName() string { return "srv_msp_synced_tickets" }
