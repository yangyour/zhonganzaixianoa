package shared

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"
	amqp "github.com/rabbitmq/amqp091-go"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"zhonganoa-server/internal/config"
)

const ContextUserKey = "oa_auth_user"

type DataScopeMode string

const (
	ScopeAll             DataScopeMode = "ALL"
	ScopeDeptAndSub      DataScopeMode = "DEPT_AND_SUB"
	ScopeBusinessRelated DataScopeMode = "BUSINESS_RELATED"
	ScopeSelfOnly        DataScopeMode = "SELF_ONLY"
)

type AuthUser struct {
	TenantID          string           `json:"tenantId"`
	TenantName        string           `json:"tenantName"`
	ID                string           `json:"id"`
	Username          string           `json:"username"`
	Name              string           `json:"name"`
	Department        string           `json:"department"`
	DeptID            string           `json:"deptId"`
	Role              string           `json:"role"`
	RoleIDs           []string         `json:"roleIds"`
	IsAdmin           bool             `json:"isAdmin"`
	IsDeptLead        bool             `json:"isDeptLead"`
	ManagerID         string           `json:"managerId"`
	DataScope         DataScopeMode    `json:"dataScope"`
	Permissions       []string         `json:"permissions"`
	ActiveOrgMode     string           `json:"activeOrgMode,omitempty"`
	AvailablePostings []map[string]any `json:"availablePostings,omitempty"`
	OrgSharingPolicy  map[string]any   `json:"orgSharingPolicy,omitempty"`
	ManagerName       string           `json:"managerName,omitempty"`
	SessionID         string           `json:"sessionId"`
}

func CurrentUser(c *gin.Context) *AuthUser {
	v, ok := c.Get(ContextUserKey)
	if !ok {
		return nil
	}
	u, _ := v.(*AuthUser)
	return u
}

type FeatureChecker interface {
	IsEnabled(ctx context.Context, key string) bool
	RequireFeature(key string) gin.HandlerFunc
}

type ScopeColumns struct {
	OwnerCol       string
	DeptCol        string
	SalesCol       string
	PreSalesCol    string
	AfterSalesCol  string
	CollabArrayCol string
}

type PermissionEnforcer interface {
	ApplyDataScope(db *gorm.DB, user *AuthUser, cols ScopeColumns) *gorm.DB
	HasAction(ctx context.Context, user *AuthUser, resource, action string) bool
	RequireAction(resource, action string) gin.HandlerFunc
	MaskPhone(user *AuthUser, phone string) string
	MaskAmount(user *AuthUser, amount float64) any
}

type AuditWriter interface {
	Record(ctx context.Context, user *AuthUser, module, action, targetID string, detail map[string]any, ip string)
}

type Deps struct {
	// The workflow and delivery modules share the final approval transaction.
	DispatchDelivery func(tx *gorm.DB, contractID string) error
	Cfg              *config.Config
	DB               *gorm.DB
	Redis            *redis.Client
	MinIO            *minio.Client
	RabbitMQ         *amqp.Connection
	Features         FeatureChecker
	Perm             PermissionEnforcer
	Audit            AuditWriter
}

func (d *Deps) RedisKey(suffix string) string {
	return d.Cfg.RedisKeyPrefix + suffix
}

func TenantID(id string) string {
	if id == "" {
		return "default"
	}
	return id
}

func TenantOf(c *gin.Context) string {
	if u := CurrentUser(c); u != nil {
		return TenantID(u.TenantID)
	}
	return "default"
}

func (d *Deps) RedisKeyForTenant(id, suffix string) string {
	if TenantID(id) == "default" {
		return d.RedisKey(suffix)
	}
	return d.RedisKey("tenant:" + id + ":" + suffix)
}

func TenantObjectKey(id, key string) string {
	if TenantID(id) == "default" {
		return key
	}
	return "tenants/" + id + "/" + key
}
