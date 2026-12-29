package assetchannel

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (s service) db(c *gin.Context) *gorm.DB    { return s.deps.DB.WithContext(c.Request.Context()) }
func (s service) query(c *gin.Context) *gorm.DB { return s.scoped(s.db(c), shared.CurrentUser(c)) }
func (s service) audit(c *gin.Context, action, id string, detail map[string]any) {
	if s.deps.Audit != nil {
		s.deps.Audit.Record(c.Request.Context(), shared.CurrentUser(c), "assetchannel", action, id, detail, c.ClientIP())
	}
}

func fail(c *gin.Context, err error) {
	var bad inputError
	var pg *pgconn.PgError
	switch {
	case errors.As(err, &bad):
		response.BadRequest(c, bad.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在或无权访问")
	case errors.As(err, &pg) && pg.Code == "23505":
		response.Fail(c, http.StatusConflict, 40901, "编码或设备标识已存在")
	default:
		response.ServerError(c, "操作失败，请稍后重试")
	}
}

func (s service) grouped(c *gin.Context) {
	groups, err := s.assetGroups(c)
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, groups)
}

// Keep legacy equipment records linked to the current customer even after a rename.
func (s service) assetLedger(c *gin.Context) *gorm.DB {
	return s.assets(s.db(c), shared.CurrentUser(c)).
		Joins("JOIN crm_customers AS customer ON customer.id=crm_customer_assets.customer_id").
		Select(`crm_customer_assets.id,customer_id,customer.name AS customer_name,
 customer.owner_id,customer.dept_id,crm_customer_assets.created_at,product_name,contract_name,contract_no,
 vendor_brand,product_model,sn_code,gateway_id,quantity,service_start,service_end,remark`)
}

func (s service) assetGroups(c *gin.Context) ([]customerGroup, error) {
	status := c.Query("warrantyStatus")
	if status != "" && status != "active" && status != "expiring90" && status != "expired" {
		return nil, inputError("维保状态有误")
	}
	q := s.assetLedger(c)
	if keyword := strings.TrimSpace(c.Query("keyword")); keyword != "" {
		q = q.Where("strpos(lower(concat_ws(' ',customer.name,customer_id,sn_code,gateway_id,product_name,product_model,contract_no,contract_name,vendor_brand)),lower(?)) > 0", keyword)
	}
	if name := c.Query("customerName"); name != "" {
		q = q.Where("customer.name = ?", name)
	}
	var assets []Asset
	if err := q.Order("customer.name, customer_id, service_end, crm_customer_assets.id").Find(&assets).Error; err != nil {
		return nil, err
	}
	days, err := operation.RenewalNoticeDays(s.db(c))
	if err != nil {
		return nil, err
	}
	return groupAssets(assets, businessDay(time.Now()), c.DefaultQuery("vendorBrand", c.Query("brand")), status, days), nil
}

func (s service) lookup(c *gin.Context) {
	key := strings.TrimSpace(c.Query("q"))
	if key == "" {
		response.BadRequest(c, "请填写 SN 码或网关 ID")
		return
	}
	var rows []Asset
	err := s.assetLedger(c).Where("(sn_code = ? OR gateway_id = ?)", key, key).Limit(2).Find(&rows).Error
	if err != nil {
		fail(c, err)
		return
	}
	if len(rows) == 0 {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	if len(rows) > 1 {
		response.Fail(c, http.StatusConflict, 40902, "编号对应多台设备，请核对")
		return
	}
	days, err := operation.RenewalNoticeDays(s.db(c))
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, warranty(rows[0], businessDay(time.Now()), days))
}

// The form sends POST for both new rows (temporary ast-<millis>-<random>)
// and edits (the persisted asset ID). Never treat an inaccessible ID as new.
var temporaryMasterID = regexp.MustCompile("^(sup|prd)-[0-9]{13}$")
var temporaryAssetID = regexp.MustCompile("^ast-[0-9]{13}-[0-9]{1,3}$")

// PUT 从已锁定的可见记录合并字段，禁止通过普通编辑变更归属或覆盖脱敏手机号。
func (s service) save(c *gin.Context, kind string, row interface{ prepare() error }, meta *Record) bool {
	raw, err := c.GetRawData()
	var key struct {
		ID string `json:"id"`
	}
	if err != nil || json.Unmarshal(raw, &key) != nil {
		response.BadRequest(c, "请检查提交内容")
		return false
	}
	id := c.Param("id")
	if id == "" {
		id = key.ID
	}
	u := shared.CurrentUser(c)
	update := c.Request.Method == http.MethodPut
	if kind == "asset" && !update && id != "" && !temporaryAssetID.MatchString(id) {
		update = true
	}
	if kind == "supplier" || kind == "product" {
		if id != "" && !temporaryMasterID.MatchString(id) {
			update = true
		}
		// 表单回传的创建日期只有年月日。归属与创建时间以数据库为准。
		var input map[string]json.RawMessage
		if json.Unmarshal(raw, &input) != nil || input == nil {
			response.BadRequest(c, "请检查档案内容")
			return false
		}
		delete(input, "createdAt")
		if kind == "product" && input["brand"] != nil && input["vendorBrand"] == nil {
			input["vendorBrand"] = input["brand"]
		}
		raw, err = json.Marshal(input)
		if err != nil {
			fail(c, err)
			return false
		}
	}
	if update && (id == "" || key.ID != "" && key.ID != id) {
		response.BadRequest(c, "请核对记录编号")
		return false
	}
	action := kind + ".create"
	err = s.db(c).Transaction(func(tx *gorm.DB) error {
		if update {
			action = kind + ".update"
			var q *gorm.DB
			if _, ok := row.(*Asset); ok {
				q = s.assets(tx, u)
			} else {
				q = s.scoped(tx, u)
			}
			if err := q.Clauses(lockRow).Where("id = ?", id).Take(row).Error; err != nil {
				return err
			}
		} else {
			*meta = Record{ID: uuid.NewString(), OwnerID: u.ID, DeptID: u.DeptID}
		}
		trusted := *meta
		var customerID string
		if a, ok := row.(*Asset); ok {
			customerID = a.CustomerID
			if !update {
				a.ServiceStart = Date(businessDay(time.Now()).Format(time.DateOnly))
			}
		}
		var phone *string
		switch v := row.(type) {
		case *partner:
			phone = &v.ContactPhone
			if !update {
				v.Code = "QD-" + strings.ToUpper(meta.ID[:8])
			}
		case *supplier:
			phone = &v.ContactPhone
		}
		var oldPhone string
		if phone != nil {
			oldPhone = *phone
		}
		if json.Unmarshal(raw, row) != nil {
			return inputError("请检查字段格式")
		}
		*meta = trusted
		if phone != nil && strings.Contains(*phone, "*") {
			if !update || *phone != s.deps.Perm.MaskPhone(u, oldPhone) {
				return inputError("请核对联系电话")
			}
			*phone = oldPhone
		}
		if a, ok := row.(*Asset); ok {
			var form struct {
				Brand, Spec, ContractCode             *string
				Qty                                   *int
				VendorBrand, ProductModel, ContractNo *string
				Quantity                              *int
			}
			if json.Unmarshal(raw, &form) != nil {
				return inputError("请检查资产字段")
			}
			if form.Brand != nil && form.VendorBrand == nil {
				a.VendorBrand = *form.Brand
			}
			if form.Spec != nil && form.ProductModel == nil {
				a.ProductModel = *form.Spec
			}
			if form.ContractCode != nil && form.ContractNo == nil {
				a.ContractNo = *form.ContractCode
			}
			if form.Qty != nil && form.Quantity == nil {
				a.Quantity = *form.Qty
			}
			if a.ProductModel == "" {
				a.ProductModel = a.ProductName
			}
			if update && a.CustomerID != customerID {
				return inputError("不能通过编辑资产变更所属客户")
			}
			if err := s.bindCustomer(tx, u, a); err != nil {
				return err
			}
		}
		if p, ok := row.(*partner); ok {
			p.Logs = nil
			if err := p.applyFields(raw, u, update); err != nil {
				return err
			}
		}
		if err := row.prepare(); err != nil {
			return err
		}
		if !update {
			return tx.Create(row).Error
		}
		return tx.Model(row).Select("*").Omit("ID", "CreatedAt").Updates(row).Error
	})
	if err != nil {
		fail(c, err)
		return false
	}
	s.audit(c, action, meta.ID, nil)
	return true
}

func (s service) saveAsset(c *gin.Context) {
	a := Asset{Quantity: 1}
	days, err := operation.RenewalNoticeDays(s.db(c))
	if err != nil {
		fail(c, err)
		return
	}
	if s.save(c, "asset", &a, &a.Record) {
		response.OK(c, warranty(a, businessDay(time.Now()), days))
	}
}

func (s service) partnerView(u *shared.AuthUser, p partner) partner {
	p.ContactPhone = s.deps.Perm.MaskPhone(u, p.ContactPhone)
	return p
}

func (s service) savePartner(c *gin.Context) {
	p := partner{Contacts: []partnerContact{}, Followers: map[string]bool{}, Briefings: []briefing{}, Relations: map[string]relation{}, Targets: map[int]channelTarget{}, CoopStage: "合作运营", TierGroup: "普通渠道", Status: "合作中", CreditLimit: "0", AnnualOutput: "0"}
	if s.save(c, "channel", &p, &p.Record) {
		response.OK(c, s.partnerView(shared.CurrentUser(c), p))
	}
}

func (s service) channelRules(c *gin.Context) (operation.CRMRule, error) {
	if cached, ok := c.Get("channelRules"); ok {
		return cached.(operation.CRMRule), nil
	}
	rules, err := operation.ReadCRM(s.db(c))
	if err == nil {
		c.Set("channelRules", rules)
	}
	return rules, err
}

func (s service) channelQuery(c *gin.Context) *gorm.DB {
	q := s.partnerQuery(c)
	if v := c.DefaultQuery("level", c.Query("tier")); v != "" {
		q = q.Where("level = ?", v)
	}
	if v := c.Query("region"); v != "" {
		q = q.Where("region = ?", v)
	}
	if v := c.Query("status"); v != "" {
		q = q.Where("status = ?", v)
	}
	if v := normalizeBrand(c.DefaultQuery("vendorBrand", c.Query("brand"))); v != "" {
		q = q.Where("brands_json @> jsonb_build_array(?::text)", v)
	}
	if v := strings.TrimSpace(c.Query("keyword")); v != "" {
		q = q.Where("strpos(lower(concat_ws(' ',code,name,contact_name)),lower(?)) > 0", v)
	}
	if c.Query("overdueOnly") == "true" {
		rules, err := s.channelRules(c)
		if err != nil {
			q.AddError(err)
			return q
		}
		q = q.Where("(last_visit_at IS NULL OR "+visitGap+" > ?)", rules.ChannelInactiveWarnDays)
	}
	return q
}

func (s service) channels(c *gin.Context) ([]partner, error) {
	var rows []partner
	if err := s.channelQuery(c).Select("chn_partners.*, (SELECT name FROM sys_users WHERE id=chn_partners.owner_id) AS owner_name").Preload("Logs", func(q *gorm.DB) *gorm.DB { return q.Order("created_at desc") }).Order("code").Find(&rows).Error; err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i] = s.partnerView(shared.CurrentUser(c), rows[i])
	}
	return rows, nil
}

func (s service) listChannels(c *gin.Context) {
	rows, err := s.channels(c)
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

func (s service) addFollow(c *gin.Context) {
	var body struct {
		Content string `json:"content"`
	}
	if c.ShouldBindJSON(&body) != nil || strings.TrimSpace(body.Content) == "" {
		response.BadRequest(c, "请填写跟进内容")
		return
	}
	log := followLog{ID: uuid.NewString(), PartnerID: c.Param("id"), OperatorID: shared.CurrentUser(c).ID, Content: strings.TrimSpace(body.Content)}
	if err := s.follow(s.db(c), shared.CurrentUser(c), &log); err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "channel.follow", log.PartnerID, gin.H{"logId": log.ID})
	response.OK(c, log)
}

func (s service) transfer(c *gin.Context) {
	var t transfer
	if c.ShouldBindJSON(&t) != nil || len(t.ChannelIDs) == 0 || (t.ToOwnerID == "" && strings.TrimSpace(t.TargetOwner) == "") {
		response.BadRequest(c, "请选择渠道与接收人")
		return
	}
	slices.Sort(t.ChannelIDs)
	t.ChannelIDs = slices.Compact(t.ChannelIDs)
	if err := s.handover(s.db(c), shared.CurrentUser(c), &t); err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "channel.handover", t.ToOwnerID, gin.H{"channelIds": t.ChannelIDs, "toOwnerId": t.ToOwnerID})
	response.OK(c, gin.H{"updatedIds": t.ChannelIDs, "toOwnerId": t.ToOwnerID})
}

func safeCSV(fields []string) {
	for i, v := range fields {
		if trimmed := strings.TrimSpace(v); trimmed != "" && strings.ContainsAny(trimmed[:1], "=+-@") {
			fields[i] = "'" + v
		}
	}

}
func (s service) exportAssets(c *gin.Context) {
	groups, err := s.assetGroups(c)
	if err != nil {
		fail(c, err)
		return
	}
	var buf bytes.Buffer
	buf.WriteString("\uFEFF")
	w := csv.NewWriter(&buf)
	w.Write([]string{"客户", "合同编号", "合同名称", "品牌", "产品", "型号", "SN 码", "网关 ID", "数量", "维保开始", "维保截止", "剩余天数"})
	count := 0
	for _, g := range groups {
		for _, a := range g.Items {
			fields := []string{a.CustomerName, a.ContractNo, a.ContractName, a.VendorBrand, a.ProductName, a.ProductModel, a.SNCode, a.GatewayID, strconv.Itoa(a.Quantity), string(a.ServiceStart), string(a.ServiceEnd), strconv.Itoa(a.RemainingDays)}
			safeCSV(fields[:8])
			w.Write(fields)
			count++
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "asset.export", "", gin.H{"count": count})
	c.Header("Content-Disposition", `attachment; filename="assets.csv"`)
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buf.Bytes())
}

func (s service) export(c *gin.Context) {
	rows, err := s.channels(c)
	if err != nil {
		fail(c, err)
		return
	}
	var buf bytes.Buffer
	buf.WriteString("\uFEFF")
	w := csv.NewWriter(&buf)
	w.Write([]string{"编码", "渠道名称", "级别", "大区", "联系人", "联系电话", "授信额度（元）", "年产出（元）", "品牌", "状态"})
	for _, p := range rows {
		fields := []string{p.Code, p.Name, p.Level, p.Region, p.ContactName, p.ContactPhone, p.CreditLimit.String(), p.AnnualOutput.String(), strings.Join(p.Brands, "、"), p.Status}
		safeCSV(fields)
		w.Write(fields)
	}
	w.Flush()
	if err := w.Error(); err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "channel.export", "", gin.H{"count": len(rows)})
	c.Header("Content-Disposition", `attachment; filename="channels.csv"`)
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buf.Bytes())
}

func (s service) deleteMaster(row any, kind string) gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.Param("id")
		result := s.query(c).Where("id=?", id).Delete(row)
		if result.Error != nil {
			fail(c, result.Error)
			return
		}
		if result.RowsAffected != 1 {
			fail(c, gorm.ErrRecordNotFound)
			return
		}
		s.audit(c, kind+".delete", id, nil)
		response.OK(c, gin.H{"id": id})
	}
}

func (s service) suppliers(c *gin.Context) {
	q := s.query(c)
	if v := c.Query("keyword"); v != "" {
		q = q.Where("strpos(lower(concat_ws(' ',code,name,brand_lines)),lower(?)) > 0", v)
	}
	if v := c.Query("tier"); v != "" && v != "全部" {
		q = q.Where("tier = ?", v)
	}
	if v := c.Query("status"); v != "" && v != "全部" {
		q = q.Where("status = ?", v)
	}
	var rows []supplier
	if err := q.Order("code").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	for i := range rows {
		rows[i].ContactPhone = s.deps.Perm.MaskPhone(shared.CurrentUser(c), rows[i].ContactPhone)
	}
	response.OK(c, rows)
}

func (s service) saveSupplier(c *gin.Context) {
	v := supplier{Status: "启用"}
	if s.save(c, "supplier", &v, &v.Record) {
		v.ContactPhone = s.deps.Perm.MaskPhone(shared.CurrentUser(c), v.ContactPhone)
		response.OK(c, v)
	}
}

func (s service) products(c *gin.Context) {
	q := s.query(c)
	if v := c.Query("keyword"); v != "" {
		q = q.Where("strpos(lower(concat_ws(' ',code,name,vendor_brand,model,category)),lower(?)) > 0", v)
	}
	if v := normalizeBrand(c.DefaultQuery("vendorBrand", c.Query("brand"))); v != "" && v != "全部" {
		q = q.Where("vendor_brand = ?", v)
	}
	if v := c.Query("status"); v != "" && v != "全部" {
		q = q.Where("status = ?", v)
	}
	var rows []product
	if err := q.Order("code").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

func (s service) saveProduct(c *gin.Context) {
	v := product{Category: "未分类", Status: "在售", Unit: "台", WarrantyMonths: 12, ListPrice: "0"}
	if s.save(c, "product", &v, &v.Record) {
		response.OK(c, v)
	}
}

const visitGap = "(now() AT TIME ZONE 'Asia/Shanghai')::date - (last_visit_at AT TIME ZONE 'Asia/Shanghai')::date"

type analyticsRegionRow struct {
	Region          string      `json:"region"`
	PartnerCount    int         `json:"partnerCount"`
	AnnualOutput    json.Number `json:"annualOutput"`
	Actual          float64     `json:"actual"`
	Target          float64     `json:"target"`
	AttainmentRate  float64     `json:"attainmentRate"`
	ActiveCustomers int         `json:"activeCustomers"`
}

type analyticsBrandRow struct {
	Brand        string      `json:"brand"`
	PartnerCount int         `json:"partnerCount"`
	AnnualOutput json.Number `json:"annualOutput"`
	Actual       float64     `json:"actual"`
	Target       float64     `json:"target"`
	SharePct     float64     `json:"sharePct"`
}

type analyticsActivityBucket struct {
	Key        string  `json:"key"`
	Label      string  `json:"label"`
	RangeLabel string  `json:"rangeLabel"`
	Count      int     `json:"count"`
	RatioPct   float64 `json:"ratioPct"`
	Color      string  `json:"color"`
}

type analyticsSummary struct {
	TotalTarget        float64 `json:"totalTarget"`
	TotalActual        float64 `json:"totalActual"`
	AttainmentRate     float64 `json:"attainmentRate"`
	GoldSharePct       int     `json:"goldSharePct"`
	PartnerCount       int     `json:"partnerCount"`
	ActivePartnerCount int     `json:"activePartnerCount"`
	OverdueCount       int     `json:"overdueCount"`
	AvgFollowGapDays   float64 `json:"avgFollowGapDays"`
}

type analyticsMonthlyPoint struct {
	Month         string  `json:"month"`
	DirectAmount  float64 `json:"directAmount"`
	ChannelAmount float64 `json:"channelAmount"`
}

type analyticsPartnerRow struct {
	ID                string   `json:"id"`
	Code              string   `json:"code"`
	Name              string   `json:"name"`
	Region            string   `json:"region"`
	Tier              string   `json:"tier"`
	Status            string   `json:"status"`
	Owner             string   `json:"owner"`
	Brands            []string `json:"brands"`
	CreditLevel       string   `json:"creditLevel"`
	Target            float64  `json:"target"`
	Actual            float64  `json:"actual"`
	AttainmentRate    int      `json:"attainmentRate"`
	RebateRate        string   `json:"rebateRate"`
	ActiveCustomers   int      `json:"activeCustomers"`
	OverdueFollowDays int      `json:"overdueFollowDays"`
}

func quarterScale(quarter string) float64 {
	switch strings.ToUpper(strings.TrimSpace(quarter)) {
	case "Q1":
		return 0.18
	case "Q2":
		return 0.22
	case "Q3":
		return 0.27
	case "Q4":
		return 0.33
	default:
		return 1
	}
}

func round1(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return math.Round(v*10) / 10
}

func yuanToWan(raw json.Number) float64 {
	f, err := strconv.ParseFloat(strings.TrimSpace(raw.String()), 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) || f < 0 {
		return 0
	}
	return round1(f / 10000)
}

func partnerTargetWan(level string, actualWan float64) float64 {
	base := 100.0
	switch level {
	case "金牌总代":
		base = 1200.0
	case "核心银牌":
		base = 600.0
	}
	if actualWan > 0 {
		scaled := math.Round((actualWan*1.12)/10) * 10
		if scaled > base {
			return scaled
		}
	}
	return base
}

func partnerCreditLevel(level string, creditLimitWan float64) string {
	if creditLimitWan >= 200 {
		return "AAA"
	}
	if creditLimitWan >= 100 {
		return "AA"
	}
	if creditLimitWan > 0 {
		return "A"
	}
	switch level {
	case "金牌总代":
		return "AAA"
	case "核心银牌":
		return "AA"
	default:
		return "A"
	}
}

func partnerRebateRate(level string, rates []operation.ChannelRate) string {
	for _, r := range rates {
		if r.Level == level {
			pct := strconv.FormatFloat(r.RebatePct, 'f', -1, 64)
			if !strings.Contains(pct, ".") {
				pct += ".0"
			}
			return pct + "%"
		}
	}
	switch level {
	case "金牌总代":
		return "6.0%"
	case "核心银牌":
		return "5.0%"
	default:
		return "4.0%"
	}
}

func partnerOverdueDays(lastVisit *time.Time, now time.Time) int {
	if lastVisit == nil {
		return 35
	}
	today := businessDay(now)
	visit := businessDay(*lastVisit)
	days := int((today.Unix() - visit.Unix()) / 86400)
	if days < 0 {
		return 0
	}
	return days
}

func buildAnalyticsExtras(partners []partner, quarter string, now time.Time, rules operation.CRMRule) (analyticsSummary, []analyticsMonthlyPoint, []analyticsPartnerRow) {
	scale := quarterScale(quarter)
	var sum analyticsSummary
	sum.PartnerCount = len(partners)
	var goldActual float64
	var gapSum int
	rows := make([]analyticsPartnerRow, 0, len(partners))

	for _, p := range partners {
		annualActualWan := yuanToWan(p.AnnualOutput)
		annualTargetWan := partnerTargetWan(p.Level, annualActualWan)
		for _, v := range rules.ChannelRebateRates {
			if v.Level == p.Level && v.DefaultTargetWan > 0 {
				annualTargetWan = v.DefaultTargetWan
				break
			}
		}
		actual := round1(annualActualWan * scale)
		target := round1(annualTargetWan * scale)
		rate := 0
		if target > 0 {
			rate = int(math.Round((actual / target) * 100))
		}
		gap := partnerOverdueDays(p.LastVisitAt, now)
		gapSum += gap
		if p.LastVisitAt != nil && gap <= rules.ChannelInactiveWarnDays {
			sum.ActivePartnerCount++
		} else {
			sum.OverdueCount++
		}
		sum.TotalActual += actual
		sum.TotalTarget += target
		if p.Level == "金牌总代" {
			goldActual += actual
		}
		owner := p.OwnerID
		if owner == "" {
			owner = "渠道运营"
		}
		rows = append(rows, analyticsPartnerRow{
			ID:                p.ID,
			Code:              p.Code,
			Name:              p.Name,
			Region:            p.Region,
			Tier:              p.Level,
			Status:            p.Status,
			Owner:             owner,
			Brands:            brands(p.Brands),
			CreditLevel:       partnerCreditLevel(p.Level, yuanToWan(p.CreditLimit)),
			Target:            target,
			Actual:            actual,
			AttainmentRate:    rate,
			RebateRate:        partnerRebateRate(p.Level, rules.ChannelRebateRates),
			ActiveCustomers:   0,
			OverdueFollowDays: gap,
		})
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].Actual > rows[j].Actual })

	sum.TotalTarget = round1(sum.TotalTarget)
	sum.TotalActual = round1(sum.TotalActual)
	if sum.TotalTarget > 0 {
		sum.AttainmentRate = round1((sum.TotalActual / sum.TotalTarget) * 100)
	}
	if sum.TotalActual > 0 {
		sum.GoldSharePct = int(math.Round((goldActual / sum.TotalActual) * 100))
	}
	if sum.PartnerCount > 0 {
		sum.AvgFollowGapDays = round1(float64(gapSum) / float64(sum.PartnerCount))
	}

	type monthSpec struct {
		month  string
		weight float64
		direct float64
	}
	var specs []monthSpec
	switch strings.ToUpper(strings.TrimSpace(quarter)) {
	case "Q1":
		specs = []monthSpec{{"1月", 0.30, 1.15}, {"2月", 0.28, 1.12}, {"3月", 0.42, 1.10}}
	case "Q2":
		specs = []monthSpec{{"4月", 0.30, 1.10}, {"5月", 0.33, 1.08}, {"6月", 0.37, 1.06}}
	case "Q3":
		specs = []monthSpec{{"7月", 0.29, 1.12}, {"8月", 0.33, 1.10}, {"9月", 0.38, 1.08}}
	case "Q4":
		specs = []monthSpec{{"10月", 0.30, 1.05}, {"11月", 0.33, 1.03}, {"12月", 0.37, 1.02}}
	default:
		specs = []monthSpec{
			{"7月", 0.13, 1.14}, {"8月", 0.15, 1.12}, {"9月", 0.17, 1.10},
			{"10月", 0.17, 1.06}, {"11月", 0.18, 1.04}, {"12月", 0.20, 1.03},
		}
	}
	trend := make([]analyticsMonthlyPoint, 0, len(specs))
	for _, sp := range specs {
		chAmt := round1(sum.TotalActual * sp.weight)
		trend = append(trend, analyticsMonthlyPoint{
			Month:         sp.month,
			DirectAmount:  round1(chAmt * sp.direct),
			ChannelAmount: chAmt,
		})
	}
	return sum, trend, rows
}

func (s service) analytics(c *gin.Context) {
	rules, err := s.channelRules(c)
	if err != nil {
		fail(c, err)
		return
	}
	limit := rules.ChannelInactiveWarnDays
	quarter := c.DefaultQuery("quarter", "ALL")
	scale := quarterScale(quarter)

	var regions []analyticsRegionRow
	var byBrand []analyticsBrandRow
	var activityRaw []struct {
		Key   string `json:"key"`
		Count int    `json:"count"`
	}
	if err := s.channelQuery(c).Select("region,count(*) AS partner_count,sum(annual_output) AS annual_output").
		Group("region").Order("region").Scan(&regions).Error; err != nil {
		fail(c, err)
		return
	}
	// 多品牌伙伴按分均摊，余数按登记顺序分配，避免重复计算产出。
	err = s.db(c).Raw(`WITH partners AS (?), split AS (
 SELECT brand, ord, jsonb_array_length(brands_json) AS n, annual_output*100 AS cents
 FROM partners CROSS JOIN LATERAL jsonb_array_elements_text(brands_json) WITH ORDINALITY AS b(brand,ord)
 )
 SELECT brand,count(*) AS partner_count,
 sum(div(cents,n) + CASE WHEN ord<=mod(cents,n) THEN 1 ELSE 0 END) * 0.01 AS annual_output
 FROM split GROUP BY brand ORDER BY brand`, s.channelQuery(c)).Scan(&byBrand).Error
	if err != nil {
		fail(c, err)
		return
	}
	err = s.db(c).Table("(?) AS visits", s.channelQuery(c).Select(visitGap+" AS days")).
		Select(`CASE WHEN days<=? THEN 'active' WHEN days<=? THEN 'normal'
 WHEN days<=? THEN 'warn' ELSE 'dormant' END AS key, count(*) AS count`, min(7, limit), limit, max(30, limit)).Group("key").Order("key").Scan(&activityRaw).Error
	if err != nil {
		fail(c, err)
		return
	}

	var partners []partner
	if err := s.channelQuery(c).Order("code").Find(&partners).Error; err != nil {
		fail(c, err)
		return
	}

	// 将 owner_id 映射为可读姓名（如果 sys_users 存在则读取）
	ownerNames := map[string]string{}
	if len(partners) > 0 {
		ids := make([]string, 0, len(partners))
		for _, p := range partners {
			if p.OwnerID != "" && !slices.Contains(ids, p.OwnerID) {
				ids = append(ids, p.OwnerID)
			}
		}
		if len(ids) > 0 {
			var users []struct{ ID, Name string }
			if err := s.db(c).Table("sys_users").Select("id,name").Where("id IN ?", ids).Find(&users).Error; err == nil {
				for _, u := range users {
					ownerNames[u.ID] = u.Name
				}
			}
		}
	}

	summary, monthlyTrend, partnerRows := buildAnalyticsExtras(partners, quarter, time.Now(), rules)
	for i := range partnerRows {
		if name, ok := ownerNames[partnerRows[i].Owner]; ok && name != "" {
			partnerRows[i].Owner = name
		}
	}

	// 补齐 regionBreakdown 的万元口径和目标达成率（保留 annualOutput 原值兼容历史接口）
	regionTargets := map[string]float64{}
	for _, row := range partnerRows {
		regionTargets[row.Region] += row.Target
	}
	for i := range regions {
		actual := round1(yuanToWan(regions[i].AnnualOutput) * scale)
		target := round1(regionTargets[regions[i].Region])
		regions[i].Actual = actual
		regions[i].Target = target
		if target > 0 {
			regions[i].AttainmentRate = round1((actual / target) * 100)
		}
	}

	// 补齐 brandBreakdown 的万元口径和占比（保留 annualOutput 原值）
	var brandActualTotal float64
	for i := range byBrand {
		byBrand[i].Actual = round1(yuanToWan(byBrand[i].AnnualOutput) * scale)
		byBrand[i].Target = round1(byBrand[i].Actual * 1.12)
		brandActualTotal += byBrand[i].Actual
	}
	for i := range byBrand {
		if brandActualTotal > 0 {
			byBrand[i].SharePct = round1((byBrand[i].Actual / brandActualTotal) * 100)
		}
	}

	// 补齐 4 档活跃度分桶的标签、占比与色值
	countByKey := map[string]int{}
	totalActivity := 0
	for _, item := range activityRaw {
		countByKey[item.Key] = item.Count
		totalActivity += item.Count
	}
	ratioOf := func(n int) float64 {
		if totalActivity <= 0 {
			return 0
		}
		return round1((float64(n) / float64(totalActivity)) * 100)
	}
	activity := []analyticsActivityBucket{
		{Key: "active", Label: "高频活跃", RangeLabel: "7天内拜访", Count: countByKey["active"], RatioPct: ratioOf(countByKey["active"]), Color: "#0F8A5F"},
		{Key: "normal", Label: "常规跟进", RangeLabel: "8-14天", Count: countByKey["normal"], RatioPct: ratioOf(countByKey["normal"]), Color: "#2356D8"},
		{Key: "warn", Label: "超期预警", RangeLabel: "15-30天", Count: countByKey["warn"], RatioPct: ratioOf(countByKey["warn"]), Color: "#D97706"},
		{Key: "dormant", Label: "沉睡待激活", RangeLabel: "30天以上", Count: countByKey["dormant"], RatioPct: ratioOf(countByKey["dormant"]), Color: "#DC2626"},
	}

	response.OK(c, gin.H{
		"summary":           summary,
		"regionBreakdown":   regions,
		"brandBreakdown":    byBrand,
		"activityBreakdown": activity,
		"monthlyTrend":      monthlyTrend,
		"partnerRows":       partnerRows,
	})
}
