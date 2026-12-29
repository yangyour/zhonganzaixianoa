package sales

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"

	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (s service) db(c *gin.Context) *gorm.DB { return s.deps.DB.WithContext(c.Request.Context()) }

func failed(c *gin.Context, err error) bool {
	if err == nil {
		return false
	}
	var input invalid
	switch {
	case errors.As(err, &input):
		response.BadRequest(c, input.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在或无权访问")
	case errors.Is(err, errClaimed), errors.Is(err, errConverted):
		response.Fail(c, http.StatusConflict, 40901, err.Error())
	default:
		_ = c.Error(err)
		response.ServerError(c, "操作失败，请稍后重试")
	}
	return true
}

func (s service) saved(c *gin.Context, action, id string, data any) {
	if s.deps.Audit != nil {
		s.deps.Audit.Record(c.Request.Context(), shared.CurrentUser(c), "sales", action, id, map[string]any{"path": c.FullPath()}, c.ClientIP())
	}
	response.OK(c, data)
}

func (s service) listLeads(c *gin.Context) {
	var q struct {
		Pool    string `form:"pool"`
		Tab     string `form:"tab"`
		Keyword string `form:"keyword"`
		Source  string `form:"source"`
		Status  string `form:"status"`
		Page    int    `form:"page,default=1" binding:"min=1,max=1000000"`
		Size    int    `form:"pageSize,default=20" binding:"min=1,max=200"`
	}
	if c.ShouldBindQuery(&q) != nil {
		response.BadRequest(c, "分页参数不正确")
		return
	}
	db := s.db(c).Model(&lead{})
	switch first(q.Pool, q.Tab, "public") {
	case "public", "pool":
		db = db.Where("status='公海待认领' AND (owner_id IS NULL OR owner_id='')")
	case "mine":
		db = db.Where("owner_id=?", shared.CurrentUser(c).ID)
	default:
		response.BadRequest(c, "请选择公海或我的线索")
		return
	}
	if q.Status != "" && q.Status != "全部" {
		db = db.Where("status=?", q.Status)
	}
	if q.Source != "" && q.Source != "全部" {
		db = db.Where("source=?", q.Source)
	}
	if v := strings.TrimSpace(q.Keyword); v != "" {
		like := "%" + v + "%"
		db = db.Where("(title ILIKE ? OR customer_name ILIKE ? OR lead_no ILIKE ?)", like, like, like)
	}
	var total int64
	if failed(c, db.Count(&total).Error) {
		return
	}
	var rows []lead
	// Public leads do not expose follow-up notes left by a previous owner.
	if first(q.Pool, q.Tab) == "mine" {
		db = db.Preload("Comments", func(tx *gorm.DB) *gorm.DB { return tx.Order("created_at,id") })
	}
	rules, err := operation.ReadCRM(s.db(c))
	if failed(c, err) {
		return
	}
	err = db.Select(`sal_leads.*,status='跟进中' AND
 (now() AT TIME ZONE 'Asia/Shanghai')::date-(greatest(updated_at,
 (SELECT max(created_at) FROM sal_lead_comments WHERE lead_id=sal_leads.id)) AT TIME ZONE 'Asia/Shanghai')::date >= ? AS recycle_overdue, (SELECT p.project_no FROM sal_projects p
        WHERE p.id=sal_leads.converted_project_id) AS converted_project_code`, rules.LeadRecycleDays).
		Order("updated_at DESC,id").Limit(q.Size).Offset((q.Page - 1) * q.Size).Find(&rows).Error
	if !failed(c, err) {
		response.OKPage(c, rows, q.Page, q.Size, total)
	}
}

func (s service) addLead(c *gin.Context) {
	var in struct {
		Title           string `json:"title"`
		CustomerID      string `json:"customerId"`
		CustomerName    string `json:"customerName"`
		Customer        string `json:"customer"`
		Source          string `json:"source"`
		VendorBrand     string `json:"vendorBrand"`
		EstimatedAmount money  `json:"estimatedAmount"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查线索信息和金额")
		return
	}
	id := uuid.NewString()
	l := lead{
		ID: id, LeadNo: number("LD", id), Title: first(in.Title, in.Customer),
		CustomerID: in.CustomerID, CustomerName: first(in.CustomerName, in.Customer),
		Source: first(in.Source), VendorBrand: first(in.VendorBrand),
		EstimatedAmount: in.EstimatedAmount, Status: "公海待认领",
	}
	if l.Title == "" || l.CustomerName == "" || l.Source == "" {
		response.BadRequest(c, "请填写线索标题、客户和来源")
		return
	}
	if l.CustomerID != "" {
		p := project{CustomerID: l.CustomerID}
		if failed(c, s.bindProjectCustomer(s.db(c), shared.CurrentUser(c), &p)) {
			return
		}
		l.CustomerName = p.CustomerName
	}
	if !failed(c, s.db(c).Create(&l).Error) {
		s.saved(c, "lead.create", id, l)
	}
}

func (s service) claimLead(c *gin.Context) {
	l, err := claim(s.db(c), c.Param("id"), shared.CurrentUser(c))
	if !failed(c, err) {
		s.saved(c, "lead.claim", l.ID, l)
	}
}

func (s service) returnLead(c *gin.Context) {
	u := shared.CurrentUser(c)
	var l lead
	result := s.db(c).Raw(`UPDATE sal_leads SET owner_id=NULL,owner_name='',dept_id='',status='公海待认领',updated_at=now()
        WHERE id=? AND owner_id=? AND status='跟进中' AND converted_project_id IS NULL RETURNING *`, c.Param("id"), u.ID).Scan(&l)
	if failed(c, result.Error) {
		return
	}
	if result.RowsAffected != 1 {
		response.Forbidden(c, "只能退回本人跟进中的线索")
		return
	}
	s.saved(c, "lead.return", l.ID, l)
}

func (s service) addComment(c *gin.Context) {
	var in struct {
		Content string `json:"content"`
	}
	if c.ShouldBindJSON(&in) != nil || first(in.Content) == "" {
		response.BadRequest(c, "请填写跟进内容")
		return
	}
	u := shared.CurrentUser(c)
	note := comment{ID: uuid.NewString(), LeadID: c.Param("id"), Content: first(in.Content), AuthorID: u.ID, AuthorName: u.Name}
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		if _, err := lockLead(tx, note.LeadID, u.ID); err != nil {
			return err
		}
		if err := tx.Create(&note).Error; err != nil {
			return err
		}
		return tx.Model(&lead{}).Where("id=?", note.LeadID).Update("updated_at", note.CreatedAt).Error
	})
	if !failed(c, err) {
		s.saved(c, "lead.comment", note.LeadID, note)
	}
}

func (s service) addProject(c *gin.Context) {
	var in projectInput
	leadID := c.Param("id")
	if err := c.ShouldBindJSON(&in); err != nil && !(leadID != "" && errors.Is(err, io.EOF)) {
		response.BadRequest(c, "请检查项目信息和设备单价")
		return
	}
	p, err := s.createProject(s.db(c), shared.CurrentUser(c), in, leadID)
	if failed(c, err) {
		return
	}
	p.maskChannels(c)
	p.describe(time.Now(), stageLimits{14, 30})
	if leadID != "" {
		s.saved(c, "lead.convert", leadID, gin.H{"leadId": leadID, "projectId": p.ID, "projectCode": p.ProjectNo, "projectName": p.Name, "customerName": p.CustomerName, "expectedAmount": p.ExpectedAmount, "project": p})
		return
	}
	s.saved(c, "project.create", p.ID, p)
}

func (s service) quickStrategy(c *gin.Context) {
	var patch strategyPatch
	if c.ShouldBindJSON(&patch) != nil {
		response.BadRequest(c, "请检查更新内容")
		return
	}
	limits, err := readLimits(s.db(c))
	if failed(c, err) {
		return
	}
	p, err := s.updateStrategy(s.db(c), shared.CurrentUser(c), c.Param("id"), patch)
	if !failed(c, err) {
		p.maskChannels(c)
		p.describe(time.Now(), limits)
		s.saved(c, "project.strategy", p.ID, p)
	}
}

func (s service) query(c *gin.Context, now time.Time, includePaused bool) (*gorm.DB, stageLimits, error) {
	db := s.db(c)
	limits, err := readLimits(db)
	if err != nil {
		return nil, limits, err
	}
	q, err := filtered(s.projects(db, shared.CurrentUser(c)), c.Request.URL.Query(), now, limits, includePaused)
	return q, limits, err
}

func (s service) getFunnel(c *gin.Context) {
	db, _, err := s.query(c, time.Now(), false)
	if failed(c, err) {
		return
	}
	rows, err := funnel(db)
	if failed(c, err) {
		return
	}
	var total Metric
	var weighted money
	for _, row := range rows {
		total.Amount += row.Amount
		total.Count += row.Count
		weighted += row.WeightedAmount
	}
	response.OK(c, gin.H{"stages": rows, "totalCount": total.Count, "totalAmount": total.Amount, "totalWeightedAmount": weighted})
}

// 目标模块尚未启用或未下达目标时，达成率为空。
func (s service) target(c *gin.Context, year int) (money, error) {
	if !s.deps.Features.IsEnabled(c.Request.Context(), "target.management") {
		return 0, nil
	}
	db := s.db(c)
	var exists bool
	if err := db.Raw("SELECT to_regclass('tgt_sales_targets') IS NOT NULL").Scan(&exists).Error; err != nil || !exists {
		return 0, err
	}
	owners := s.projects(db, shared.CurrentUser(c)).Distinct("owner_id")
	for key, column := range map[string]string{"deptId": "dept_id", "dept": "dept_name", "ownerId": "owner_id", "owner": "owner_name"} {
		if v := first(c.Query(key)); v != "" && v != "全部" {
			owners = owners.Where(column+"=?", v)
		}
	}
	var result struct{ Amount money }
	err := db.Table("tgt_sales_targets").Where("year=? AND owner_id IN (?)", year, owners).
		Select("coalesce(sum(coalesce(product_target_wan,0)+coalesce(renew_target_wan,0)),0)*10000 AS amount").Scan(&result).Error
	return result.Amount, err
}

func (s service) board(c *gin.Context) {
	now := time.Now().In(businessZone)
	db, limits, err := s.query(c, now, c.Query("includePaused") == "true")
	if failed(c, err) {
		return
	}
	var rows []project
	if failed(c, withEquipment(db).Order("expected_amount DESC,id").Find(&rows).Error) {
		return
	}
	target, err := s.target(c, now.Year())
	if failed(c, err) {
		return
	}
	pools := map[string]*pool{"必签": {Rows: []project{}}, "可控": {Rows: []project{}}, "参与": {Rows: []project{}}}
	dates := windows(now)
	rhythm := map[string]*Metric{"this_week": {}, "next_week": {}, "this_month": {}}
	var current, week, month, signed Metric
	risk := map[string]*Metric{"高风险": {}, "冲刺": {}, "其他": {}}
	for _, p := range rows {
		p.maskChannels(c)
		p.describe(now, limits)
		group := pools[p.WinStatus]
		group.Rows = append(group.Rows, p)
		group.add(p.ExpectedAmount)
		if p.Stage == "lost" {
			continue
		}
		current.add(p.ExpectedAmount)
		risk[p.RiskGroup].add(p.ExpectedAmount)
		if p.Stage == "4-1" && p.StageEnteredAt.In(businessZone).Year() == now.Year() {
			signed.add(p.ExpectedAmount)
		}
		if !p.UpdatedAt.Before(now.AddDate(0, 0, -7)) {
			week.add(p.ExpectedAmount)
		}
		if !p.UpdatedAt.Before(dates["this_month"].start) {
			month.add(p.ExpectedAmount)
		}
		if p.ExpectedSignDate != nil {
			date := p.ExpectedSignDate.Format(time.DateOnly)
			for key, w := range dates {
				if date >= w.start.Format(time.DateOnly) && date < w.end.Format(time.DateOnly) {
					rhythm[key].add(p.ExpectedAmount)
				}
			}
		}
	}
	var rate *float64
	if target > 0 {
		pct := 100 * float64(signed.Amount) / float64(target)
		rate = &pct
	}
	response.OK(c, gin.H{
		"summary": gin.H{
			"achievement": gin.H{"targetAmount": target, "signedAmount": signed.Amount, "achievementRate": rate},
			"rhythm":      gin.H{"thisWeek": rhythm["this_week"], "nextWeek": rhythm["next_week"], "thisMonth": rhythm["this_month"]},
			"review":      gin.H{"current": current, "recentWeek": week, "thisMonth": month, "riskGroups": risk},
		},
		"pools": gin.H{"mustWin": pools["必签"], "controllable": pools["可控"], "participate": pools["参与"]},
	})
}

func (s service) warnings(c *gin.Context) {
	now := time.Now()
	db, limits, err := s.query(c, now, false)
	if failed(c, err) {
		return
	}
	scope := db.Session(&gorm.Session{})
	db = db.Where("stage <> '4-1'")
	var rows []project
	if failed(c, db.Order("stage_entered_at,id").Find(&rows).Error) {
		return
	}
	alerts := map[string][]project{"meeting14": {}, "platform30": {}}
	brands := map[string]Metric{}
	for _, p := range rows {
		p.maskChannels(c)
		p.describe(now, limits)
		if p.EscalationLevel != "none" {
			alerts[p.EscalationLevel] = append(alerts[p.EscalationLevel], p)
		}
	}
	// 同一项目同品牌只计一笔，金额按明细分配。线索直接转入且尚无明细时用原估额。
	var dist []struct {
		Brand string
		Metric
	}

	err = s.db(c).Table("(?) AS p", scope.Where("stage <> '4-1'").Select("id,vendor_brands_json,expected_amount")).
		Joins("LEFT JOIN sal_project_products AS i ON i.project_id = p.id").
		Select(`COALESCE(i.vendor_brand,p.vendor_brands_json->>0,'未指定') AS brand,
            count(DISTINCT p.id) AS count,sum(COALESCE(i.subtotal,p.expected_amount)) AS amount`).
		Group("brand").Scan(&dist).Error
	if failed(c, err) {
		return
	}
	for _, d := range dist {
		brands[d.Brand] = d.Metric
	}
	response.OK(c, gin.H{"meeting14": alerts["meeting14"], "platform30": alerts["platform30"], "brandDistribution": brands})
}
