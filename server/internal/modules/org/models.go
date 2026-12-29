// Package org adapts go-admin-team/go-admin (78cf9fee), app/admin/models
// sys_dept, sys_user, sys_role, sys_dict_type, sys_dict_data and sys_opera_log,
// and service/sys_dept.go and service/sys_user.go to OA's string IDs and shared auth.
/*
MIT License

Copyright (c) 2026 go-admin-team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
package org

import (
	"encoding/json"
	"time"
	"zhonganoa-server/internal/shared"
)

type Dept struct {
	OrgMode           string    `json:"orgMode" gorm:"default:reseller"`
	ID                string    `json:"id"`
	ParentID          *string   `json:"parentId"`
	AncestorsPath     string    `json:"ancestorsPath"`
	Name              string    `json:"name"`
	Code              string    `json:"code"`
	LeaderID          string    `json:"leaderId"`
	LeaderName        string    `json:"leaderName"`
	SortOrder         int       `json:"sortOrder"`
	Status            string    `json:"status"`
	CreatedAt         time.Time `json:"createdAt"`
	UpdatedAt         time.Time `json:"updatedAt"`
	DirectMemberCount int       `json:"directMemberCount" gorm:"-"`
	MemberCount       int       `json:"memberCount" gorm:"->;-:migration"`
	Children          []Dept    `json:"children" gorm:"-"`
}

func (Dept) TableName() string { return "sys_depts" }

type User struct {
	OrgMode             string               `json:"orgMode,omitempty" gorm:"->;-:migration"`
	IsConcurrentPosting bool                 `json:"isConcurrentPosting" gorm:"->;-:migration"`
	ConcurrentOrgModes  []string             `json:"concurrentOrgModes,omitempty" gorm:"serializer:json;->;-:migration"`
	ID                  string               `json:"id"`
	Username            string               `json:"username"`
	PasswordHash        string               `json:"-"`
	Name                string               `json:"name"`
	Phone               string               `json:"phone"`
	Email               string               `json:"email"`
	Department          string               `json:"deptName" gorm:"column:dept_name"`
	DeptID              string               `json:"deptId"`
	Role                string               `json:"primaryRole" gorm:"column:role_name"`
	RoleNames           []string             `json:"roleNames" gorm:"-"`
	ManagerName         string               `json:"managerName" gorm:"->;-:migration"`
	RoleIDs             []string             `json:"roleIds" gorm:"serializer:json;type:jsonb"`
	ManagerID           string               `json:"managerId"`
	IsDeptLeader        bool                 `json:"isDeptLead" gorm:"column:is_dept_lead"`
	IsAdmin             bool                 `json:"isAdmin" gorm:"<-:create"`
	DataScope           shared.DataScopeMode `json:"dataScope"`
	Title               string               `json:"title"`
	EmployeeNo          string               `json:"employeeNo"`
	Status              string               `json:"status"`
	UpdatedAt           time.Time            `json:"updatedAt"`
}

func (User) TableName() string { return "sys_users" }

type Role struct {
	ID          string               `json:"id"`
	Code        string               `json:"code"`
	Name        string               `json:"name"`
	GroupName   string               `json:"groupName"`
	DataScope   shared.DataScopeMode `json:"dataScope"`
	Remark      string               `json:"remark"`
	SortOrder   int                  `json:"sortOrder"`
	MemberCount int                  `json:"memberCount" gorm:"-"`
	MemberIDs   []string             `json:"memberIds" gorm:"-"`
}

func (Role) TableName() string { return "sys_roles" }

func (r Role) MarshalJSON() ([]byte, error) {
	type fields Role
	return json.Marshal(struct {
		fields
		Group string `json:"group"`
	}{fields(r), r.GroupName})
}

type Dictionary struct {
	ID          string           `json:"id"`
	Code        string           `json:"code"`
	Name        string           `json:"name"`
	Category    string           `json:"category"`
	DictType    string           `json:"dictType"`
	Description string           `json:"description"`
	SortOrder   int              `json:"sortOrder"`
	Status      string           `json:"status"`
	CreatedAt   time.Time        `json:"-"`
	UpdatedAt   time.Time        `json:"-"`
	Items       []DictionaryItem `json:"items" gorm:"foreignKey:DictionaryCode;references:Code"`
}

func (Dictionary) TableName() string { return "sys_dictionaries" }

type DictionaryItem struct {
	ID             string `json:"id"`
	DictionaryCode string `json:"dictionaryCode"`
	Code           string `json:"code"`
	Label          string `json:"label" gorm:"column:name"`
	SortOrder      int    `json:"sortOrder"`
	Status         string `json:"status"`
}

func (DictionaryItem) TableName() string { return "sys_dictionary_items" }

type Settings struct {
	ID               int            `json:"-"`
	CompanyName      string         `json:"companyName"`
	WatermarkEnabled bool           `json:"watermarkEnabled"`
	OrgSyncMode      string         `json:"orgSyncMode"`
	General          map[string]any `json:"-" gorm:"serializer:json;type:jsonb"`
}

func (Settings) TableName() string { return "sys_settings" }

func (s Settings) MarshalJSON() ([]byte, error) {
	general := s.publicSettings()
	orgSync := map[string]any{}
	security := map[string]any{}
	if g, ok := general["orgSync"].(map[string]any); ok {
		for k, v := range g {
			orgSync[k] = v
		}
	}
	orgSync["mode"] = s.OrgSyncMode
	orgSync["corpName"] = s.CompanyName

	if g, ok := general["security"].(map[string]any); ok {
		for k, v := range g {
			security[k] = v
		}
	}
	security["watermarkEnabled"] = s.WatermarkEnabled

	out := map[string]any{
		"companyName":      s.CompanyName,
		"watermarkEnabled": s.WatermarkEnabled,
		"orgSyncMode":      s.OrgSyncMode,
		"general":          general,
		"orgSync":          orgSync,
		"security":         security,
	}
	for _, key := range []string{"storage", "preview", "mail", "notify"} {
		if sub, ok := general[key]; ok {
			out[key] = sub
		}
	}
	return json.Marshal(out)
}

type SubAdmin struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Username  string    `json:"username" gorm:"->;-:migration"`
	Name      string    `json:"name" gorm:"->;-:migration"`
	Org       string    `json:"org" gorm:"->;-:migration"`
	IsSystem  bool      `json:"isSystem" gorm:"column:is_system"`
	Modules   []string  `json:"modules" gorm:"serializer:json;type:jsonb"`
	OrgScope  string    `json:"orgScope"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
	GrantedAt string    `json:"grantedAt" gorm:"-"`
}

func (SubAdmin) TableName() string { return "sys_sub_admins" }

type OAuthClient struct {
	ID              string   `json:"id"`
	ClientID        string   `json:"clientId"`
	ClientSecretEnc string   `json:"-"`
	RedirectURI     string   `json:"redirectUri"`
	Scopes          []string `json:"scopes" gorm:"serializer:json;type:jsonb"`
	Status          string   `json:"status"`
}

func (OAuthClient) TableName() string { return "sys_oauth_clients" }
func (o OAuthClient) MarshalJSON() ([]byte, error) {
	type public OAuthClient
	return json.Marshal(struct {
		public
		Secret string `json:"clientSecret"`
		Masked string `json:"clientSecretMasked"`
	}{public(o), "****", "****"})
}

type AuditLog struct {
	ID        string          `json:"id"`
	SeqNo     int64           `json:"seqNo"`
	UserID    string          `json:"userId"`
	UserName  string          `json:"userName"`
	Module    string          `json:"module"`
	Action    string          `json:"action"`
	TargetID  string          `json:"targetId"`
	Detail    json.RawMessage `json:"detail" gorm:"type:jsonb"`
	IP        string          `json:"ip"`
	PrevHash  string          `json:"prevHash"`
	CurrHash  string          `json:"currHash"`
	CreatedAt time.Time       `json:"createdAt"`
}

func (AuditLog) TableName() string { return "sys_audit_logs" }
