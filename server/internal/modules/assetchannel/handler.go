package assetchannel

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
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
	status := c.Query("warrantyStatus")
	if status != "" && status != "active" && status != "expiring90" && status != "expired" {
		response.BadRequest(c, "维保状态有误")
		return
	}
	q := s.assets(s.db(c), shared.CurrentUser(c))
	if keyword := strings.TrimSpace(c.Query("keyword")); keyword != "" {
		q = q.Where("strpos(lower(concat_ws(' ', customer_name,customer_id,sn_code,gateway_id,product_model,contract_no)),lower(?)) > 0", keyword)
	}
	if name := c.Query("customerName"); name != "" {
		q = q.Where("customer_name = ?", name)
	}
	var assets []Asset
	if err := q.Order("customer_name, customer_id, service_end, id").Find(&assets).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, groupAssets(assets, businessDay(time.Now()), c.DefaultQuery("vendorBrand", c.Query("brand")), status))
}

func (s service) lookup(c *gin.Context) {
	key := strings.TrimSpace(c.Query("q"))
	if key == "" {
		response.BadRequest(c, "请填写 SN 码或网关 ID")
		return
	}
	var rows []Asset
	err := s.assets(s.db(c), shared.CurrentUser(c)).Where("(sn_code = ? OR gateway_id = ?)", key, key).Limit(2).Find(&rows).Error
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
	response.OK(c, warranty(rows[0], businessDay(time.Now())))
}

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
		var phone *string
		switch v := row.(type) {
		case *partner:
			phone = &v.ContactPhone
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
			if err := s.bindCustomer(tx, u, a); err != nil {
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
	if s.save(c, "asset", &a, &a.Record) {
		response.OK(c, warranty(a, businessDay(time.Now())))
	}
}

func (s service) partnerView(u *shared.AuthUser, p partner) partner {
	p.ContactPhone = s.deps.Perm.MaskPhone(u, p.ContactPhone)
	return p
}

func (s service) savePartner(c *gin.Context) {
	p := partner{Status: "合作中", CreditLimit: "0", AnnualOutput: "0"}
	if s.save(c, "channel", &p, &p.Record) {
		response.OK(c, s.partnerView(shared.CurrentUser(c), p))
	}
}

func (s service) channelQuery(c *gin.Context) *gorm.DB {
	q := s.query(c).Model(&partner{})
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
		q = q.Where("(last_visit_at IS NULL OR " + visitGap + " > 14)")
	}
	return q
}

func (s service) channels(c *gin.Context) ([]partner, error) {
	var rows []partner
	if err := s.channelQuery(c).Order("code").Find(&rows).Error; err != nil {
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
		for i, v := range fields {
			if trimmed := strings.TrimSpace(v); trimmed != "" && strings.ContainsAny(trimmed[:1], "=+-@") {
				fields[i] = "'" + v
			}
		}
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

func (s service) suppliers(c *gin.Context) {
	q := s.query(c)
	if v := c.Query("keyword"); v != "" {
		q = q.Where("strpos(lower(concat_ws(' ',code,name,brand_lines)),lower(?)) > 0", v)
	}
	if v := c.Query("tier"); v != "" {
		q = q.Where("tier = ?", v)
	}
	if v := c.Query("status"); v != "" {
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
	if v := normalizeBrand(c.DefaultQuery("vendorBrand", c.Query("brand"))); v != "" {
		q = q.Where("vendor_brand = ?", v)
	}
	if v := c.Query("status"); v != "" {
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
	v := product{Status: "在售", Unit: "台", WarrantyMonths: 12, ListPrice: "0"}
	if s.save(c, "product", &v, &v.Record) {
		response.OK(c, v)
	}
}

const visitGap = "(now() AT TIME ZONE 'Asia/Shanghai')::date - (last_visit_at AT TIME ZONE 'Asia/Shanghai')::date"

func (s service) analytics(c *gin.Context) {
	var regions []struct {
		Region       string      `json:"region"`
		PartnerCount int         `json:"partnerCount"`
		AnnualOutput json.Number `json:"annualOutput"`
	}
	var byBrand []struct {
		Brand        string      `json:"brand"`
		PartnerCount int         `json:"partnerCount"`
		AnnualOutput json.Number `json:"annualOutput"`
	}
	var activity []struct {
		Key   string `json:"key"`
		Count int    `json:"count"`
	}
	if err := s.channelQuery(c).Select("region,count(*) AS partner_count,sum(annual_output) AS annual_output").
		Group("region").Order("region").Scan(&regions).Error; err != nil {
		fail(c, err)
		return
	}
	// 多品牌伙伴按分均摊，余数按登记顺序分配，避免重复计算产出。
	err := s.db(c).Raw(`WITH partners AS (?), split AS (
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
		Select(`CASE WHEN days<=7 THEN 'active' WHEN days<=14 THEN 'normal'
 WHEN days<=30 THEN 'warn' ELSE 'dormant' END AS key, count(*) AS count`).Group("key").Order("key").Scan(&activity).Error
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{"regionBreakdown": regions, "brandBreakdown": byBrand, "activityBreakdown": activity})
}
