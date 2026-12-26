package synergy

import (
	"database/sql"
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func finish(c *gin.Context, data any, err error) {
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.Is(err, errInvalid), errors.Is(err, errPending):
		response.BadRequest(c, err.Error())
	case errors.Is(err, errDenied):
		response.Forbidden(c, err.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在")
	default:
		_ = c.Error(err)
		response.ServerError(c, "操作失败，请稍后重试")
	}
}
func bind(c *gin.Context, v any) bool {
	if err := c.ShouldBindJSON(v); err != nil {
		response.BadRequest(c, "请检查提交内容")
		return false
	}
	return true
}
func nowCN() time.Time        { return time.Now().In(china) }
func validDate(d string) bool { _, err := time.Parse(time.DateOnly, d); return err == nil }

func (m *Module) getMatrix(c *gin.Context) {
	out, err := m.matrix(c.Request.Context(), shared.CurrentUser(c), c.DefaultQuery("month", nowCN().Format("2006-01")), c.Query("dept"), c.Query("owner"), nowCN())
	finish(c, out, err)
}

func (m *Module) createReport(c *gin.Context) {
	var in ReportInput
	if !bind(c, &in) {
		return
	}
	id, err := m.saveReport(c.Request.Context(), shared.CurrentUser(c), in, "")
	if err != nil {
		finish(c, nil, err)
		return
	}
	date, _ := time.Parse(time.DateOnly, in.Date)
	if in.Status == "" {
		in.Status = "跟进中"
	}
	in.Status = statusValue(in.Status)
	r := DailyReport{ID: id, Day: date.Day(), Owner: identity(shared.CurrentUser(c)), ReportInput: in, ReviewStatus: "未批复"}
	r.forPage()
	finish(c, r, nil)
}

func (m *Module) postReview(c *gin.Context) {
	var in struct {
		Comment       string `json:"comment"`
		ReviewComment string `json:"reviewComment"`
	}
	if !bind(c, &in) {
		return
	}
	if in.Comment == "" {
		in.Comment = in.ReviewComment
	}
	result, err := m.review(c.Request.Context(), shared.CurrentUser(c), c.Param("id"), strings.TrimSpace(in.Comment), c.ClientIP())
	finish(c, result, err)
}

func (m *Module) readReceipt(c *gin.Context) {
	id := c.Param("id")
	err := m.acknowledge(c.Request.Context(), shared.CurrentUser(c), id)
	finish(c, gin.H{"id": id, "readAt": nowCN(), "readByOwner": true}, err)
}

func (m *Module) changeStatus(c *gin.Context) {
	var in struct {
		Status string `json:"status"`
	}
	if !bind(c, &in) {
		return
	}
	status := statusValue(in.Status)
	if status == "" {
		finish(c, nil, errInvalid)
		return
	}
	u := shared.CurrentUser(c)
	q := m.db(c.Request.Context()).Table("syn_daily_reports").Where("id=?", c.Param("id"))
	if !u.IsAdmin {
		q = q.Where("owner_id=?", u.ID)
	}
	result := q.Update("status", status)
	if result.Error == nil && result.RowsAffected == 0 {
		finish(c, nil, errDenied)
		return
	}
	finish(c, gin.H{"id": c.Param("id"), "status": in.Status, "reportStatus": status}, result.Error)
}

func (m *Module) articles(c *gin.Context, recent bool) ([]Article, error) {
	q := m.db(c.Request.Context()).Table("syn_info_articles AS a").
		Joins("LEFT JOIN syn_article_reads r ON r.article_id=a.id AND r.user_id=?", shared.CurrentUser(c).ID).
		Select(`a.id,a.category,a.title,a.author,a.target_audience,a.version,a.date::text AS date,a.pinned,
 a.views+(SELECT count(*) FROM syn_article_reads ar WHERE ar.article_id=a.id) AS views,
 a.summary,a.content,r.article_id IS NULL AS unread`).Order("a.pinned DESC,a.date DESC,a.created_at DESC,a.id")
	if recent {
		q = q.Limit(30)
	} else {
		if cat := c.Query("category"); cat != "" && cat != "全部" {
			q = q.Where("a.category=?", cat)
		}
		if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
			q = q.Where("concat_ws(' ',a.title,a.summary,a.author) ILIKE ?", "%"+kw+"%")
		}
		if c.Query("unreadOnly") == "true" {
			q = q.Where("r.article_id IS NULL")
		}
		if c.Query("page") != "" || c.Query("pageSize") != "" {
			page, e1 := strconv.Atoi(c.DefaultQuery("page", "1"))
			size, e2 := strconv.Atoi(c.DefaultQuery("pageSize", "20"))
			if e1 != nil || e2 != nil || page < 1 || size < 1 || size > 500 {
				return nil, errInvalid
			}
			q = q.Limit(size).Offset((page - 1) * size)
		}
	}
	var rows []Article
	err := q.Find(&rows).Error
	return rows, err
}
func (m *Module) listArticles(c *gin.Context) {
	rows, err := m.articles(c, false)
	finish(c, rows, err)
}

func (m *Module) createArticle(c *gin.Context) {
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	if !u.IsAdmin && !m.deps.Perm.HasAction(ctx, u, "synergy", "publish") {
		response.Forbidden(c, "无权发布资讯")
		return
	}
	var a Article
	if !bind(c, &a) {
		return
	}
	if strings.TrimSpace(a.Title) == "" || strings.TrimSpace(a.Content) == "" {
		finish(c, nil, errInvalid)
		return
	}
	a.ID, a.Author, a.Date, a.Views, a.Unread = newID("art"), u.Name, nowCN().Format(time.DateOnly), 0, true
	if a.Version == "" {
		a.Version = "V1.0"
	}
	if a.TargetAudience == "" {
		a.TargetAudience = "全体员工"
	}
	result := m.db(ctx).Exec(`INSERT INTO syn_info_articles (id,category,title,author,target_audience,version,date,pinned,summary,content)
 SELECT ?,category,?,?,?,?,?,?,?,? FROM syn_info_catalogs WHERE category=?`, a.ID, a.Title, a.Author, a.TargetAudience, a.Version, a.Date, a.Pinned, a.Summary, a.Content, a.Category)
	if result.Error == nil && result.RowsAffected == 0 {
		finish(c, nil, errInvalid)
		return
	}
	finish(c, a, result.Error)
}
func (m *Module) readArticle(c *gin.Context) {
	var readAt time.Time
	err := m.db(c.Request.Context()).Raw(`INSERT INTO syn_article_reads AS receipt(article_id,user_id)
 SELECT id,? FROM syn_info_articles WHERE id=?
 ON CONFLICT(article_id,user_id) DO UPDATE SET read_at=receipt.read_at
 RETURNING read_at`, shared.CurrentUser(c).ID, c.Param("id")).Row().Scan(&readAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = gorm.ErrRecordNotFound
	}
	finish(c, gin.H{"id": c.Param("id"), "readAt": readAt, "unread": false}, err)
}

func (m *Module) ledger(c *gin.Context, table string) *gorm.DB {
	q := m.db(c.Request.Context()).Table(table)
	q = m.owned(q, shared.CurrentUser(c), "owner_id", "dept_id")
	if owner := c.Query("owner"); owner != "" {
		q = q.Where("(owner_id=? OR owner_name=?)", owner, owner)
	}
	return q.Order("date DESC,id")
}

func (a *WorkPlan) forPage() {
	a.DocNo = a.ID
	a.Date = a.Date[:10]
	a.TargetMonth = a.Date[:7]
	a.Status = "跟进中"
	if a.Progress == 100 {
		a.Status = "已完成"
	}
}

func (m *Module) plans(c *gin.Context) {
	const table = "syn_work_plans"
	if c.Request.Method == http.MethodGet {
		var rows []WorkPlan
		q := m.ledger(c, table)
		if month := c.Query("month"); month != "" {
			q = q.Where("to_char(date,'YYYY-MM')=?", month)
		}
		if dept := c.Query("dept"); dept != "" && dept != "全部部门" {
			q = q.Where("(dept_id=? OR dept_name=?)", dept, dept)
		}
		switch c.Query("status") {
		case "已完成":
			q = q.Where("progress=100")
		case "跟进中":
			q = q.Where("progress<100")
		}
		err := q.Find(&rows).Error
		for i := range rows {
			rows[i].forPage()
		}
		finish(c, rows, err)
		return
	}
	var a WorkPlan
	if !bind(c, &a) {
		return
	}
	if a.TargetMonth != "" {
		a.Date = a.TargetMonth + "-01"
	}
	if a.Date == "" {
		a.Date = nowCN().Format(time.DateOnly)
	}
	if !validDate(a.Date) || strings.TrimSpace(a.Title) == "" || a.Progress < 0 || a.Progress > 100 {
		finish(c, nil, errInvalid)
		return
	}
	a.ID, a.Owner, a.CreatedAt = newID("JH"), identity(shared.CurrentUser(c)), nowCN().Format(time.RFC3339)
	a.forPage()
	err := m.db(c.Request.Context()).Table(table).Create(&a).Error
	finish(c, a, err)
}

func (m *Module) trainings(c *gin.Context) {
	const table = "syn_business_trainings"
	if c.Request.Method == http.MethodGet {
		var rows []Training
		q := m.ledger(c, table)
		if kind := c.Query("type"); kind != "" {
			q = q.Where("type=?", kind)
		}
		if kw := c.Query("keyword"); kw != "" {
			q = q.Where("concat_ws(' ',topic,lecturer,assistant) ILIKE ?", "%"+kw+"%")
		}
		err := q.Find(&rows).Error
		for i := range rows {
			rows[i].Date = rows[i].Date[:10]
		}
		finish(c, rows, err)
		return
	}
	var a Training
	if !bind(c, &a) {
		return
	}
	if !validDate(a.Date) || strings.TrimSpace(a.Topic) == "" || a.Type == "" {
		finish(c, nil, errInvalid)
		return
	}
	a.ID, a.Owner = newID("PX"), identity(shared.CurrentUser(c))
	if a.Attendees == "" {
		a.Attendees = "待统计"
	}
	if a.Lecturer == "" {
		a.Lecturer = a.OwnerName
	}
	err := m.db(c.Request.Context()).Table(table).Create(&a).Error
	finish(c, a, err)
}

func prepareExpense(a *Expense, u *shared.AuthUser) error {
	if !validDate(a.Date) || strings.TrimSpace(a.Customer) == "" {
		return errInvalid
	}
	a.ID, a.Owner, a.Status = newID("BX"), identity(u), "审批中"
	a.DocNo, a.Applicant = a.ID, u.Name
	if len(a.Items) == 0 {
		a.Items = []ExpenseItem{{Category: a.Category, Amount: a.Amount, Remark: a.Remark}}
	}
	var total int64
	for i := range a.Items {
		it := &a.Items[i]
		cents := math.Round(it.Amount * 100)
		if strings.TrimSpace(it.Category) == "" || cents < 1 || cents >= 1e14 || math.Abs(cents-it.Amount*100) > 1e-5 {
			return errInvalid
		}
		total += int64(cents)
		if total >= 1e14 {
			return errInvalid
		}
		it.AccountID, it.LineNo = a.ID, i+1
	}
	if a.Category == "" {
		a.Category = a.Items[0].Category
	}
	a.Amount = float64(total) / 100
	return nil
}

func (m *Module) expenses(c *gin.Context) {
	const table = "syn_expense_accounts"
	if c.Request.Method == http.MethodGet {
		var rows []Expense
		q := m.ledger(c, table)
		if name := c.Query("applicant"); name != "" {
			q = q.Where("owner_name=?", name)
		}
		if kw := c.Query("keyword"); kw != "" {
			q = q.Where("concat_ws(' ',customer,category,remark,owner_name) ILIKE ?", "%"+kw+"%")
		}
		if s := c.Query("status"); s != "" && s != "全部" {
			q = q.Where("status=?", s)
		}
		err := q.Preload("Items", func(db *gorm.DB) *gorm.DB { return db.Order("line_no") }).Find(&rows).Error
		for i := range rows {
			a := &rows[i]
			a.DocNo, a.Applicant, a.Date = a.ID, a.OwnerName, a.Date[:10]
		}
		finish(c, rows, err)
		return
	}
	var a Expense
	if !bind(c, &a) {
		return
	}
	if err := prepareExpense(&a, shared.CurrentUser(c)); err != nil {
		finish(c, nil, err)
		return
	}
	err := m.db(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if err := tx.Table(table).Omit("Items").Create(&a).Error; err != nil {
			return err
		}
		return tx.Create(&a.Items).Error
	})
	finish(c, a, err)
}
