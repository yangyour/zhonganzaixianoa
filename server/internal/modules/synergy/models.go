package synergy

import (
	"crypto/rand"
	"encoding/hex"
	"time"
	"zhonganoa-server/internal/shared"
)

var china = time.FixedZone("CST", 8*3600)

func newID(prefix string) string {
	var b [12]byte
	rand.Read(b[:])
	return prefix + "-" + hex.EncodeToString(b[:])
}

type Owner struct {
	OwnerID   string `json:"ownerId"`
	OwnerName string `json:"owner"`
	DeptID    string `json:"deptId"`
	DeptName  string `json:"dept"`
}

func identity(u *shared.AuthUser) Owner { return Owner{u.ID, u.Name, u.DeptID, u.Department} }

type Article struct {
	ID             string `json:"id"`
	Category       string `json:"category"`
	Title          string `json:"title"`
	Author         string `json:"author"`
	TargetAudience string `json:"targetAudience"`
	Version        string `json:"version"`
	Date           string `json:"date"`
	Pinned         bool   `json:"pinned"`
	Views          int    `json:"views"`
	Summary        string `json:"summary"`
	Content        string `json:"content"`
	Unread         bool   `json:"unread" gorm:"->"`
}

type ReportInput struct {
	Date          string `json:"date"`
	WorkType      string `json:"workType"`
	WorkMode      string `json:"workMode"`
	CustomerShort string `json:"customerShort"`
	Plan          string `json:"plan"`
	Result        string `json:"result"`
	Status        string `json:"status"`
}

type DailyReport struct {
	ID string `json:"id"`
	Owner
	ReportInput
	Day             int        `json:"day"`
	Code            string     `json:"code"`
	Reviewed        bool       `json:"reviewed"`
	ReportStatus    string     `json:"reportStatus"`
	ReviewStatus    string     `json:"reviewStatus"`
	ReviewComment   string     `json:"reviewComment"`
	ReviewerID      string     `json:"reviewerId,omitempty"`
	Reviewer        string     `json:"reviewer,omitempty"`
	ReviewedAt      *time.Time `json:"reviewedAt,omitempty"`
	ReadAt          *time.Time `json:"readAt,omitempty"`
	ReadByOwner     bool       `json:"readByOwner"`
	SourceProjectID string     `json:"sourceProjectId,omitempty"`
}

type Counts struct {
	Total    int `json:"totalCount"`
	Reviewed int `json:"reviewedCount"`
	Pending  int `json:"unreviewedCount"`
}

func (c *Counts) add(n Counts) { c.Total += n.Total; c.Reviewed += n.Reviewed; c.Pending += n.Pending }

type Cell struct {
	Day   int    `json:"day"`
	State string `json:"state"`
	Counts
}
type Member struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Title string `json:"title"`
	Dept  string `json:"dept"`
	Cells []Cell `json:"cells"`
	Counts
}
type Group struct {
	DeptID   string   `json:"deptId"`
	DeptName string   `json:"deptName"`
	ParentID string   `json:"parentId"`
	Members  []Member `json:"members"`
	Counts
}
type Day struct {
	Day     int          `json:"day"`
	Date    string       `json:"dateStr"`
	Weekday time.Weekday `json:"weekday"`
	Label   string       `json:"weekdayLabel"`
	Weekend bool         `json:"isWeekend"`
	Future  bool         `json:"isFuture"`
	Today   bool         `json:"isToday"`
}
type Matrix struct {
	Dept    string `json:"dept"`
	Owner   string `json:"owner"`
	Summary struct {
		Counts
		Onsite     int `json:"onsiteCount"`
		ReviewRate int `json:"reviewRate"`
	} `json:"summary"`
	Month   string        `json:"month"`
	Days    []Day         `json:"days"`
	Groups  []Group       `json:"groups"`
	Reports []DailyReport `json:"reports"`
	Counts
}
type WorkPlan struct {
	ID string `json:"id"`
	Owner
	Title       string `json:"title"`
	Content     string `json:"content"`
	Progress    int    `json:"progress"`
	Date        string `json:"date"`
	CreatedAt   string `json:"createdAt" gorm:"->"`
	Status      string `json:"status" gorm:"-"`
	TargetMonth string `json:"targetMonth" gorm:"-"`
	DocNo       string `json:"docNo" gorm:"-"`
}
type ExpenseItem struct {
	AccountID string  `json:"-"`
	LineNo    int     `json:"-"`
	Category  string  `json:"category"`
	Amount    float64 `json:"amount"`
	Remark    string  `json:"remark"`
}

func (ExpenseItem) TableName() string { return "syn_expense_items" }

type Expense struct {
	ID string `json:"id"`
	Owner
	Date       string        `json:"date"`
	Customer   string        `json:"customer"`
	Category   string        `json:"category"`
	Amount     float64       `json:"amount"`
	Status     string        `json:"status"`
	Remark     string        `json:"remark"`
	Items      []ExpenseItem `json:"items" gorm:"foreignKey:AccountID"`
	DocNo      string        `json:"docNo" gorm:"-"`
	Applicant  string        `json:"applicant" gorm:"-"`
	WorkflowID string        `json:"workflowId,omitempty" gorm:"->;-:migration"`
}
type Training struct {
	ID string `json:"id"`
	Owner
	Date      string `json:"date"`
	Type      string `json:"type"`
	Topic     string `json:"topic"`
	Lecturer  string `json:"lecturer"`
	Assistant string `json:"assistant"`
	Attendees string `json:"attendees"`
}
