package hrai

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var casePhone = regexp.MustCompile(`(?:\+?86[ -]?)?1[3-9](?:[ -]?[0-9]){9}|0[0-9]{2,3}-?[0-9]{7,8}`)
var caseCost = regexp.MustCompile(`(?i)(?:底价|采购价|进货价|成本|进价|拿货价|毛利|折扣|cost[_ ]?price|unit[_ ]?cost|purchase[_ ]?price|floor[_ ]?price)[^。；;\n]*`)

func sanitizeCase(s, customer string) string {
	if customer != "" {
		s = strings.ReplaceAll(s, customer, "某客户")
	}
	return strings.TrimSpace(caseCost.ReplaceAllString(casePhone.ReplaceAllString(redact(s), "[电话已隐去]"), "[价格已隐去]"))
}

// 仅接收可复用的配置字段，不透传原始报价、折扣、序列号或备注。
type caseItem struct {
	Brand       string `json:"brand"`
	ProductName string `json:"productName"`
	Model       string `json:"model"`
	Spec        string `json:"spec"`
	Unit        string `json:"unit"`
	Qty         int    `json:"qty"`
}

func caseBOM(items []caseItem, customer string) []gin.H {
	bom := make([]gin.H, 0, len(items))
	for _, i := range items {
		if i.Qty <= 0 {
			continue
		}
		bom = append(bom, gin.H{"id": uuid.NewString(), "brand": sanitizeCase(i.Brand, customer), "productName": sanitizeCase(i.ProductName, customer), "model": sanitizeCase(i.Model, customer), "spec": sanitizeCase(i.Spec, customer), "unit": sanitizeCase(i.Unit, customer), "qty": i.Qty, "invoiceName": "", "taxRate": 0, "unitPrice": 0, "isStrategic": false})
	}
	return bom
}

const projectCase = "won_project_case"
const ticketCase = "ticket_troubleshooting"

func caseKind(scene string) string {
	switch scene {
	case "", "project", projectCase:
		return projectCase
	case "ticket", ticketCase:
		return ticketCase
	}
	return ""
}
func (m module) caseSources(c *gin.Context, kind string) *gorm.DB {
	if kind == projectCase {
		q := m.visibleBusiness(c, "sal_projects", "sales.projects").Where("stage='4-1'")
		if shared.CurrentUser(c).TenantID != "" {
			q = q.Where("tenant_id=?", shared.TenantOf(c))
		}
		return q
	}
	q := m.db(c).Table("srv_tickets_400").Where("status='已关闭'")
	if m.Perm == nil || !m.Features.IsEnabled(c.Request.Context(), "consign.ticket400") || !m.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), "consign.ticket400", "view") {
		return q.Where("false")
	}
	customers := m.visibleBusiness(c, "crm_customers", "basics.customer").Select("id")
	if shared.CurrentUser(c).TenantID != "" {
		q = q.Where("tenant_id=?", shared.TenantOf(c))
		customers = customers.Where("tenant_id=?", shared.TenantOf(c))
	}
	return q.Where("customer_id IN (?)", customers)
}
func (m module) editableCase(c *gin.Context, kind, id string) *gorm.DB {
	q := m.caseSources(c, kind).Where("id=?", id)
	u := shared.CurrentUser(c)
	if u.IsAdmin {
		return q
	}
	if kind == ticketCase {
		return q.Where("assignee_id=?", u.ID)
	}
	return q.Where("(owner_id=? OR pre_sales_owner_id=? OR delivery_owner_id=?)", u.ID, u.ID, u.ID)
}
func (m module) caseEmbedding(ctx context.Context, text string) string {
	client := localVectorClient()
	defer client.CloseIdleConnections()
	return m.requestEmbedding(ctx, text, localEmbeddingURL, localEmbeddingModel, client)
}
func hasVector(db *gorm.DB) bool {
	var found bool
	return db.Raw(`SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('ai_knowledge_chunks') AND attname='embedding' AND NOT attisdropped)`).Row().Scan(&found) == nil && found
}

func (m module) ingestCase(c *gin.Context) {
	var in struct {
		Scene, SourceType, SourceBizID, ProjectID, TicketID, CustomerIndustry, Industry, Brand, VendorBrand string
		Summary                                                                                             string     `binding:"max=12000"`
		Items                                                                                               []caseItem `binding:"max=500"`
	}
	if c.ShouldBindJSON(&in) != nil {
		result(c, nil, errInvalid)
		return
	}
	if in.Scene == "" {
		in.Scene = in.SourceType
	}
	if in.Scene == "" && in.TicketID != "" {
		in.Scene = "ticket"
	}
	kind := caseKind(in.Scene)
	id := in.SourceBizID
	if id == "" {
		id = in.ProjectID
		if kind == ticketCase {
			id = in.TicketID
		}
	}
	if kind == "" || id == "" {
		result(c, nil, errInvalid)
		return
	}
	db := m.db(c)
	var src struct{ CustomerName, Industry, Brand, Summary string }
	q := m.editableCase(c, kind, id)
	suffix := "赢单方案"
	if kind == projectCase {
		q = q.Select(`customer_name,(SELECT industry FROM crm_customers WHERE id=sal_projects.customer_id) AS industry,vendor_brands_json->>0 AS brand,strategy_plan AS summary`)
	} else {
		suffix = "排障案例"
		q = q.Select(`customer_name,(SELECT industry FROM crm_customers WHERE id=srv_tickets_400.customer_id) AS industry,vendor_brand AS brand,description AS summary`)
	}
	if err := q.Take(&src).Error; err != nil {
		result(c, nil, err)
		return
	}
	if kind == projectCase && len(in.Items) == 0 {
		if err := db.Table("sal_project_products").Select("vendor_brand AS brand,product_name,product_model AS model,spec,unit,quantity AS qty").Where("project_id=?", id).Order("line_no,id").Find(&in.Items).Error; err != nil {
			result(c, nil, err)
			return
		}
	}
	choose := func(values ...string) string {
		for _, v := range values {
			if s := sanitizeCase(v, src.CustomerName); s != "" {
				return s
			}
		}
		return ""
	}
	industry := choose(src.Industry, in.Industry, in.CustomerIndustry, "综合行业")
	brand := choose(src.Brand, in.Brand, in.VendorBrand)
	summary := choose(in.Summary, src.Summary)
	if summary == "" {
		response.BadRequest(c, "请填写案例摘要")
		return
	}
	title := "某" + industry + "客户 " + brand + suffix
	vector := m.caseEmbedding(c.Request.Context(), title+" "+summary)
	col, cast := "embedding_json", "jsonb"
	if hasVector(db) {
		col, cast = "embedding", "vector"
	}
	var saved string
	// 在写入时再次确认来源仍可见且已结案。
	err := db.Raw(`INSERT INTO ai_knowledge_chunks(id,source_type,source_biz_id,title,industry,vendor_brand,sanitized_summary,bom_template_json,visibility_scope,`+col+`)
 SELECT ?,?,?,?,?,?,?,?::jsonb,'source',nullif(?,'')::`+cast+` FROM (?) AS src
 ON CONFLICT(source_type,source_biz_id) DO UPDATE SET title=excluded.title,industry=excluded.industry,vendor_brand=excluded.vendor_brand,
 sanitized_summary=excluded.sanitized_summary,bom_template_json=excluded.bom_template_json,`+col+`=excluded.`+col+` RETURNING id`,
		uuid.NewString(), kind, id, title, industry, brand, summary, asJSON(caseBOM(in.Items, src.CustomerName)), vector, m.editableCase(c, kind, id).Select("id")).Scan(&saved).Error
	if err == nil && saved == "" {
		err = gorm.ErrRecordNotFound
	}
	result(c, gin.H{"id": saved, "desensitizedTitle": title}, err)
}

type caseQuery struct {
	Scene, SourceType, Industry, Brand, Query, ProjectID string
	Limit                                                int `binding:"min=0,max=20"`
}

func (m module) recommendCases(c *gin.Context) {
	var in caseQuery
	if c.Request.Method == "GET" {
		in.Query, in.Scene, in.ProjectID = c.Query("q"), c.Query("scene"), c.Query("projectId")
	} else if c.ShouldBindJSON(&in) != nil {
		result(c, nil, errInvalid)
		return
	}
	if in.Scene == "" {
		in.Scene = in.SourceType
	}
	kind := caseKind(in.Scene)
	if kind == "" {
		result(c, nil, errInvalid)
		return
	}
	if in.Limit == 0 {
		in.Limit = 3
	}
	words := strings.Fields(sanitizeCase(in.Industry+" "+in.Brand+" "+in.Query, ""))
	if len(words) == 0 {
		response.OK(c, []gin.H{})
		return
	}
	if len(words) > 16 {
		words = words[:16]
	}
	db := m.db(c)
	vector := ""
	if hasVector(db) {
		vector = m.caseEmbedding(c.Request.Context(), strings.Join(words, " "))
	}
	rows, err := m.findCases(c, in, kind, words, vector)
	if err != nil && vector != "" {
		rows, err = m.findCases(c, in, kind, words, "")
	}
	result(c, rows, err)
}

func (m module) findCases(c *gin.Context, in caseQuery, kind string, words []string, vector string) ([]gin.H, error) {
	base := m.db(c).Table("ai_knowledge_chunks").Where("source_type=? AND visibility_scope='source' AND source_biz_id IN (?)", kind, m.caseSources(c, kind).Select("id"))
	if shared.CurrentUser(c).TenantID != "" {
		base = base.Where("tenant_id=?", shared.TenantOf(c))
	}
	if in.ProjectID != "" && kind == projectCase {
		base = base.Where("source_biz_id<>?", in.ProjectID)
	}
	score := `(SELECT count(*)*100.0/jsonb_array_length(?::jsonb) FROM jsonb_array_elements_text(?::jsonb) w
 WHERE strpos(lower(concat_ws(' ',title,industry,vendor_brand,sanitized_summary)),lower(w))>0)`
	args := []any{asJSON(words), asJSON(words)}
	if vector != "" {
		score = "CASE WHEN embedding IS NULL THEN " + score + " ELSE greatest(0,1-(embedding <=> ?::vector))*100 END"
		args = append(args, vector)
	}
	rows := []gin.H{}
	ranked := base.Select("id,title,industry,vendor_brand AS brand,sanitized_summary AS summary,bom_template_json AS reference_items,0 AS amount_wan,'[]'::jsonb AS win_key_points,round(("+score+")::numeric,1) AS similarity_pct", args...)
	var raw []string
	err := m.db(c).Table("(?) AS ranked", ranked).Select("to_jsonb(ranked)::text").Where("similarity_pct>0").Order("similarity_pct DESC,id").Limit(in.Limit).Find(&raw).Error
	for _, s := range raw {
		var row gin.H
		if e := json.Unmarshal([]byte(s), &row); e != nil {
			return nil, e
		}
		item := gin.H{}
		for k, v := range row {
			item[camel(k)] = v
		}
		rows = append(rows, item)
	}
	return rows, err
}
