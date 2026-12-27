package serviceticket

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type entitlement struct {
	ID       string `json:"id"`
	TenantID string `json:"-"`
	Customer
	ContractID     string    `json:"contractId"`
	ContractNo     string    `json:"contractNo"`
	PackageName    string    `json:"packageName"`
	ItemType       string    `json:"itemType"`
	UnitLabel      string    `json:"unitLabel"`
	TotalQuota     float64   `json:"totalQuota"`
	UsedQuota      float64   `json:"usedQuota"`
	RemainingQuota float64   `json:"remainingQuota" gorm:"-"`
	ServiceStart   date      `json:"serviceStart" gorm:"type:date"`
	ServiceEnd     date      `json:"serviceEnd" gorm:"type:date"`
	UpsellLeadID   string    `json:"upsellLeadId"`
	OwnerID        string    `json:"ownerId"`
	DeptID         string    `json:"deptId"`
	Status         string    `json:"status"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
	Usages         []usage   `json:"usages" gorm:"foreignKey:EntitlementID"`
}

func (entitlement) TableName() string { return "srv_customer_entitlements" }

type usage struct {
	ID            string    `json:"id"`
	TenantID      string    `json:"-"`
	EntitlementID string    `json:"entitlementId" gorm:"uniqueIndex:usage_source"`
	SourceType    string    `json:"sourceType" gorm:"uniqueIndex:usage_source"`
	SourceBizID   string    `json:"sourceBizId" gorm:"uniqueIndex:usage_source"`
	DeductQty     float64   `json:"deductQty"`
	OperatorID    string    `json:"operatorId"`
	OperatorName  string    `json:"operatorName"`
	Remark        string    `json:"remark"`
	CreatedAt     time.Time `json:"createdAt"`
}

func (usage) TableName() string { return "srv_entitlement_usages" }

func serviceDay() string { return time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly) }

func (s service) ledger(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	tenant := ServiceTenant(u)
	return db.Model(&entitlement{}).Where("tenant_id=? AND customer_id IN (?)", tenant, s.customers(db, u).Where("tenant_id=?", tenant).Select("id"))
}

func (s service) entitlements(c *gin.Context) {
	u := shared.CurrentUser(c)
	q := s.ledger(s.db(c), u)
	if id := c.Query("customerId"); id != "" {
		q = q.Where("customer_id=?", id)
	}
	day := serviceDay()
	switch status := c.Query("status"); status {
	case "expired":
		q = q.Where("service_end<? OR status='expired'", day)
	case "", "all":
	default:
		q = q.Where("service_end>=? AND status=?", day, status)
	}
	var rows []entitlement
	err := q.Preload("Usages", func(db *gorm.DB) *gorm.DB {
		return db.Where("tenant_id=?", ServiceTenant(u)).Order("created_at DESC,id")
	}).Order("service_end,id").Find(&rows).Error
	if err != nil {
		fail(c, err)
		return
	}
	for i := range rows {
		rows[i].RemainingQuota = math.Round((rows[i].TotalQuota-rows[i].UsedQuota)*100) / 100
		if string(rows[i].ServiceEnd) < day {
			rows[i].Status = "expired"
		}
	}
	response.OK(c, rows)
}

func (s service) createEntitlement(c *gin.Context) {
	var in struct {
		CustomerID, ContractID, ContractNo, PackageName, ItemType, ServiceStart, ServiceEnd string
		TotalQuota                                                                          float64
	}
	if !read(c, &in) {
		return
	}
	unit := map[string]string{"inspection_visits": "次", "onsite_mandays": "人天", "support_hours": "小时", "endpoint_seats": "终端"}[in.ItemType]
	_, startErr := time.Parse(time.DateOnly, in.ServiceStart)
	_, endErr := time.Parse(time.DateOnly, in.ServiceEnd)
	in.PackageName = strings.TrimSpace(in.PackageName)
	if unit == "" || in.PackageName == "" || startErr != nil || endErr != nil || in.ServiceEnd < in.ServiceStart || !validQuota(in.TotalQuota) {
		response.BadRequest(c, "请核对服务包名称、额度和有效期")
		return
	}
	u := shared.CurrentUser(c)
	e := entitlement{ID: uuid.NewString(), TenantID: ServiceTenant(u), ContractID: in.ContractID, ContractNo: in.ContractNo, PackageName: in.PackageName, ItemType: in.ItemType, UnitLabel: unit, TotalQuota: in.TotalQuota, RemainingQuota: in.TotalQuota, ServiceStart: date(in.ServiceStart), ServiceEnd: date(in.ServiceEnd), Status: "active", Usages: []usage{}}
	if in.ServiceEnd < serviceDay() {
		e.Status = "expired"
	}
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var owner ServiceOwner
		if err := s.customers(tx, u).Where("id=? AND tenant_id=?", in.CustomerID, e.TenantID).Select("id,name,owner_id,dept_id").Clauses(clause.Locking{Strength: "SHARE"}).Take(&owner).Error; err != nil {
			return err
		}
		e.Customer = Customer{owner.ID, owner.Name}
		e.OwnerID, e.DeptID = owner.OwnerID, owner.DeptID
		return tx.Create(&e).Error
	})
	s.done(c, e.ID, e, err)
}

func validQuota(v float64) bool { return v > 0 && v <= 99999999.99 && math.Round(v*100)/100 == v }

func (s service) consume(c *gin.Context) {
	var in usage
	if !read(c, &in) {
		return
	}
	switch in.SourceType {
	case "inspection", "ticket_400", "msp_ticket", "manual_adjust":
	default:
		response.BadRequest(c, "请核对核销来源")
		return
	}
	in.SourceBizID = strings.TrimSpace(in.SourceBizID)
	if in.SourceBizID == "" || !validQuota(in.DeductQty) {
		response.BadRequest(c, "请核对业务编号和核销数量")
		return
	}
	u := shared.CurrentUser(c)
	var e entitlement
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		if err := s.ledger(tx, u).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", c.Param("id")).Take(&e).Error; err != nil {
			return err
		}
		if err := deduct(tx, u, &e, in); err != nil {
			return err
		}
		return tx.Where("tenant_id=? AND entitlement_id=?", e.TenantID, e.ID).Order("created_at DESC,id").Find(&e.Usages).Error
	})
	s.done(c, e.ID, e, err)
}

// AutoConsumeEntitlement 在原单事务内核销。先用最早到期的人天包，无人天包时再按小时计。
func (s service) AutoConsumeEntitlement(tx *gorm.DB, u *shared.AuthUser, customerID, source, id string, hours float64) error {
	day := serviceDay()
	q := s.ledger(tx, u).Where("customer_id=? AND service_start<=? AND service_end>=? AND status IN ('active','low_balance')", customerID, day, day)
	if source == "inspection" {
		q = q.Where("item_type='inspection_visits'")
	} else {
		q = q.Where("item_type IN ('onsite_mandays','support_hours')").Order("CASE WHEN item_type='onsite_mandays' THEN 0 ELSE 1 END")
	}
	var e entitlement
	err := q.Clauses(clause.Locking{Strength: "UPDATE"}).Order("service_end,id").Take(&e).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	// 重开巡检时，原权益可能已用完或过期，不能转扣下一包。
	var count int64
	if err := tx.Model(&usage{}).Where("tenant_id=? AND source_type=? AND source_biz_id=?", e.TenantID, source, id).Count(&count).Error; err != nil || count > 0 {
		return err
	}
	qty := hours
	if e.ItemType == "onsite_mandays" {
		qty = math.Round(hours*100/8) / 100
	}
	if qty == 0 {
		return nil
	}
	return deduct(tx, u, &e, usage{SourceType: source, SourceBizID: id, DeductQty: qty})
}

func deduct(tx *gorm.DB, u *shared.AuthUser, e *entitlement, in usage) error {
	e.RemainingQuota = math.Round((e.TotalQuota-e.UsedQuota)*100) / 100
	row := usage{ID: uuid.NewString(), TenantID: e.TenantID, EntitlementID: e.ID, SourceType: in.SourceType, SourceBizID: in.SourceBizID, DeductQty: in.DeductQty, OperatorID: u.ID, OperatorName: u.Name, Remark: in.Remark}
	r := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "entitlement_id"}, {Name: "source_type"}, {Name: "source_biz_id"}}, DoNothing: true}).Create(&row)
	if r.Error != nil || r.RowsAffected == 0 {
		return r.Error
	}
	day := serviceDay()
	if day < string(e.ServiceStart) || day > string(e.ServiceEnd) || e.Status == "expired" || e.Status == "exhausted" {
		return inputError("服务包已用完或不在有效期内")
	}
	// NUMERIC(10,2) 按百分之一单位比较，15% 临界值不受浮点误差影响。
	total := int64(math.Round(e.TotalQuota * 100))
	used := int64(math.Round(e.UsedQuota*100)) + int64(math.Round(in.DeductQty*100))
	if used > 9999999999 {
		return inputError("核销数量过大")
	}
	e.UsedQuota, e.RemainingQuota = float64(used)/100, float64(total-used)/100
	old := e.Status
	if used >= total {
		e.Status = "exhausted"
	} else if (total-used)*100 <= total*15 {
		e.Status = "low_balance"
	}
	if err := tx.Model(e).Where("tenant_id=?", e.TenantID).Select("used_quota", "status", "updated_at").Updates(e).Error; err != nil {
		return err
	}
	if old == e.Status {
		return nil
	}
	var owner ServiceOwner
	if err := tx.Table("crm_customers").Select("owner_id,name").Where("tenant_id=? AND id=?", e.TenantID, e.CustomerID).Take(&owner).Error; err != nil {
		return err
	}
	if owner.OwnerID == "" {
		return nil
	}
	title := "服务包余量不足"
	if e.Status == "exhausted" {
		title = "服务包已用完"
	}
	return NotifyOwner(tx, e.TenantID, owner.OwnerID, "entitlement", e.ID, title, fmt.Sprintf("%s 的%s剩余 %.2f %s，可发起增购续签", owner.Name, e.PackageName, e.RemainingQuota, e.UnitLabel))
}

func (s service) convertUpsell(c *gin.Context) {
	u := shared.CurrentUser(c)
	var lead ServiceLead
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var e entitlement
		if err := s.ledger(tx, u).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", c.Param("id")).Take(&e).Error; err != nil {
			return err
		}
		if e.UpsellLeadID != "" {
			return tx.Table("sal_leads").Select("id AS lead_id,lead_no").Where("tenant_id=? AND id=? AND customer_id=?", e.TenantID, e.UpsellLeadID, e.CustomerID).Take(&lead).Error
		}
		if e.Status != "low_balance" && e.Status != "exhausted" {
			return inputError("服务包余量充足")
		}
		var owner ServiceOwner
		if err := s.customers(tx, u).Where("tenant_id=? AND id=?", e.TenantID, e.CustomerID).Clauses(clause.Locking{Strength: "SHARE"}).Select("id,name,owner_id,owner_name,dept_id").Take(&owner).Error; err != nil {
			return err
		}
		if owner.OwnerID == "" {
			return inputError("请先指定客户负责人")
		}
		title := fmt.Sprintf("%s · %s增购（已用 %.2f / %.2f %s）", owner.Name, e.PackageName, e.UsedQuota, e.TotalQuota, e.UnitLabel)
		var err error
		lead, err = owner.CreateLead(tx, e.TenantID, title, "服务包增购")
		if err != nil {
			return err
		}
		return tx.Model(&e).Where("tenant_id=?", e.TenantID).Update("upsell_lead_id", lead.LeadID).Error
	})
	s.done(c, c.Param("id"), lead, err)
}
