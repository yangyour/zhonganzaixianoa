package serviceticket

import (
	"encoding/json"
	"strings"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

// ServiceTenant 只取登录态中的 tenantId。旧版 AuthUser 和未指定租户的签名网关均属默认租户。
func ServiceTenant(u *shared.AuthUser) string {
	var actor struct {
		TenantID string `json:"tenantId"`
	}
	if u != nil {
		data, _ := json.Marshal(u)
		_ = json.Unmarshal(data, &actor)
	}
	if actor.TenantID == "" {
		return "default"
	}
	return actor.TenantID
}

type ServiceOwner struct{ ID, Name, OwnerID, OwnerName, DeptID string }
type ServiceLead struct {
	LeadID string `json:"leadId"`
	LeadNo string `json:"leadNo"`
}

// CreateLead 由调用方在事务内锁定当前客户归属。增购和外部询价采用同一线索分配规则。
func (o ServiceOwner) CreateLead(tx *gorm.DB, tenant, title, source string) (ServiceLead, error) {
	id := uuid.NewString()
	lead := ServiceLead{id, "LD-" + strings.ReplaceAll(serviceDay(), "-", "") + "-" + strings.ToUpper(strings.ReplaceAll(id, "-", "")[:16])}
	err := tx.Table("sal_leads").Create(map[string]any{
		"id": id, "tenant_id": tenant, "lead_no": lead.LeadNo, "title": title,
		"customer_id": o.ID, "customer_name": o.Name, "source": source, "status": "跟进中",
		"owner_id": o.OwnerID, "owner_name": o.OwnerName, "dept_id": o.DeptID,
	}).Error
	return lead, err
}

func NotifyOwner(tx *gorm.DB, tenant, user, kind, id, title, content string) error {
	return tx.Table("sys_notifications").Create(map[string]any{"id": uuid.NewString(), "tenant_id": tenant, "user_id": user, "category": "system", "biz_type": kind, "biz_id": id, "title": title, "content": content}).Error
}
