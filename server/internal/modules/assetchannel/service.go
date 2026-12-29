package assetchannel

import (
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

type service struct{ deps *shared.Deps }

func (s service) scoped(db *gorm.DB, user *shared.AuthUser) *gorm.DB {
	return s.deps.Perm.ApplyDataScope(db, user, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id",
		PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators",
	})
}

// 以客户总库当前归属为准，移交后原负责人不能凭旧 SN 继续查看资产。
func (s service) customers(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return s.deps.Perm.ApplyDataScope(db.Table("crm_customers"), u, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id",
		PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
	})
}

func (s service) assets(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return db.Model(&Asset{}).Where("customer_id IN (?)", s.customers(db, u).Select("id"))
}

// 客户名称、负责人和部门从客户档案读取，拒绝写入不可见客户。
func (s service) bindCustomer(tx *gorm.DB, u *shared.AuthUser, a *Asset) error {
	var customer struct{ ID, Name, OwnerID, DeptID string }
	q := s.customers(tx, u).Select("id,name,owner_id,dept_id").Clauses(clause.Locking{Strength: "SHARE"})
	if id := strings.TrimSpace(a.CustomerID); id != "" {
		q = q.Where("id = ?", id)
	} else {
		if strings.TrimSpace(a.CustomerName) == "" {
			return inputError("请选择客户")
		}
		q = q.Where("name = ?", strings.TrimSpace(a.CustomerName))
	}
	if err := q.Take(&customer).Error; err != nil {
		return err
	}
	a.CustomerID, a.CustomerName = customer.ID, customer.Name
	a.OwnerID, a.DeptID = customer.OwnerID, customer.DeptID
	return nil
}

func normalizeBrand(name string) string {
	name = strings.TrimSpace(name)
	switch strings.ToUpper(name) {
	case "IPG", "IP-GUARD", "IPGUARD":
		return "IP-guard"
	case "H3C":
		return "华三"
	case "HUAWEI":
		return "华为"
	case "SANGFOR":
		return "深信服"
	}
	return name
}

func brands(names []string) []string {
	out := make([]string, 0, len(names))
	for _, v := range names {
		if b := normalizeBrand(v); b != "" && !slices.Contains(out, b) {
			out = append(out, b)
		}
	}
	return out
}

var china = time.FixedZone("CST", 8*3600)

// 用 UTC 零点表示本地日历日，所有设备共用同一个基准日。
func businessDay(now time.Time) time.Time {
	y, m, d := now.In(china).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func warranty(a Asset, today time.Time, noticeDays int) assetItem {
	end, _ := time.Parse(time.DateOnly, string(a.ServiceEnd))
	days := int((end.Unix() - today.Unix()) / 86400)
	status := "active"
	switch {
	case days < 0:
		status = "expired"
	case days <= noticeDays:
		status = "expiring90"
	}
	a.VendorBrand = normalizeBrand(a.VendorBrand)
	return assetItem{Asset: a, RemainingDays: days, WarrantyStatus: status, InWarranty: days >= 0 && a.ServiceStart <= Date(today.Format(time.DateOnly))}
}

func groupAssets(rows []Asset, today time.Time, brand, status string, noticeDays int) []customerGroup {
	brand = normalizeBrand(brand)
	groups := make([]customerGroup, 0)
	index := make(map[string]int)
	for _, row := range rows {
		item := warranty(row, today, noticeDays)
		if (brand != "" && item.VendorBrand != brand) || (status != "" && item.WarrantyStatus != status) {
			continue
		}
		i, ok := index[item.CustomerID]
		if !ok {
			i = len(groups)
			index[item.CustomerID] = i
			groups = append(groups, customerGroup{
				CustomerID: item.CustomerID, CustomerName: item.CustomerName, NearestExpiry: item.ServiceEnd,
				WarrantySummary: map[string]int{"active": 0, "expiring90": 0, "expired": 0},
			})
		}
		g := &groups[i]
		g.TotalUnits += item.Quantity
		g.WarrantySummary[item.WarrantyStatus] += item.Quantity
		g.NearestExpiry = min(g.NearestExpiry, item.ServiceEnd)
		if !slices.Contains(g.Brands, item.VendorBrand) {
			g.Brands = append(g.Brands, item.VendorBrand)
		}
		g.Items = append(g.Items, item)
	}
	return groups
}

type inputError string

func (e inputError) Error() string { return string(e) }

func (a *Asset) prepare() error {
	a.CustomerID = strings.TrimSpace(a.CustomerID)
	a.CustomerName = strings.TrimSpace(a.CustomerName)
	a.ProductModel = strings.TrimSpace(a.ProductModel)
	a.VendorBrand = normalizeBrand(a.VendorBrand)
	a.SNCode = strings.TrimSpace(a.SNCode)
	a.GatewayID = strings.TrimSpace(a.GatewayID)
	if a.CustomerName == "" || a.CustomerID == "" || a.VendorBrand == "" || a.ProductModel == "" || a.Quantity <= 0 {
		return inputError("请填写客户、品牌、型号和有效数量")
	}
	if a.SNCode == "" && a.GatewayID == "" {
		return inputError("请填写 SN 码或网关 ID")
	}
	_, e1 := time.Parse(time.DateOnly, string(a.ServiceStart))
	_, e2 := time.Parse(time.DateOnly, string(a.ServiceEnd))
	if e1 != nil || e2 != nil || a.ServiceStart > a.ServiceEnd {
		return inputError("维保起止日期有误")
	}
	return nil
}

// UpsertAssetFromOutbound 使用出库方的事务和负责人，调用方须在返回错误时回滚。
// 同一客户重复登记同一 SN 只更新出库字段，保留人工备注。
func UpsertAssetFromOutbound(tx *gorm.DB, a Asset) error {
	if tx == nil {
		return errors.New("出库事务不能为空")
	}
	if err := a.prepare(); err != nil {
		return err
	}
	if a.SNCode == "" || a.OwnerID == "" || a.ContractNo == "" {
		return inputError("出库需填写 SN 码、负责人和合同号")
	}
	if a.ID == "" {
		a.ID = uuid.NewString()
	}
	result := tx.Clauses(clause.OnConflict{
		Columns:     []clause.Column{{Name: "sn_code"}},
		TargetWhere: clause.Where{Exprs: []clause.Expression{clause.Expr{SQL: "sn_code <> ''"}}},
		DoUpdates:   clause.AssignmentColumns([]string{"customer_name", "contract_no", "vendor_brand", "product_model", "gateway_id", "quantity", "service_start", "service_end", "owner_id", "dept_id"}),
		Where:       clause.Where{Exprs: []clause.Expression{clause.Expr{SQL: "crm_customer_assets.customer_id = excluded.customer_id"}}},
	}).Create(&a)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return inputError("该 SN 码已登记在其他客户名下")
	}
	return nil
}

var moneyPattern = regexp.MustCompile(`^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$`)

func validMoney(amount json.Number) bool { return moneyPattern.MatchString(amount.String()) }

func (p *partner) prepare() error {
	if strings.TrimSpace(p.Code) == "" || strings.TrimSpace(p.Name) == "" || strings.TrimSpace(p.Region) == "" {
		return inputError("请填写渠道编码、名称和大区")
	}
	if strings.TrimSpace(p.Level) == "" || len([]rune(p.Level)) > 64 {
		return inputError("渠道级别有误")
	}
	if !validMoney(p.CreditLimit) || !validMoney(p.AnnualOutput) {
		return inputError("授信额度或年产出金额有误")
	}
	p.Brands = brands(p.Brands)
	return nil
}

func (v *supplier) prepare() error {
	if v.Status != "启用" && v.Status != "停用" {
		return inputError("供应商状态有误")
	}
	if strings.TrimSpace(v.Code) == "" || strings.TrimSpace(v.Name) == "" {
		return inputError("请填写供应商编码和名称")
	}
	v.BrandLines = brands(v.BrandLines)
	return nil
}

func (p *product) prepare() error {
	if p.Status != "在售" && p.Status != "停产" {
		return inputError("产品状态有误")
	}
	p.VendorBrand = normalizeBrand(p.VendorBrand)
	if p.VendorBrand == "" || strings.TrimSpace(p.Model) == "" || strings.TrimSpace(p.Category) == "" {
		return inputError("请填写品牌、型号和类别")
	}
	if p.Code == "" {
		p.Code = p.VendorBrand + "-" + p.Model
	}
	if p.Name == "" {
		p.Name = p.Model
	}
	if p.WarrantyMonths < 0 || !validMoney(p.ListPrice) {
		return inputError("维保月数或目录价有误")
	}
	return nil
}

var lockRow = clause.Locking{Strength: "UPDATE"}

func (s service) follow(db *gorm.DB, u *shared.AuthUser, log *followLog) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var p partner
		if err := s.scoped(tx, u).Clauses(lockRow).Where("id = ?", log.PartnerID).Take(&p).Error; err != nil {
			return err
		}
		if err := tx.Create(log).Error; err != nil {
			return err
		}
		if p.Status == "预警跟进" {
			p.Status = "合作中"
		}
		return tx.Model(&p).Updates(map[string]any{"last_visit_at": log.CreatedAt, "status": p.Status}).Error
	})
}

type transfer struct {
	ChannelIDs  []string `json:"channelIds"`
	ToOwnerID   string   `json:"toOwnerId"`
	TargetOwner string   `json:"targetOwner"`
	Reason      string   `json:"reason"`
}

func (s service) handover(db *gorm.DB, u *shared.AuthUser, t *transfer) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var targets []struct{ ID, DeptID string }
		q := tx.Table("sys_users").Select("id, dept_id").Where("status = 'active'")
		if t.ToOwnerID != "" {
			q = q.Where("id = ?", t.ToOwnerID)
		} else {
			q = q.Where("name = ?", t.TargetOwner)
		}
		if err := q.Limit(2).Find(&targets).Error; err != nil {
			return err
		}
		if len(targets) != 1 {
			return inputError("请选择唯一的在职接收人")
		}
		target := targets[0]
		t.ToOwnerID = target.ID
		var rows []partner
		if err := s.scoped(tx, u).Clauses(lockRow).Where("id IN ?", t.ChannelIDs).Order("id").Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) != len(t.ChannelIDs) {
			return gorm.ErrRecordNotFound
		}
		logs := make([]handoverLog, 0, len(rows))
		for _, p := range rows {
			if p.OwnerID == target.ID {
				continue
			}
			logs = append(logs, handoverLog{ID: uuid.NewString(), PartnerID: p.ID, FromOwnerID: p.OwnerID, ToOwnerID: target.ID, OperatorID: u.ID, Reason: t.Reason})
		}
		if len(logs) == 0 {
			return nil
		}
		if err := tx.Create(&logs).Error; err != nil {
			return err
		}
		return tx.Model(&partner{}).Where("id IN ?", t.ChannelIDs).Updates(map[string]any{"owner_id": target.ID, "dept_id": target.DeptID}).Error
	})
}
