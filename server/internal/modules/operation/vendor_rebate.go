package operation

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type tier struct {
	Threshold commerce.Yuan `json:"thresholdYuan"`
	Pct       commerce.Yuan `json:"rebatePct"`
}
type policy struct {
	VendorCode  string        `json:"vendorCode"`
	PeriodLabel string        `json:"periodLabel"`
	Tiers       []tier        `json:"tiers"`
	Bonus       commerce.Yuan `json:"strategicBonusPct"`
}

var periodRE = regexp.MustCompile(`^(20[0-9]{2})-(Annual|Q[1-4])$`)

func periodBounds(label string) (time.Time, time.Time, bool) {
	if !periodRE.MatchString(label) {
		return time.Time{}, time.Time{}, false
	}
	year, _ := strconv.Atoi(label[:4])
	month, n := 1, 12
	if label[5] == 'Q' {
		month, n = 1+3*int(label[6]-'1'), 3
	}
	start := time.Date(year, time.Month(month), 1, 0, 0, 0, 0, chinaTime)
	return start, start.AddDate(0, n, 0), true
}

func (p policy) overview(brand string, signed, balance commerce.Yuan, show bool) gin.H {
	var current, gap, extra, estimate, progress commerce.Yuan
	var next tier
	for _, t := range p.Tiers {
		if t.Threshold > signed {
			next = t
			break
		}
		current = t.Pct
	}
	if current > 0 {
		estimate = commerce.ScaledYuan(signed, int64(current+p.Bonus), 10000)
		progress = 10000
	}
	if next.Threshold > 0 {
		gap = next.Threshold - signed
		extra = max(0, commerce.ScaledYuan(next.Threshold, int64(next.Pct+p.Bonus), 10000)-estimate)
		progress = commerce.ScaledYuan(signed, 10000, int64(next.Threshold))
	} else {
		next.Pct = current
	}
	result := gin.H{"vendorCode": p.VendorCode, "brand": brand, "periodLabel": p.PeriodLabel, "currentTierPct": current, "nextTierPct": next.Pct,
		"progressPct": progress, "masked": !show, "signedAmount": nil, "estimatedRebateAmount": nil, "nextTierThreshold": nil,
		"nextTierGapAmount": nil, "nextTierExtraGain": nil, "availableVoucherBalance": nil}
	if !show {
		result["currentTierPct"], result["nextTierPct"] = nil, nil
	} else {
		result["signedAmount"], result["estimatedRebateAmount"], result["nextTierThreshold"] = signed, estimate, next.Threshold
		result["nextTierGapAmount"], result["nextTierExtraGain"], result["availableVoucherBalance"] = gap, extra, balance
		result["tiers"], result["strategicBonusPct"] = p.Tiers, p.Bonus
	}
	return result
}

func (s service) rebateOverview(c *gin.Context) {
	label := c.DefaultQuery("period", time.Now().In(chinaTime).Format("2006")+"-Annual")
	start, end, ok := periodBounds(label)
	if !ok {
		response.BadRequest(c, "请选择年度或季度")
		return
	}
	db, u := s.db(c), shared.CurrentUser(c)
	tenant := commerce.TenantID(u)
	show := s.showAmount(c)
	sales := s.contracts(db, u).Where("coalesce(to_jsonb(com_sales_contracts)->>'tenant_id','default')=?", tenant).
		Where("coalesce(sealed_at,created_at)>=? AND coalesce(sealed_at,created_at)<?", start, end)
	var rows []struct {
		VendorCode, Brand, Steps string
		Signed, Balance, Bonus   commerce.Yuan
	}
	err := db.Raw(brandNamesSQL+`, signed AS (
 SELECT n.vendor_code,sum(coalesce(i.unit_price*i.quantity,c.total_amount)) amount
 FROM (?) c LEFT JOIN com_sales_contract_items i ON i.contract_id=c.id
 JOIN names n ON n.name=lower(btrim(coalesce(nullif(btrim(i.brand),''),c.brand)))
 GROUP BY n.vendor_code
 ), balances AS (
 SELECT vendor_code,sum(granted_amount-used_amount) balance FROM (?) visible
 WHERE status='available' AND (expire_date IS NULL OR expire_date>=`+today+`) AND ?
 GROUP BY vendor_code)
 SELECT v.vendor_code,v.display_name AS brand,coalesce(s.amount,0) signed,coalesce(b.balance,0) balance,
 coalesce(p.tiers_json,'[]')::text steps,coalesce(p.strategic_bonus_pct,0) bonus
 FROM sys_upstream_vendors v LEFT JOIN signed s USING(vendor_code) LEFT JOIN balances b USING(vendor_code)
 LEFT JOIN op_vendor_rebate_policies p ON p.vendor_code=v.vendor_code AND p.tenant_id=? AND p.period_label=?
 WHERE v.enabled ORDER BY v.sort_order,v.vendor_code`, sales, commerce.VisibleVouchers(db, s.deps.Perm, u), show && s.deps.Features.IsEnabled(c.Request.Context(), "commerce.purchase"), tenant, label).Scan(&rows).Error
	if failed(c, err) {
		return
	}
	out := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		p := policy{VendorCode: r.VendorCode, PeriodLabel: label, Bonus: r.Bonus}
		if failed(c, json.Unmarshal([]byte(r.Steps), &p.Tiers)) {
			return
		}
		out = append(out, p.overview(r.Brand, r.Signed, r.Balance, show))
	}
	response.OK(c, out)
}

func (s service) rebateManager(c *gin.Context, policyWrite bool) bool {
	u := shared.CurrentUser(c)
	has := func(resource, action string) bool {
		return s.deps.Perm.HasAction(c.Request.Context(), u, resource, action)
	}
	allowed := u.IsAdmin || has("commerce.payment", "verify") || has("commerce.purchase", "edit")
	if policyWrite {
		allowed = u.IsAdmin || (u.IsDeptLead && has("commerce.purchase", "edit")) || has(matrixFeature, "update")
	}
	if !allowed || !s.showAmount(c) {
		response.Forbidden(c, "无权管理原厂返点")
		return false
	}
	return true
}

func (s service) vendorName(c *gin.Context, code string) (string, bool) {
	var row struct{ DisplayName string }
	err := s.db(c).Table("sys_upstream_vendors").Select("display_name").Where("enabled AND vendor_code=?", code).Take(&row).Error
	return row.DisplayName, !failed(c, err)
}
func (s service) savePolicy(c *gin.Context) {
	if !s.rebateManager(c, true) {
		return
	}
	var p policy
	if c.ShouldBindJSON(&p) != nil || !periodRE.MatchString(p.PeriodLabel) || len(p.Tiers) == 0 || len(p.Tiers) > 100 {
		response.BadRequest(c, "请检查周期和返点阶梯")
		return
	}
	p.VendorCode = strings.ToLower(strings.TrimSpace(p.VendorCode))
	if _, ok := s.vendorName(c, p.VendorCode); !ok {
		return
	}
	sort.Slice(p.Tiers, func(i, j int) bool { return p.Tiers[i].Threshold < p.Tiers[j].Threshold })
	for i, t := range p.Tiers {
		if t.Threshold == 0 || t.Pct == 0 || t.Pct+p.Bonus > 10000 || (i > 0 && (t.Threshold == p.Tiers[i-1].Threshold || t.Pct < p.Tiers[i-1].Pct)) {
			response.BadRequest(c, "请检查阶梯门槛和返点比例")
			return
		}
	}
	raw, _ := json.Marshal(p.Tiers)
	err := s.db(c).Exec(`INSERT INTO op_vendor_rebate_policies(id,tenant_id,vendor_code,period_label,tiers_json,strategic_bonus_pct)
 VALUES(?,?,?,?,?::jsonb,?) ON CONFLICT(tenant_id,vendor_code,period_label) DO UPDATE SET tiers_json=excluded.tiers_json,
 strategic_bonus_pct=excluded.strategic_bonus_pct,updated_at=now()`, uuid.NewString(), commerce.TenantID(shared.CurrentUser(c)), p.VendorCode, p.PeriodLabel, string(raw), p.Bonus).Error
	if !failed(c, err) {
		s.audit(c, "设置返点阶梯", p.VendorCode, gin.H{"period": p.PeriodLabel})
		response.OK(c, p)
	}
}

type rebateVoucher struct {
	ID              string        `json:"id"`
	VendorCode      string        `json:"vendorCode"`
	VendorName      string        `json:"vendorName"`
	VoucherNo       string        `json:"voucherNo"`
	PeriodLabel     string        `json:"periodLabel"`
	GrantedAmount   commerce.Yuan `json:"grantedAmount"`
	UsedAmount      commerce.Yuan `json:"usedAmount"`
	RemainingAmount commerce.Yuan `json:"remainingAmount"`
	ExpireDate      string        `json:"expireDate"`
	Status          string        `json:"status"`
	Remark          string        `json:"remark"`
	CreatedBy       string        `json:"createdBy"`
	CreatedAt       time.Time     `json:"createdAt"`
}

func (s service) rebateVouchers(c *gin.Context) {
	if !s.rebateManager(c, false) {
		return
	}
	db, u := s.db(c), shared.CurrentUser(c)
	tenant := commerce.TenantID(u)
	if c.Request.Method == "POST" {
		var v rebateVoucher
		if c.ShouldBindJSON(&v) != nil || !periodRE.MatchString(v.PeriodLabel) || v.GrantedAmount <= 0 || strings.TrimSpace(v.VoucherNo) == "" || len(v.VoucherNo) > 64 {
			response.BadRequest(c, "请检查券号、周期和金额")
			return
		}
		v.VendorCode = strings.ToLower(strings.TrimSpace(v.VendorCode))
		name, ok := s.vendorName(c, v.VendorCode)
		if !ok {
			return
		}
		if v.ExpireDate != "" {
			if _, err := time.Parse(time.DateOnly, v.ExpireDate); err != nil || v.ExpireDate < time.Now().In(chinaTime).Format(time.DateOnly) {
				response.BadRequest(c, "请检查有效期")
				return
			}
		}
		v.ID, v.VendorName, v.CreatedBy, v.CreatedAt = uuid.NewString(), name, u.ID, time.Now()
		v.VoucherNo = strings.TrimSpace(v.VoucherNo)
		v.UsedAmount, v.RemainingAmount, v.Status = 0, v.GrantedAmount, "available"
		err := db.Exec(`INSERT INTO fin_vendor_rebate_vouchers
   (id,tenant_id,vendor_code,vendor_name,voucher_no,period_label,granted_amount,expire_date,remark,created_by,created_at)
   VALUES(?,?,?,?,?,?,?,nullif(?,'')::date,?,?,?)`, v.ID, tenant, v.VendorCode, name, v.VoucherNo, v.PeriodLabel, v.GrantedAmount, v.ExpireDate, v.Remark, u.ID, v.CreatedAt).Error
		if err == nil {
			s.audit(c, "登记返点券", v.ID, gin.H{"vendorCode": v.VendorCode})
		}
		commerce.RuleResult(c, v, err)
		return
	}
	q := commerce.VisibleVouchers(db, s.deps.Perm, u)
	if code := c.Query("vendorCode"); code != "" {
		q = q.Where("vendor_code=?", strings.ToLower(code))
	}
	const state = `CASE WHEN status='available' AND expire_date<` + today + ` THEN 'expired' ELSE status END`
	if status := c.Query("status"); status != "" && status != "all" {
		q = q.Where(state+"=?", status)
	}
	rows := []rebateVoucher{}
	err := q.Select("id,vendor_code,vendor_name,voucher_no,period_label,granted_amount,used_amount,granted_amount-used_amount remaining_amount,coalesce(expire_date::text,'') expire_date,remark,created_by,created_at," + state + " AS status").Order("created_at DESC,id").Find(&rows).Error
	if !failed(c, err) {
		response.OK(c, rows)
	}
}
