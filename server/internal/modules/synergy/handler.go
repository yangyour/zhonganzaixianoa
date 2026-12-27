package synergy

import (
	"database/sql"
	"encoding/json"
	"errors"
	"gorm.io/gorm/clause"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
	"zhonganoa-server/internal/modules/workflow"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var errExpenseConflict = errors.New("报销申请已变更，请核对原单")

func finish(c *gin.Context, data any, err error) {
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.Is(err, errInvalid), errors.Is(err, errPending):
		response.BadRequest(c, err.Error())
	case errors.Is(err, errExpenseConflict):
		response.Fail(c, http.StatusConflict, 40901, err.Error())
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
	at, err := m.acknowledge(c.Request.Context(), shared.CurrentUser(c), id)
	finish(c, gin.H{"id": id, "readAt": at, "readByOwner": true}, err)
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

// 列表、门户、详情和已读操作在分页或写入前应用相同的可见范围。
func visibleArticles(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	q := db.Table("syn_info_articles AS a")
	if u.IsAdmin {
		return q
	}
	identity := db.Table("sys_users AS emp").Joins("LEFT JOIN sys_depts d ON d.id=emp.dept_id").
		Select("concat_ws(' ',coalesce(d.name,emp.dept_name,?),emp.title,?::text)", u.Department, u.Role).Where("emp.id=?", u.ID)
	if len(u.RoleIDs) > 0 {
		identity = identity.Select(`concat_ws(' ',coalesce(d.name,emp.dept_name,?),emp.title,
 (SELECT string_agg(name,' ') FROM sys_roles WHERE id IN ?))`, u.Department, u.RoleIDs)
	}
	return q.Where(`trim(a.target_audience) IN ('全体员工','全员','全员共享') OR EXISTS (
 SELECT 1 FROM regexp_split_to_table(a.target_audience,'[、，,；;/|[:space:]]+') AS audience(word)
 CROSS JOIN (SELECT lower((?)) AS profile) AS viewer
 WHERE word<>'' AND (strpos(profile,lower(word))>0 OR
 (word='管理层' AND (? OR profile ~ '(总监|经理|主管|总裁)'))))`, identity, u.IsDeptLead)
}

func (m *Module) articles(c *gin.Context, recent bool) ([]Article, error) {
	q := visibleArticles(m.db(c.Request.Context()), shared.CurrentUser(c)).
		Joins("LEFT JOIN syn_article_reads r ON r.article_id=a.id AND r.user_id=?", shared.CurrentUser(c).ID).
		Select(`a.id,a.category,a.title,a.author,a.target_audience,a.version,a.date::text AS date,a.pinned,
 a.views+(SELECT count(*) FROM syn_article_reads ar WHERE ar.article_id=a.id) AS views,
 a.summary,a.content,r.article_id IS NULL AS unread`).Order("a.pinned DESC,a.date DESC,a.created_at DESC,a.id")
	if id := c.Param("id"); id != "" {
		q = q.Where("a.id=?", id)
	} else if recent {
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
	finishList(c, rows, err)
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
	result := m.db(ctx).Exec(`INSERT INTO syn_info_articles (id,category,title,author,author_id,target_audience,version,date,pinned,summary,content)
 SELECT ?,category,?,?,?,?,?,?,?,?,? FROM syn_info_catalogs WHERE category=?`, a.ID, a.Title, a.Author, u.ID, a.TargetAudience, a.Version, a.Date, a.Pinned, a.Summary, a.Content, a.Category)
	if result.Error == nil && result.RowsAffected == 0 {
		finish(c, nil, errInvalid)
		return
	}
	finish(c, a, result.Error)
}
func (m *Module) editArticle(c *gin.Context) {
	ctx, u, id := c.Request.Context(), shared.CurrentUser(c), c.Param("id")
	if !u.IsAdmin && !m.deps.Perm.HasAction(ctx, u, "synergy", "publish") {
		finish(c, nil, errDenied)
		return
	}
	var a Article
	err := m.db(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Table("syn_info_articles").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id)
		if !u.IsAdmin {
			q = q.Where("author_id=?", u.ID)
		}
		if err := q.Take(&a).Error; err != nil {
			return err
		}
		if c.Request.Method == http.MethodDelete {
			return tx.Exec("DELETE FROM syn_info_articles WHERE id=?", id).Error
		}
		if c.ShouldBindJSON(&a) != nil || strings.TrimSpace(a.Title) == "" || strings.TrimSpace(a.Content) == "" {
			return errInvalid
		}
		res := tx.Exec(`UPDATE syn_info_articles SET category=?,title=?,target_audience=?,version=?,pinned=?,summary=?,content=?
            WHERE id=? AND EXISTS(SELECT 1 FROM syn_info_catalogs WHERE category=?)`, a.Category, a.Title, a.TargetAudience, a.Version, a.Pinned, a.Summary, a.Content, id, a.Category)
		if res.Error == nil && res.RowsAffected == 0 {
			return errInvalid
		}
		return res.Error
	})
	if err == nil && c.Request.Method != http.MethodDelete {
		m.listArticles(c)
		return
	}
	finish(c, gin.H{"id": id}, err)
}

func (m *Module) readArticle(c *gin.Context) {
	var readAt time.Time
	db, u := m.db(c.Request.Context()), shared.CurrentUser(c)
	visible := visibleArticles(db, u).Select("a.id").Where("a.id=?", c.Param("id"))
	err := db.Raw(`INSERT INTO syn_article_reads AS receipt(article_id,user_id)
 SELECT id,? FROM (?) AS visible
 ON CONFLICT(article_id,user_id) DO UPDATE SET read_at=receipt.read_at
 RETURNING read_at`, u.ID, visible).Row().Scan(&readAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = gorm.ErrRecordNotFound
	}
	finish(c, gin.H{"id": c.Param("id"), "readAt": readAt, "unread": false}, err)
}

func (m *Module) ledger(c *gin.Context, table string) *gorm.DB {
	q := m.db(c.Request.Context()).Table(table)
	u := shared.CurrentUser(c)
	if table == "syn_work_plans" && !u.IsAdmin {
		q = q.Where("owner_id IN (?)", m.roster(c.Request.Context(), u, "").Select("emp.id"))
	} else {
		q = m.owned(q, u, "owner_id", "dept_id")
	}
	if id := c.Param("id"); id != "" {
		return q.Where("id=?", id)
	}
	if owner := c.Query("owner"); owner != "" && owner != "全部成员" {
		q = q.Where("(owner_id=? OR owner_name=?)", owner, owner)
	}
	return q.Order("date DESC,id")
}

func finishList[T any](c *gin.Context, rows []T, err error) {
	if c.Param("id") != "" && err == nil {
		if len(rows) == 0 {
			finish(c, nil, gorm.ErrRecordNotFound)
		} else {
			finish(c, rows[0], nil)
		}
		return
	}
	finish(c, rows, err)
}

// Read access to a department does not grant permission to edit its records.
func (m *Module) editLedger(c *gin.Context, table string, row any, fields []string, validate func() error) {
	u, id := shared.CurrentUser(c), c.Param("id")
	err := m.db(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		q := tx.Table(table).Where("id=?", id)
		if err := q.Clauses(clause.Locking{Strength: "UPDATE"}).Take(row).Error; err != nil {
			return err
		}
		var owner string
		switch v := row.(type) {
		case *WorkPlan:
			owner, v.Date = v.OwnerID, v.Date[:10]
		case *Training:
			owner, v.Date = v.OwnerID, v.Date[:10]
		}
		if !u.IsAdmin && owner != u.ID {
			return errDenied
		}
		if c.Request.Method == http.MethodDelete {
			return tx.Table(table).Where("id=?", id).Delete(row).Error
		}
		if c.ShouldBindJSON(row) != nil {
			return errInvalid
		}
		if err := validate(); err != nil {
			return err
		}
		return tx.Table(table).Where("id=?", id).Select(fields).Updates(row).Error
	})
	if err == nil && c.Request.Method != http.MethodDelete {
		if err := m.ledger(c, table).Take(row).Error; err != nil {
			finish(c, nil, err)
			return
		}
		switch v := row.(type) {
		case *WorkPlan:
			v.forPage()
		case *Training:
			v.Date = v.Date[:10]
		}
	}
	finish(c, row, err)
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
			start, err := time.ParseInLocation("2006-01", month, china)
			if err != nil {
				finish(c, nil, errInvalid)
				return
			}
			q = q.Where("date>=? AND date<?", start.Format(time.DateOnly), start.AddDate(0, 1, 0).Format(time.DateOnly))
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
		finishList(c, rows, err)
		return
	}
	var a WorkPlan
	if id := c.Param("id"); id != "" {
		m.editLedger(c, table, &a, []string{"date", "title", "content", "progress"}, func() error {
			a.ID = id

			if a.TargetMonth != "" {
				a.Date = a.TargetMonth + "-01"
			}
			if !validDate(a.Date) || strings.TrimSpace(a.Title) == "" || a.Progress < 0 || a.Progress > 100 {
				return errInvalid
			}
			return nil
		})
		return
	}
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
		finishList(c, rows, err)
		return
	}
	var a Training
	if id := c.Param("id"); id != "" {
		m.editLedger(c, table, &a, []string{"date", "topic", "type", "lecturer", "assistant", "attendees"}, func() error {
			a.ID = id

			if !validDate(a.Date) || strings.TrimSpace(a.Topic) == "" || strings.TrimSpace(a.Type) == "" {
				return errInvalid
			}
			return nil
		})
		return
	}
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
		err := q.Select(`syn_expense_accounts.*,(SELECT w.id FROM wf_instances w WHERE w.related_biz_type='expense'
            AND w.related_biz_id=syn_expense_accounts.id AND w.template_code='wf_expense' ORDER BY w.created_at DESC,w.id LIMIT 1) AS workflow_id`).Preload("Items", func(db *gorm.DB) *gorm.DB { return db.Order("line_no") }).Find(&rows).Error
		for i := range rows {
			a := &rows[i]
			a.DocNo, a.Applicant, a.Date = a.ID, a.OwnerName, a.Date[:10]
		}
		finishList(c, rows, err)
		return
	}
	m.saveExpense(c)
}

func (m *Module) saveExpense(c *gin.Context) {
	const table = "syn_expense_accounts"
	u, id := shared.CurrentUser(c), c.Param("id")
	var a Expense
	err := m.db(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if id != "" {
			// Withdraw before replacing the lines so earlier approvals never
			// carry over to a different amount or different supporting details.
			var current Expense
			if err := tx.Table(table).Where("id=?", id).Take(&current).Error; err != nil {
				return err
			}
			if current.OwnerID != u.ID && !(u.IsAdmin && c.Request.Method == http.MethodDelete) {
				return errDenied
			}
			if err := workflow.WithdrawExpense(tx, m.deps, u, id); err != nil {
				return err
			}
			if err := tx.Table(table).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&a).Error; err != nil {
				return err
			}
			if a.Status == "审批中" {
				var running int64
				if err := tx.Table("wf_instances").Where("related_biz_type='expense' AND related_biz_id=? AND status='RUNNING'", id).Count(&running).Error; err != nil {
					return err
				}
				if running > 0 {
					return errDenied
				}
			}
			if a.Status != "审批中" && a.Status != "已撤回" && a.Status != "已驳回" {
				return errDenied
			}
			if c.Request.Method == http.MethodDelete {
				return tx.Exec("DELETE FROM syn_expense_accounts WHERE id=?", id).Error
			}
			a.Date = a.Date[:10]
		}
		previousTotal := a.Amount
		if c.ShouldBindJSON(&a) != nil {
			return errInvalid
		}
		if id != "" && a.Items == nil {
			var existing []ExpenseItem
			if err := tx.Where("account_id=?", id).Order("line_no").Find(&existing).Error; err != nil {
				return err
			}
			if len(existing) > 1 {
				if previousTotal != a.Amount {
					return errInvalid
				}
				a.Items = existing
			}
		}
		if err := prepareExpense(&a, u); err != nil {
			return err
		}
		form, err := json.Marshal(gin.H{"customerName": a.Customer, "category": a.Category, "items": a.Items, "remark": a.Remark, "date": a.Date})
		if err != nil {
			return err
		}
		var key string
		if id == "" {
			if raw := strings.TrimSpace(c.GetHeader("Idempotency-Key")); raw != "" {
				key = "expense:" + raw
				if len(key) > 256 {
					return errInvalid
				}
				// 先锁定与发起流程相同的请求号，重试不能再创建第二张报销单。
				uid := "user:" + strings.TrimPrefix(u.ID, "user:")
				if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "zhonganoa:wf:start:"+uid+":"+key).Error; err != nil {
					return err
				}
				var prior struct {
					ID, WorkflowID, Status string
					Matches                bool
				}
				q := tx.Raw(`SELECT w.related_biz_id AS id,w.id AS workflow_id,coalesce(a.status,'') AS status,
                    w.form_data=?::jsonb AND w.related_biz_type='expense' AND a.id IS NOT NULL AND NOT EXISTS(
                        SELECT 1 FROM wf_instances newer WHERE newer.related_biz_type='expense' AND newer.related_biz_id=a.id AND newer.id<>w.id
                    ) AS matches
                    FROM wf_approval_logs l JOIN wf_instances w ON w.id=l.instance_id
                    LEFT JOIN syn_expense_accounts a ON a.id=w.related_biz_id AND a.owner_id=?
                    WHERE l.actor_id=? AND l.action='start' AND l.idempotency_key=?`, string(form), u.ID, uid, key).Scan(&prior)
				if q.Error != nil {
					return q.Error
				}
				if q.RowsAffected > 0 {
					if !prior.Matches {
						return errExpenseConflict
					}
					a.ID, a.DocNo, a.WorkflowID, a.Status = prior.ID, prior.ID, prior.WorkflowID, prior.Status
					return nil
				}
			}
			if err := tx.Table(table).Omit("Items").Create(&a).Error; err != nil {
				return err
			}
		} else {
			a.ID, a.DocNo = id, id
			for j := range a.Items {
				a.Items[j].AccountID = id
			}
			if err := tx.Table(table).Where("id=?", id).Select("date", "customer", "category", "amount", "status", "remark").Updates(&a).Error; err != nil {
				return err
			}
			if err := tx.Where("account_id=?", id).Delete(&ExpenseItem{}).Error; err != nil {
				return err
			}
		}
		if err := tx.Create(&a.Items).Error; err != nil {
			return err
		}
		inst, err := workflow.StartInTx(tx, m.deps, u, workflow.StartRequest{
			TemplateCode: "wf_expense", IdempotencyKey: key, Title: a.Customer + " · " + a.Category + "报销",
			Amount: json.Number(strconv.FormatFloat(a.Amount, 'f', 2, 64)), FormData: form, RelatedBizType: "expense", RelatedBizID: a.ID,
		})
		if err == nil {
			a.WorkflowID = inst.ID
		}
		return err
	})
	finish(c, a, err)
}
