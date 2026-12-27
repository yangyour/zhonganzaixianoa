package commerce

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type deduction struct {
	VoucherID      string `json:"voucherId"`
	DeductAmount   money  `json:"deductAmount"`
	IdempotencyKey string `json:"idempotencyKey"`
}

const businessDate = "(now() AT TIME ZONE 'Asia/Shanghai')::date"

// VisibleVouchers 统一限制抵扣、余额汇总和券列表的可见范围。
func VisibleVouchers(db *gorm.DB, perm shared.PermissionEnforcer, u *shared.AuthUser) *gorm.DB {
	return perm.ApplyDataScope(db.Table("fin_vendor_rebate_vouchers v"), u, shared.ScopeColumns{
		OwnerCol: "v.created_by", SalesCol: "v.created_by", PreSalesCol: "v.created_by", AfterSalesCol: "v.created_by", CollabArrayCol: "v.created_by",
	}).Where("v.tenant_id=?", TenantID(u))
}

func (m module) applyRebate(c *gin.Context) {
	var in deduction
	if !bind(c, &in) {
		return
	}
	in.IdempotencyKey = strings.TrimSpace(in.IdempotencyKey)
	if in.VoucherID == "" || in.DeductAmount <= 0 || in.IdempotencyKey == "" || len(in.IdempotencyKey) > 128 {
		response.BadRequest(c, "请检查返点券、抵扣金额和提交标识")
		return
	}
	id, u := c.Param("id"), shared.CurrentUser(c)
	tenant := TenantID(u)
	var receipt json.RawMessage
	var recorded bool
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		// 与现金付款使用相同的合同、采购单加锁顺序。重试也必须重新验证当前权限。
		var sale contract
		err := m.scoped(tx, u).Select("c.id").Where("coalesce(to_jsonb(c)->>'tenant_id','default')=?", tenant).
			Where("c.id=(SELECT p.contract_id FROM com_purchase_orders p WHERE p.id=? AND coalesce(to_jsonb(p)->>'tenant_id','default')=?)", id, tenant).
			Clauses(clause.Locking{Strength: "UPDATE"}).Take(&sale).Error
		if err != nil {
			return err
		}
		var po purchase
		if err = tx.Table("com_purchase_orders p").Where(activeOrder).Where("p.id=? AND p.contract_id=? AND coalesce(to_jsonb(p)->>'tenant_id','default')=?", id, sale.ID, tenant).
			Clauses(clause.Locking{Strength: "UPDATE"}).Take(&po).Error; err != nil {
			return err
		}
		receipt, err = once(tx, u, id, "返点抵扣:"+tenant, in.IdempotencyKey, in, func() (any, error) {
			if !po.approved() {
				return nil, badRequest("请先完成采购审批")
			}
			if err := checkAmount(po.TotalAmount, po.PaidAmount, in.DeductAmount, "返点抵扣"); err != nil {
				return nil, err
			}
			var v struct {
				GrantedAmount, UsedAmount money
				Valid, Matches            bool
			}
			err := VisibleVouchers(tx, m.deps.Perm, u).Where("v.id=?", in.VoucherID).
				Select(`v.granted_amount,v.used_amount,v.status='available' AND (v.expire_date IS NULL OR v.expire_date>=`+businessDate+`) AS valid,
    EXISTS(SELECT 1 FROM sys_upstream_vendors b, LATERAL jsonb_array_elements_text(b.aliases_json || jsonb_build_array(b.display_name,b.vendor_code)) a(alias)
     WHERE b.vendor_code=v.vendor_code AND b.enabled AND lower(btrim(a.alias))=lower(btrim(?))) AS matches`, po.Brand).
				Clauses(clause.Locking{Strength: "UPDATE"}).Take(&v).Error
			if err != nil {
				return nil, err
			}
			if !v.Matches {
				return nil, badRequest("返点券与采购品牌不符")
			}
			if !v.Valid {
				return nil, badRequest("返点券已失效")
			}
			if err = checkAmount(v.GrantedAmount, v.UsedAmount, in.DeductAmount, "返点抵扣"); err != nil {
				return nil, err
			}
			remaining := v.GrantedAmount - v.UsedAmount - in.DeductAmount
			paid := po.PaidAmount + in.DeductAmount
			state := "available"
			if remaining == 0 {
				state = "exhausted"
			}
			if err = Changed(tx.Table("fin_vendor_rebate_vouchers").Where("tenant_id=? AND id=?", tenant, in.VoucherID).
				Updates(map[string]any{"used_amount": v.UsedAmount + in.DeductAmount, "status": state})); err != nil {
				return nil, err
			}
			if err = Changed(tx.Table("com_purchase_orders").Where("id=? AND contract_id=?", id, sale.ID).Update("paid_amount", paid)); err != nil {
				return nil, err
			}
			entry := uuid.NewString()
			if err = tx.Exec(`INSERT INTO fin_rebate_deductions(id,tenant_id,voucher_id,purchase_order_id,deduct_amount,operator_id,idempotency_key)
    VALUES(?,?,?,?,?,?,?)`, entry, tenant, in.VoucherID, id, in.DeductAmount, u.ID, in.IdempotencyKey).Error; err != nil {
				return nil, err
			}
			recorded = true
			return gin.H{"deductionId": entry, "voucherId": in.VoucherID, "purchaseOrderId": id, "deductAmount": in.DeductAmount,
				"voucherRemainingAmount": remaining, "orderPaidAmount": paid, "settled": paid == po.TotalAmount}, nil
		})
		return err
	})
	if err == nil && recorded && m.deps.Audit != nil {
		m.deps.Audit.Record(c.Request.Context(), u, "commerce", "返点抵扣", id, gin.H{"voucherId": in.VoucherID, "deductAmount": in.DeductAmount}, c.ClientIP())
	}
	reply(c, receipt, err)
}

func (m module) creditWaterline(c *gin.Context) {
	db, u := m.db(c), shared.CurrentUser(c)
	tenant := TenantID(u)
	suppliers := m.deps.Perm.ApplyDataScope(db.Table("bas_suppliers"), u, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators",
	}).Where("status='启用' AND coalesce(to_jsonb(bas_suppliers)->>'tenant_id','default')=?", tenant)
	sales := m.scoped(db, u).Select("c.id").Where("coalesce(to_jsonb(c)->>'tenant_id','default')=?", tenant)
	var rows []struct {
		ID, Name                        string
		InterestFreeDays                int
		CreditLimit, Occupied, Expiring money
	}
	err := db.Raw(`WITH suppliers AS (?), orders AS (
 SELECT p.supplier_id,p.supplier_name,p.total_amount-p.paid_amount balance,(p.created_at AT TIME ZONE 'Asia/Shanghai')::date placed,p.due_date
 FROM com_purchase_orders p WHERE p.contract_id IN (?) AND coalesce(to_jsonb(p)->>'tenant_id','default')=?
 AND `+activeOrder+` AND p.status IN ('待入库','部分入库','已入库','待出库','已出库','已完成') AND p.paid_amount<p.total_amount)
 SELECT s.id,s.name,s.credit_limit,s.interest_free_days,coalesce(sum(p.balance),0) occupied,
 coalesce(sum(p.balance) FILTER (WHERE coalesce(p.due_date,p.placed+s.interest_free_days)
 BETWEEN `+businessDate+` AND `+businessDate+`+7),0) expiring
 FROM suppliers s LEFT JOIN orders p ON s.id=p.supplier_id OR
 (nullif(p.supplier_id,'') IS NULL AND p.supplier_name=s.name AND (SELECT count(*) FROM suppliers x WHERE x.name=s.name)=1)
 GROUP BY s.id,s.name,s.credit_limit,s.interest_free_days ORDER BY s.name,s.id`, suppliers, sales, tenant).Scan(&rows).Error
	if err != nil {
		reply(c, nil, err)
		return
	}
	out := make([]gin.H, 0, len(rows))
	show := m.unmasked(c)
	for _, r := range rows {
		row := gin.H{"supplierId": r.ID, "supplierName": r.Name, "interestFreeDays": r.InterestFreeDays, "masked": !show,
			"creditLimit": nil, "occupiedUnpaidAmount": nil, "availableCredit": nil, "utilizationPct": nil, "expiringIn7DaysAmount": nil}
		if show {
			row["creditLimit"], row["occupiedUnpaidAmount"], row["availableCredit"] = r.CreditLimit, r.Occupied, max(0, r.CreditLimit-r.Occupied)
			row["utilizationPct"], row["expiringIn7DaysAmount"] = ScaledYuan(r.Occupied, 10000, int64(r.CreditLimit)), r.Expiring
		}
		out = append(out, row)
	}
	response.OK(c, out)
}
