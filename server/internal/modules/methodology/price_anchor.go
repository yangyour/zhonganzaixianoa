package methodology

import (
	"encoding/json"
	"errors"
	"math/big"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

func anchorKey(brand, model, name string) string {
	if strings.TrimSpace(model) == "" {
		model = name
	}
	return strings.ToLower(strings.TrimSpace(brand) + "::" + strings.TrimSpace(model))
}

type priceAnchor struct {
	Key          string      `json:"-"`
	SampleCount  int         `json:"sampleCount"`
	AvgUnitPrice json.Number `json:"avgUnitPrice"`
	MinUnitPrice json.Number `json:"minUnitPrice"`
	LastSignedAt string      `json:"lastSignedAt"`
}

func (s service) historicalAnchors(c *gin.Context) {
	var in struct {
		Items []struct{ Brand, Model, ProductName string }
	}
	if c.ShouldBindJSON(&in) != nil || len(in.Items) > 1000 {
		reply(c, nil, invalid("请检查产品清单"))
		return
	}
	keys := make([]string, 0, len(in.Items))
	for _, i := range in.Items {
		if strings.TrimSpace(i.Model) != "" || strings.TrimSpace(i.ProductName) != "" {
			keys = append(keys, anchorKey(i.Brand, i.Model, i.ProductName))
		}
	}
	out := map[string]priceAnchor{}
	if len(keys) == 0 {
		reply(c, out, nil)
		return
	}
	db := s.deps.DB.WithContext(c.Request.Context())
	contracts := s.deps.Perm.ApplyDataScope(db.Table("com_sales_contracts AS c"), shared.CurrentUser(c), shared.ScopeColumns{
		OwnerCol: "c.owner_id", DeptCol: "c.dept_id", SalesCol: "c.owner_id", PreSalesCol: "c.owner_id", AfterSalesCol: "c.owner_id", CollabArrayCol: "c.collaborators",
	}).Select("c.id,c.brand,c.project_id,c.sealed_at").Where("c.sealed AND c.sealed_at BETWEEN now()-interval '365 days' AND now() AND c.status NOT IN ('已作废','已取消','已撤销')")
	// 旧合同只保存品名。按签约时的品名、数量和成交价唯一还原项目型号，避免一条合同明细被重复计价。
	var rows []priceAnchor
	err := db.Raw(`WITH lines AS (
 SELECT lower(btrim(coalesce(nullif(m.brand,''),c.brand)) || '::' || btrim(coalesce(nullif(m.model,''),i.product_name))) AS key,
 i.unit_price,c.sealed_at
 FROM (?) c JOIN com_sales_contract_items i ON i.contract_id=c.id
 LEFT JOIN LATERAL (
   SELECT min(p.vendor_brand) brand,min(p.product_model) model
   FROM sal_project_products p WHERE p.project_id=c.project_id AND NOT p.is_gift
   AND p.quantity=i.quantity AND p.unit_price=i.unit_price AND coalesce(nullif(p.product_name,''),p.product_model)=i.product_name
   HAVING count(DISTINCT (p.vendor_brand,p.product_model))=1
 ) m ON true WHERE i.unit_price>0)
 SELECT key,count(*) sample_count,round(avg(unit_price),2) avg_unit_price,min(unit_price) min_unit_price,
 to_char(max(sealed_at) AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') last_signed_at
 FROM lines WHERE key IN ? GROUP BY key`, contracts, keys).Scan(&rows).Error
	for _, row := range rows {
		out[row.Key] = row
	}
	reply(c, out, err)
}

type voucherWarning struct {
	ID               string `json:"id"`
	SupplierName     string `json:"supplierName"`
	BrandLine        string `json:"brandLine"`
	VendorApprovalNo string `json:"vendorApprovalNo"`
	ValidUntil       string `json:"validUntil"`
	DaysRemaining    int    `json:"daysRemaining"`
}

func pct(n, d *big.Rat) json.Number {
	return json.Number(new(big.Rat).Mul(ratio(n, d), big.NewRat(100, 1)).FloatString(2))
}

func (s service) expenseSummary(_ *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var a Approval
	err := s.visibleApprovals(tx, u).Where("a.project_id=? AND ("+effectiveStatus+")='approved'", p.ID).Take(&a).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		a.SalesTotal, a.PurchaseCost, a.ExpenseEstimate = "0", "0", "0"
	} else if err != nil {
		return nil, err
	}
	if !u.IsAdmin && !sameUserAlias(u, p.OwnerID) && !a.Reviewer {
		return nil, denied
	}
	var totals struct{ Actual, Pending json.Number }
	if err := tx.Raw(`SELECT coalesce(sum(amount) FILTER (WHERE status IN ('已审批','已批准','已通过','已报销','已付款','approved')),0) actual,
 coalesce(sum(amount) FILTER (WHERE status IN ('审批中','pending')),0) pending
 FROM syn_expense_accounts WHERE project_id=?`, p.ID).Scan(&totals).Error; err != nil {
		return nil, err
	}
	warnings := []voucherWarning{}
	if a.ID != "" {
		err = tx.Raw(`SELECT p.id::text id,p.supplier_name,p.brand_line,p.vendor_approval_no,v.valid_until::text valid_until,
      v.valid_until-d.today days_remaining FROM sal_price_purchase_payments p JOIN sal_price_vouchers v ON v.payment_id=p.id
      CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date today) d
      WHERE p.approval_id=? AND v.valid_until BETWEEN d.today AND d.today+7 ORDER BY v.valid_until,p.id`, a.ID).Scan(&warnings).Error
		if err != nil {
			return nil, err
		}
	}
	sales, actual := decimal(a.SalesTotal), decimal(totals.Actual)
	gross := new(big.Rat).Sub(sales, decimal(a.PurchaseCost))
	return gin.H{"approvedExpenseBudget": a.ExpenseEstimate, "actualReimbursedTotal": totals.Actual, "pendingReimbursedTotal": totals.Pending,
		"budgetUsagePct":         pct(new(big.Rat).Add(actual, decimal(totals.Pending)), decimal(a.ExpenseEstimate)),
		"approvedGrossMarginPct": pct(gross, sales), "realizedNetMarginPct": pct(new(big.Rat).Sub(gross, actual), sales), "voucherExpiringWarnings": warnings}, nil
}
