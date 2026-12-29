package auth

import (
	"time"

	"zhonganoa-server/internal/shared"
)

// Keep password hashes out of the API model, Redis and JWT.
type account struct {
	TenantID, TenantName string
	ID                   string
	Username             string
	PasswordHash         string `json:"-"`
	Name                 string
	DeptID               string
	DeptName             string
	ManagerID            string
	RoleIDs              []string `gorm:"column:role_ids;serializer:json"`
	RoleName             string
	IsAdmin              bool
	IsDeptLead           bool
	DataScope            shared.DataScopeMode
}

type session struct {
	ProductLine string    `gorm:"-" json:"-"`
	TenantID    string    `gorm:"-" json:"-"`
	ID          string    `json:"id"`
	UserID      string    `json:"userId"`
	Username    string    `json:"username"`
	DisplayName string    `json:"name"`
	RoleName    string    `json:"roleName"`
	AuthMethod  string    `json:"authMethod"`
	IP          string    `json:"ip"`
	Device      string    `json:"device"`
	IsCurrent   bool      `json:"isCurrent" gorm:"-"`
	Revoked     bool      `json:"revoked"`
	ExpiresAt   time.Time `json:"expiresAt"`
	CreatedAt   time.Time `json:"createdAt"`
}

func (session) TableName() string { return "sys_auth_sessions" }

type loginLog struct {
	ID        int64     `json:"id"`
	Username  string    `json:"username"`
	IP        string    `json:"ip"`
	UserAgent string    `json:"userAgent"`
	Status    string    `json:"status"`
	Message   string    `json:"message"`
	CreatedAt time.Time `json:"createdAt"`
}

func (loginLog) TableName() string { return "sys_login_logs" }
