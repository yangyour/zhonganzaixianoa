package org

import (
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var ErrSeats = errors.New("在职席位已满，请先增加席位")
var tenantCode = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)

func platformAdmin(c *gin.Context) {
	if u := shared.CurrentUser(c); u == nil || !u.IsAdmin || shared.TenantOf(c) != "default" {
		c.Abort()
		response.Forbidden(c, "仅主企业管理员可操作")
		return
	}
	c.Next()
}

type tenantSummary struct {
	TenantID          string  `json:"tenantId"`
	Code              string  `json:"code"`
	Name              string  `json:"name"`
	EditionID         string  `json:"editionId"`
	Status            string  `json:"status"`
	MaxSeats          int     `json:"maxSeats"`
	ActiveSeats       int64   `json:"activeSeats"`
	DailyAITokenLimit int64   `json:"dailyAiTokenLimit"`
	TodayAITokensUsed int64   `json:"todayAiTokensUsed"`
	StorageQuotaMB    int     `json:"storageQuotaMb"`
	StorageUsedMB     float64 `json:"storageUsedMb"`
	ExpireDate        *string `json:"expireDate"`
}

// CheckSeats 在新增或恢复在职人员的事务中串行核对席位。
func CheckSeats(tx *gorm.DB) error {
	if !tx.Migrator().HasTable("sys_tenants") {
		return nil
	}
	id := database.ContextTenant(tx.Statement.Context)
	var limit struct{ MaxSeats int }
	if err := locked(tx.Table("sys_tenants")).Select("max_seats").Where("id=?", id).Take(&limit).Error; err != nil {
		return err
	}
	var used int64
	if err := tx.Table("sys_users").Scopes(database.TenantScope(id)).Where("status='active'").Count(&used).Error; err != nil {
		return err
	}
	if used >= int64(limit.MaxSeats) {
		return ErrSeats
	}
	return nil
}

func readTenant(db *gorm.DB, id string) (tenantSummary, error) {
	var row tenantSummary
	err := database.WithTenantTx(db.Statement.Context, db, id, func(tx *gorm.DB) error {
		return tx.Table("sys_tenants").Select(`id AS tenant_id,code,name,edition_id,status,max_seats,daily_ai_token_limit,storage_quota_mb,
 CAST(expire_date AS text) AS expire_date,
 (SELECT count(*) FROM sys_users WHERE tenant_id=sys_tenants.id AND status='active') AS active_seats,
 (SELECT coalesce(sum(total_tokens),0) FROM ai_token_usage_daily WHERE tenant_id=sys_tenants.id AND usage_date=(now() AT TIME ZONE 'Asia/Shanghai')::date) AS today_ai_tokens_used,
 ((SELECT coalesce(sum(size_bytes),0) FROM hr_original_files WHERE tenant_id=sys_tenants.id)+
 (SELECT coalesce(sum(size_bytes),0) FROM sal_project_attachments WHERE tenant_id=sys_tenants.id))/1048576.0 AS storage_used_mb`).Where("id=?", id).Take(&row).Error
	})
	return row, err
}

func (m *Module) tenantUsage(c *gin.Context) {
	row, err := readTenant(m.deps.DB.WithContext(c.Request.Context()), shared.TenantOf(c))
	respond(c, row, err)
}
func (m *Module) tenants(c *gin.Context) {
	db := m.deps.DB.WithContext(c.Request.Context())
	var ids []string
	if err := db.Table("sys_tenants").Order("created_at,id").Pluck("id", &ids).Error; err != nil {
		respond(c, nil, err)
		return
	}
	rows := make([]tenantSummary, 0, len(ids))
	for _, id := range ids {
		row, err := readTenant(db, id)
		if err != nil {
			respond(c, nil, err)
			return
		}
		rows = append(rows, row)
	}
	response.OK(c, rows)
}

type tenantInput struct {
	Name    *string `json:"name" binding:"omitempty,max=128"`
	Edition *string `json:"editionId" binding:"omitempty,oneof=basic elite pro enterprise"`
	Status  *string `json:"status" binding:"omitempty,oneof=active suspended expired"`
	Seats   *int    `json:"maxSeats" binding:"omitempty,min=1,max=2147483647"`
	Tokens  *int64  `json:"dailyAiTokenLimit" binding:"omitempty,min=0"`
	Storage *int    `json:"storageQuotaMb" binding:"omitempty,min=1,max=2147483647"`
	Expire  *string `json:"expireDate"`
}

func (in tenantInput) fields() (map[string]any, error) {
	v := map[string]any{"updated_at": time.Now()}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" {
			return nil, bad("请填写企业名称")
		}
		v["name"] = name
	}
	if in.Edition != nil {
		v["edition_id"] = *in.Edition
	}
	if in.Status != nil {
		v["status"] = *in.Status
	}
	if in.Seats != nil {
		v["max_seats"] = *in.Seats
	}
	if in.Tokens != nil {
		v["daily_ai_token_limit"] = *in.Tokens
	}
	if in.Storage != nil {
		v["storage_quota_mb"] = *in.Storage
	}
	if in.Expire != nil {
		v["expire_date"] = nil
		if *in.Expire != "" {
			if _, err := time.Parse(time.DateOnly, *in.Expire); err != nil {
				return nil, bad("到期日期无效")
			}
			v["expire_date"] = *in.Expire
		}
	}
	return v, nil
}

func (m *Module) createTenant(c *gin.Context) {
	var in struct {
		tenantInput
		Code, AdminUsername, AdminName, AdminPassword string
	}
	if c.ShouldBindJSON(&in) != nil || !tenantCode.MatchString(in.Code) || in.Name == nil || strings.TrimSpace(in.AdminName) == "" || strings.TrimSpace(in.AdminUsername) == "" {
		response.BadRequest(c, "请检查企业和管理员信息")
		return
	}
	fields, err := in.fields()
	if err != nil {
		respond(c, nil, err)
		return
	}
	id, deptID := uuid.NewString(), uuid.NewString()
	fields["id"], fields["code"] = id, in.Code
	dept := Dept{ID: deptID, AncestorsPath: "/0/" + deptID + "/", Name: fields["name"].(string), Code: deptID, Status: "active"}
	admin := User{ID: uuid.NewString(), Name: strings.TrimSpace(in.AdminName), Username: strings.TrimSpace(in.AdminUsername), DeptID: deptID, Department: dept.Name, IsAdmin: true, Role: "系统管理员", RoleIDs: []string{}, DataScope: shared.ScopeAll, Status: "active"}
	db := m.deps.DB.WithContext(c.Request.Context())
	policy, err := ReadLoginPolicy(db)
	if err != nil {
		respond(c, nil, err)
		return
	}
	if err = policy.ValidatePassword(in.AdminPassword); err != nil {
		response.BadRequest(c, err.Error())
		return
	}
	if err = admin.setPassword(in.AdminPassword); err != nil {
		respond(c, nil, err)
		return
	}
	err = database.WithTenantTx(c.Request.Context(), db, id, func(tx *gorm.DB) error {
		if err := tx.Table("sys_tenants").Create(fields).Error; err != nil {
			return err
		}
		if err := tx.Omit("OrgMode").Create(&dept).Error; err != nil {
			return err
		}
		if err := tx.Create(&admin).Error; err != nil {
			return err
		}
		return tx.Exec(`INSERT INTO ai_agent_profiles(id,name) VALUES
 ('agent-personal','我的个人助理'),('agent-hr-admin','行政人事智能体'),
 ('agent-sales','销售部数字助理'),('agent-presales','技术售前助理'),
 ('agent-commerce','商务与财务助理'),('agent-delivery','交付技服助理')`).Error
	})
	if err != nil {
		respond(c, nil, err)
		return
	}
	row, err := readTenant(db, id)
	respond(c, row, err)
}

func (m *Module) updateTenant(c *gin.Context) {
	id := c.Param("id")
	var in tenantInput
	if c.ShouldBindJSON(&in) != nil || id == "default" && (in.Status != nil && *in.Status != "active" || in.Expire != nil && *in.Expire != "") {
		response.BadRequest(c, "请检查套餐、状态和配额")
		return
	}
	fields, err := in.fields()
	if err != nil {
		respond(c, nil, err)
		return
	}
	db := m.deps.DB.WithContext(c.Request.Context())
	err = database.WithTenantTx(c.Request.Context(), db, id, func(tx *gorm.DB) error {
		var t struct{ ID string }
		if e := locked(tx.Table("sys_tenants")).Where("id=?", id).Take(&t).Error; e != nil {
			return e
		}
		if in.Seats != nil {
			var active int64
			if e := tx.Table("sys_users").Where("tenant_id=? AND status='active'", id).Count(&active).Error; e != nil {
				return e
			}
			if active > int64(*in.Seats) {
				return bad("席位不能少于在职人数")
			}
		}
		return tx.Table("sys_tenants").Where("id=?", id).Updates(fields).Error
	})
	if err != nil {
		respond(c, nil, err)
		return
	}
	row, err := readTenant(db, id)
	respond(c, row, err)
}
