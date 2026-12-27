package sales

import (
	"bytes"
	"encoding/json"
	"errors"
	"html/template"
	"net/http"
	"regexp"

	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (s service) registerNextgenRoutes(projects *gin.RouterGroup, access func(string, string) gin.HandlerFunc) {
	view := access("sales.projects", "view")
	projects.GET("/truthfulness-audit", view, s.truthfulnessAudit)
	projects.POST("/:id/coach-review", access("sales.projects", "update"), s.coachReview)
	projects.POST("/:id/rfp-analyze", view, s.analyzeRFP)
	projects.GET("/:id/rfp-reviews/latest", view, s.readRFP)
	projects.PUT("/:id/rfp-reviews/:reviewId", view, s.saveRFP)
	projects.GET("/:id/rfp-reviews/:reviewId/export", view, s.readRFP)
}

// 061 并行接入前兼容旧登录对象。只读取服务端认证用户，绝不从请求参数取租户。
func salesTenant(u *shared.AuthUser) string {
	var identity struct {
		TenantID string `json:"tenantId"`
	}
	data, _ := json.Marshal(u)
	_ = json.Unmarshal(data, &identity)
	return first(identity.TenantID, "default")
}

const projectTenant = "COALESCE(to_jsonb(sal_projects)->>'tenant_id','default')=?"

type rfpReview struct {
	ID                 string         `json:"id"`
	TenantID           string         `json:"-"`
	ProjectID          string         `json:"projectId"`
	FileName           string         `json:"fileName"`
	FileKey            string         `json:"-"`
	AnalysisMode       string         `json:"analysisMode"`
	TendencyBrand      string         `json:"tendencyBrand"`
	TendencyConfidence int            `json:"tendencyConfidence"`
	TendencyReason     string         `json:"tendencyReason"`
	DisqualifyRisks    []rfpRisk      `json:"disqualifyRisks" gorm:"column:disqualify_risks_json;serializer:json;type:jsonb"`
	CertMatches        []certMatch    `json:"certMatches" gorm:"column:cert_matches_json;serializer:json;type:jsonb"`
	DeviationRows      []deviationRow `json:"deviationRows" gorm:"column:deviation_rows_json;serializer:json;type:jsonb"`
	ConfirmedBy        string         `json:"confirmedBy"`
	ConfirmedAt        *time.Time     `json:"confirmedAt"`
	CreatedBy          string         `json:"-"`
	CreatedAt          time.Time      `json:"createdAt"`
	UpdatedAt          time.Time      `json:"-"`
}

func (rfpReview) TableName() string { return "sal_project_rfp_reviews" }

func (s service) rfpProject(c *gin.Context, db *gorm.DB, lock bool) (project, error) {
	u := shared.CurrentUser(c)
	q := s.projects(db, u).Where(projectTenant, salesTenant(u)).Where("id=?", c.Param("id"))
	if lock {
		q = q.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	var p project
	if err := q.Select("id,name,pre_sales_owner_id,vendor_brands_json").Take(&p).Error; err != nil {
		return p, err
	}
	if c.Request.Method != http.MethodGet && u.ID != p.PreSalesOwnerID && !s.deps.Perm.HasAction(c.Request.Context(), u, "sales.projects", "update") {
		return p, gorm.ErrRecordNotFound
	}
	return p, nil
}

func (s service) analyzeRFP(c *gin.Context) {
	db, u := s.db(c), shared.CurrentUser(c)
	p, err := s.rfpProject(c, db, false)
	if failed(c, err) {
		return
	}
	var src rfpSource
	defer src.close()
	if failed(c, src.read(c)) {
		return
	}
	r := rfpReview{ID: uuid.NewString(), TenantID: salesTenant(u), ProjectID: p.ID, FileName: src.name, AnalysisMode: "rule", CreatedBy: u.ID,
		DisqualifyRisks: []rfpRisk{}, CertMatches: []certMatch{}, DeviationRows: []deviationRow{}}
	if failed(c, s.analyzeRequirements(db, p, src.text, &r)) || failed(c, s.archiveRFP(c, &src, &r)) {
		return
	}
	err = db.Transaction(func(tx *gorm.DB) error {
		if _, err := s.rfpProject(c, tx, true); err != nil {
			return err
		}
		return tx.Create(&r).Error
	})
	if !failed(c, err) {
		s.maskReview(c, &r)
		s.saved(c, "rfp.analyze", r.ID, r)
	}
}

func reviewScope(c *gin.Context, db *gorm.DB) *gorm.DB {
	return db.Where("tenant_id=? AND project_id=?", salesTenant(shared.CurrentUser(c)), c.Param("id"))
}

func (s service) readRFP(c *gin.Context) {
	db := s.db(c)
	p, err := s.rfpProject(c, db, false)
	if failed(c, err) {
		return
	}
	var r rfpReview
	q := reviewScope(c, db)
	id := c.Param("reviewId")
	if id != "" {
		u, ctx := shared.CurrentUser(c), c.Request.Context()
		if !s.deps.Perm.HasAction(ctx, u, "data", "download") && !s.deps.Perm.HasAction(ctx, u, "sales.projects", "export") {
			response.Forbidden(c, "无权下载偏离表")
			return
		}
		q = q.Where("id=?", id)
	}
	err = q.Order("created_at DESC,id DESC").Take(&r).Error
	if id == "" && errors.Is(err, gorm.ErrRecordNotFound) {
		response.OK(c, nil)
		return
	}
	if failed(c, err) {
		return
	}
	s.maskReview(c, &r)
	if id == "" {
		response.OK(c, r)
		return
	}
	var buf bytes.Buffer
	if failed(c, deviationHTML.Execute(&buf, gin.H{"Project": s.rfpMask(shared.CurrentUser(c))(p.Name), "Review": r})) {
		return
	}
	c.Header("Content-Disposition", `attachment; filename="rfp-deviation-`+r.ID+`.html"`)
	c.Data(200, "text/html; charset=utf-8", buf.Bytes())
}

func (s service) saveRFP(c *gin.Context) {
	db, u := s.db(c), shared.CurrentUser(c)
	if _, err := s.rfpProject(c, db, false); failed(c, err) {
		return
	}
	var in struct {
		DeviationRows              []deviationRow
		DisqualifyRisks            []rfpRisk
		SyncToAuthLetters, Confirm bool
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8<<20)
	if c.ShouldBindJSON(&in) != nil || in.DeviationRows == nil {
		failed(c, invalid("请检查偏离表"))
		return
	}
	for i, row := range in.DeviationRows {
		if row.Deviation != "无偏离" && row.Deviation != "正偏离" && row.Deviation != "负偏离" {
			failed(c, invalid("请选择偏离类型"))
			return
		}
		in.DeviationRows[i].Seq = i + 1
	}
	var r rfpReview
	err := db.Transaction(func(tx *gorm.DB) error {
		p, err := s.rfpProject(c, tx, true)
		if err != nil {
			return err
		}
		if err := reviewScope(c, tx).Where("id=?", c.Param("reviewId")).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&r).Error; err != nil {
			return err
		}
		// 表单会原样回传脱敏值，未编辑的字段应保留原文。
		mask := s.rfpMask(u)
		restore := func(edit *string, original string) {
			if *edit == mask(original) {
				*edit = original
			}
		}
		for i := range in.DeviationRows {
			if i >= len(r.DeviationRows) {
				break
			}
			row, old := &in.DeviationRows[i], r.DeviationRows[i]
			restore(&row.TenderSpec, old.TenderSpec)
			restore(&row.Section, old.Section)
			restore(&row.OurModel, old.OurModel)
			restore(&row.OurSpec, old.OurSpec)
			restore(&row.Remark, old.Remark)
		}
		for i := range in.DisqualifyRisks {
			if i >= len(r.DisqualifyRisks) {
				break
			}
			item, old := &in.DisqualifyRisks[i], r.DisqualifyRisks[i]
			restore(&item.Requirement, old.Requirement)
			restore(&item.Advice, old.Advice)
			restore(&item.ClauseNo, old.ClauseNo)
		}
		r.DeviationRows = in.DeviationRows
		if in.DisqualifyRisks != nil {
			r.DisqualifyRisks = in.DisqualifyRisks
		}
		if in.SyncToAuthLetters {
			if err := syncLetters(tx, p, &r); err != nil {
				return err
			}
		}
		r.ConfirmedAt, r.ConfirmedBy = nil, ""
		if in.Confirm {
			now := time.Now()
			r.ConfirmedBy, r.ConfirmedAt = u.ID, &now
		}
		return reviewScope(c, tx).Model(&r).Select("DeviationRows", "DisqualifyRisks", "ConfirmedBy", "ConfirmedAt", "UpdatedAt").Updates(&r).Error
	})
	if !failed(c, err) {
		s.maskReview(c, &r)
		s.saved(c, "rfp.save", r.ID, r)
	}
}

var phoneInRFP = regexp.MustCompile(`1[3-9][0-9]{9}`)
var amountInRFP = regexp.MustCompile(`[￥¥]\s*[0-9,.]+|[0-9][0-9,.]*\s*[万亿]?元`)

func (s service) rfpMask(u *shared.AuthUser) func(string) string {
	_, unmask := s.deps.Perm.MaskAmount(u, 0).(float64)
	return func(v string) string {
		if !unmask {
			v = amountInRFP.ReplaceAllString(v, "***")
		}
		return phoneInRFP.ReplaceAllStringFunc(v, func(phone string) string { return s.deps.Perm.MaskPhone(u, phone) })
	}
}

// 关闭人事后历史报告也不再返回人员信息。正文和导出使用同一份脱敏结果。
func (s service) maskReview(c *gin.Context, r *rfpReview) {
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	if !s.deps.Features.IsEnabled(ctx, "hr.core") {
		r.CertMatches = []certMatch{}
	}
	mask := s.rfpMask(u)
	r.FileName = mask(r.FileName)
	for i := range r.DisqualifyRisks {
		x := &r.DisqualifyRisks[i]
		x.Requirement, x.Advice, x.ClauseNo = mask(x.Requirement), mask(x.Advice), mask(x.ClauseNo)
	}
	for i := range r.DeviationRows {
		x := &r.DeviationRows[i]
		x.Section, x.TenderSpec, x.OurModel, x.OurSpec, x.Remark = mask(x.Section), mask(x.TenderSpec), mask(x.OurModel), mask(x.OurSpec), mask(x.Remark)
	}
}

var deviationHTML = template.Must(template.New("deviation").Parse(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>技术规格点对点响应与偏离表</title><style>
@page{size:A4 landscape;margin:12mm}body{font:14px/1.6 sans-serif;color:#0f172a}
h2{text-align:center}table{width:100%;border-collapse:collapse;table-layout:fixed}
th,td{border:1px solid #cbd5e1;padding:6px;white-space:pre-wrap;overflow-wrap:anywhere;vertical-align:top}
th{background:#f3f6fa}tr{break-inside:avoid}thead{display:table-header-group}
</style><h2>技术规格点对点响应与偏离表</h2><p>{{.Project}} · {{.Review.FileName}} · {{if .Review.ConfirmedAt}}已确认{{else}}草稿{{end}}</p>
<table><colgroup><col style="width:5%"><col style="width:10%"><col style="width:24%"><col style="width:13%"><col style="width:21%"><col style="width:9%"><col></colgroup>
<thead><tr><th>序号</th><th>条款</th><th>招标要求</th><th>响应型号</th><th>响应规格</th><th>偏离</th><th>说明</th></tr></thead>
<tbody>{{range .Review.DeviationRows}}<tr><td>{{.Seq}}</td><td>{{.Section}}</td><td>{{.TenderSpec}}</td><td>{{.OurModel}}</td><td>{{.OurSpec}}</td><td>{{.Deviation}}</td><td>{{.Remark}}</td></tr>{{end}}</tbody></table></html>`))
