package synergy

import (
	"context"
	"database/sql"

	"errors"

	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

var (
	errInvalid = errors.New("请检查填写内容")
	errDenied  = errors.New("无权操作该记录")
	errPending = errors.New("日报尚未批复")
	errAudit   = errors.New("批复审计不可用")
)

// 日报和个人台账没有协作人。业务关联角色也只能通过本人身份匹配。
func (m *Module) owned(db *gorm.DB, u *shared.AuthUser, owner, dept string) *gorm.DB {
	return m.deps.Perm.ApplyDataScope(db, u, shared.ScopeColumns{OwnerCol: owner, DeptCol: dept, SalesCol: owner, PreSalesCol: owner, AfterSalesCol: owner, CollabArrayCol: owner})
}

func (m *Module) roster(ctx context.Context, u *shared.AuthUser, month string) *gorm.DB {
	q := m.db(ctx).Table("sys_users AS emp").Where("emp.status = 'active'")
	if u.IsAdmin && month != "" {
		// 历史日报可能早于账号导入。仅管理员可见没有对应账号的历史成员。
		q = m.db(ctx).Table(`(SELECT id,name,dept_id,dept_name,title FROM sys_users WHERE status='active'
   UNION ALL
   (SELECT DISTINCT ON (r.owner_id) r.owner_id,r.owner_name,r.dept_id,r.dept_name,'' AS title
   FROM syn_daily_reports r WHERE r.report_month=? AND NOT EXISTS(SELECT 1 FROM sys_users s WHERE s.id=r.owner_id)
   ORDER BY r.owner_id,r.report_date DESC,r.created_at DESC,r.id)) AS emp`, month)
	}
	q = m.owned(q, u, "emp.id", "emp.dept_id")
	if !u.IsAdmin {
		if !u.IsDeptLead || u.DeptID == "" {
			return q.Where("emp.id = ?", u.ID)
		}
		// 即使另有全公司数据权限，主管也不能查阅其他团队或自己的上级。
		q = q.Where("emp.id <> ?", u.ManagerID).Where(`(emp.id=? OR emp.manager_id=? OR emp.dept_id IN
   (SELECT id FROM sys_depts WHERE id<>? AND ? = ANY(string_to_array(ancestors_path,'/'))))`, u.ID, u.ID, u.DeptID, u.DeptID)
	}
	return q
}

type dayRow struct {
	Owner
	Title, ParentID                 string
	Day, Total, Reviewed, Following int
	Details                         []DailyReport
}

func (m *Module) matrix(ctx context.Context, u *shared.AuthUser, month, dept, owner string, now time.Time) (Matrix, error) {
	start, err := time.ParseInLocation("2006-01", month, china)
	if err != nil {
		return Matrix{}, errInvalid
	}
	q := m.roster(ctx, u, month).Joins("LEFT JOIN sys_depts d ON d.id=emp.dept_id")
	if dept != "" && dept != "全部部门" {
		q = q.Where("(emp.dept_id=? OR COALESCE(d.name,emp.dept_name)=?)", dept, dept)
	}
	if owner != "" && owner != "全部成员" {
		q = q.Where("(emp.id=? OR emp.name=?)", owner, owner)
	}
	// 一次读取可见成员及其日报，按人、日连续归组。未填报成员保留一行。
	result, err := q.Joins("LEFT JOIN syn_daily_reports r ON r.owner_id=emp.id AND r.report_month=?", month).
		Select(`emp.id,emp.name,COALESCE(emp.title,''),emp.dept_id,COALESCE(d.name,emp.dept_name,''),COALESCE(d.parent_id,''),
            COALESCE(EXTRACT(day FROM r.report_date),0)::int,COALESCE(r.id,''),COALESCE(r.report_date::text,''),
            COALESCE(r.work_type,''),COALESCE(NULLIF(r.reported_mode,''),r.work_mode,''),COALESCE(r.customer_short,''),
            COALESCE(r.plan_content,''),COALESCE(r.result_content,''),COALESCE(r.status,''),COALESCE(r.review_status,''),
            COALESCE(r.review_comment,''),COALESCE(r.reviewer_name,''),COALESCE(r.reviewer_id,''),r.reviewed_at,
            COALESCE(r.read_by_owner,false),r.read_at,COALESCE(r.source_project_id,'')`).
		Order("d.ancestors_path,emp.dept_id,emp.id,r.report_date,r.created_at,r.id").Rows()
	if err != nil {
		return Matrix{}, err
	}
	defer result.Close()
	var rows []dayRow
	for result.Next() {
		var day dayRow
		var r DailyReport
		if err := result.Scan(&day.OwnerID, &day.OwnerName, &day.Title, &day.DeptID, &day.DeptName, &day.ParentID,
			&day.Day, &r.ID, &r.Date, &r.WorkType, &r.WorkMode, &r.CustomerShort, &r.Plan, &r.Result, &r.Status, &r.ReviewStatus,
			&r.ReviewComment, &r.Reviewer, &r.ReviewerID, &r.ReviewedAt, &r.ReadByOwner, &r.ReadAt, &r.SourceProjectID); err != nil {
			return Matrix{}, err
		}
		n := len(rows)
		if n == 0 || rows[n-1].OwnerID != day.OwnerID || rows[n-1].Day != day.Day {
			rows = append(rows, day)
		}
		if day.Day == 0 {
			continue
		}
		row := &rows[len(rows)-1]
		row.Total++
		if r.ReviewStatus == "已批复" {
			row.Reviewed++
		} else if r.Status == "跟进中" {
			row.Following++
		}
		row.Details = append(row.Details, r)
	}
	if err := result.Err(); err != nil {
		return Matrix{}, err
	}
	out, err := assemble(start, now, rows)
	out.Dept, out.Owner = dept, owner
	return out, err
}

func assemble(start, now time.Time, rows []dayRow) (Matrix, error) {
	out := Matrix{Month: start.Format("2006-01"), Groups: []Group{}, Reports: make([]DailyReport, 0, len(rows))}
	today := now.In(china).Format(time.DateOnly)
	blank := []Cell{}
	for t := start; t.Month() == start.Month(); t = t.AddDate(0, 0, 1) {
		date, w := t.Format(time.DateOnly), t.Weekday()
		weekend := w == 0 || w == 6
		out.Days = append(out.Days, Day{t.Day(), date, w, string([]rune("日一二三四五六")[w]), weekend, date > today, date == today})
		state := "missing"
		if weekend || date > today {
			state = "offday"
		}
		blank = append(blank, Cell{Day: t.Day(), State: state})
	}
	var group *Group
	var member *Member
	for _, r := range rows {
		if group == nil || group.DeptID != r.DeptID {
			out.Groups = append(out.Groups, Group{DeptID: r.DeptID, DeptName: r.DeptName, ParentID: r.ParentID})
			group = &out.Groups[len(out.Groups)-1]
			member = nil
		}
		if member == nil || member.ID != r.OwnerID {
			group.Members = append(group.Members, Member{ID: r.OwnerID, Name: r.OwnerName, Dept: r.DeptName, Title: r.Title, Cells: append([]Cell(nil), blank...)})
			member = &group.Members[len(group.Members)-1]
		}
		if r.Day == 0 {
			continue
		}
		counts := Counts{r.Total, r.Reviewed, r.Total - r.Reviewed}
		// 同日有多条时，待批闭环项优先，其次为仍在跟进的待批项。
		state := "reviewed"
		if counts.Pending > r.Following {
			state = "unreviewed"
		} else if counts.Pending > 0 {
			state = "following"
		}
		member.Cells[r.Day-1] = Cell{r.Day, state, counts}
		member.add(counts)
		group.add(counts)
		out.add(counts)
		for _, v := range r.Details {
			v.Owner = r.Owner
			v.Day = r.Day
			v.Reviewed = v.ReviewStatus == "已批复"
			if v.Status == "已闭环" && (v.WorkMode == "现场上门" || v.WorkMode == "驻场实施") {
				out.Summary.Onsite++
			}
			v.forPage()
			out.Reports = append(out.Reports, v)
		}
	}
	out.Summary.Counts = out.Counts
	if out.Total > 0 {
		out.Summary.ReviewRate = (out.Reviewed*100 + out.Total/2) / out.Total
	}
	return out, nil
}

// 保留前端 DailyReportRow 的状态名，同时提供数据库原值供新版客户端使用。
func (v *DailyReport) forPage() {
	v.Code = "RB-" + strings.ReplaceAll(v.Date, "-", "") + "-" + v.ID
	v.ReportStatus = v.Status
	if v.Status == "跟进中" {
		v.Status = "存在未闭环"
	}
	if v.WorkMode == "远程电话" {
		v.WorkMode = "电话沟通"
	}
}

func statusValue(s string) string {
	if s == "已完成" {
		return "已闭环"
	}
	if s == "存在未闭环" {
		return "跟进中"
	}
	if s == "已闭环" || s == "跟进中" {
		return s
	}
	return ""
}

func normalizeReport(in *ReportInput) error {
	if _, err := time.Parse(time.DateOnly, in.Date); err != nil || strings.TrimSpace(in.Plan) == "" || strings.TrimSpace(in.WorkType) == "" {
		return errInvalid
	}
	switch in.WorkMode {
	case "电话沟通", "远程会议":
		in.WorkMode = "远程电话"
	case "驻场实施":
		in.WorkMode = "现场上门"
	case "远程电话", "现场上门", "公司坐班":
	default:
		return errInvalid
	}
	if in.Status == "" {
		in.Status = "跟进中"
	}
	if in.Status = statusValue(in.Status); in.Status == "" {
		return errInvalid
	}
	return nil
}

func (m *Module) saveReport(ctx context.Context, u *shared.AuthUser, in ReportInput, project string) (string, error) {
	return m.saveLinked(ctx, u, in, &reportLinks{ProjectID: project})
}

// 项目模块已写入跟进，只同步计划，不能再反向追加一条。
func (m *Module) saveProjectPlan(ctx context.Context, u *shared.AuthUser, in ReportInput, project string) (string, error) {
	if err := normalizeReport(&in); err != nil {
		return "", err
	}
	var id string
	// Project sync uses the canonical work mode and preserves the result and review.
	args := []any{newID("dr"), in.Date, in.Date[:7], u.ID, u.Name, u.DeptID, u.Department, in.WorkType, in.WorkMode, in.CustomerShort, in.Plan, in.Result, in.Status}
	const insert = `INSERT INTO syn_daily_reports AS r
        (id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,customer_short,plan_content,result_content,status,`
	err := m.db(ctx).Raw(insert+`source_project_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(owner_id,report_date,source_project_id) DO UPDATE SET
        work_type=excluded.work_type,work_mode=excluded.work_mode,customer_short=excluded.customer_short,
        plan_content=excluded.plan_content
        WHERE (r.review_status='未批复' AND coalesce(to_jsonb(r)->>'expense_claimed_id','')='' AND r.reported_mode='') OR (r.work_type,r.work_mode,r.customer_short,r.plan_content)
        IS NOT DISTINCT FROM (excluded.work_type,excluded.work_mode,excluded.customer_short,excluded.plan_content)
        RETURNING id`, append(args, project)...).Row().Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", errDenied
	}
	return id, err
}

// UpsertFromProjectPlan 由项目模块校验项目归属后调用，日报归属当前操作者。
func (m *Module) UpsertFromProjectPlan(ctx context.Context, u *shared.AuthUser, projectID string, in ReportInput) (string, error) {
	if u == nil || u.ID == "" || strings.TrimSpace(projectID) == "" {
		return "", errInvalid
	}
	if in.WorkType == "" {
		in.WorkType = "客户经营"
	}
	if in.WorkMode == "" {
		in.WorkMode = "公司坐班"
	}
	return m.saveProjectPlan(ctx, u, in, projectID)
}

// OnsiteDaysByMonth 由调用方限定可见的员工和月份，按自然日去重。
func OnsiteDaysByMonth(db *gorm.DB) *gorm.DB {
	return db.Table("syn_daily_reports").
		Select("owner_id,report_month,count(DISTINCT report_date) AS onsite_days").
		Where("work_mode='现场上门' AND status='已闭环'").
		Group("owner_id,report_month")
}

func (m *Module) CountOnsiteDays(userID, month string) (int64, error) {
	if _, err := time.Parse("2006-01", month); err != nil || userID == "" {
		return 0, errInvalid
	}
	var row struct{ OnsiteDays int64 }
	err := OnsiteDaysByMonth(m.deps.DB).Where("owner_id=? AND report_month=?", userID, month).Scan(&row).Error
	return row.OnsiteDays, err
}

func canReview(u *shared.AuthUser, owner string) bool {
	return u.ID != owner && (u.IsAdmin || u.IsDeptLead)
}

type reviewRecord struct {
	ID            string     `json:"id"`
	OwnerID       string     `json:"-"`
	Reviewed      bool       `json:"reviewed" gorm:"-"`
	ReviewerID    string     `json:"reviewerId"`
	ReviewerName  string     `json:"reviewer"`
	ReviewStatus  string     `json:"reviewStatus"`
	ReviewComment string     `json:"reviewComment"`
	ReviewedAt    *time.Time `json:"reviewedAt"`
	ReadByOwner   bool       `json:"readByOwner"`
}

func (m *Module) review(ctx context.Context, u *shared.AuthUser, id, comment, ip string) (reviewRecord, error) {
	var r reviewRecord
	if !u.IsAdmin && !u.IsDeptLead {
		return r, errDenied
	}
	if strings.TrimSpace(comment) == "" {
		return r, errInvalid
	}
	if m.deps.Audit == nil {
		return r, errAudit
	}
	changed := false
	err := m.db(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Table("syn_daily_reports").Where("id=?", id)
		if u.IsAdmin {
			q = m.owned(q, u, "owner_id", "dept_id")
		} else {
			q = q.Where("owner_id IN (?)", m.roster(ctx, u, "").Select("emp.id"))
		}
		// 锁住待批记录，重复点击既不重写回执，也不重复记审计。
		res := q.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id,owner_id,reviewer_id,reviewer_name,review_status,review_comment,reviewed_at,read_by_owner").Limit(1).Find(&r)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 || !canReview(u, r.OwnerID) {
			return errDenied
		}
		r.Reviewed = true
		if r.ReviewStatus == "已批复" {
			if r.ReviewerID == u.ID && r.ReviewComment == comment {
				return nil
			}
			return errDenied
		}
		now := nowCN()
		r.ReviewerID, r.ReviewerName, r.ReviewStatus, r.ReviewComment, r.ReviewedAt, r.ReadByOwner = u.ID, u.Name, "已批复", comment, &now, false
		changed = true
		return tx.Table("syn_daily_reports").Where("id=?", id).Select("reviewer_id", "reviewer_name", "review_status", "review_comment", "reviewed_at", "read_by_owner").Updates(&r).Error
	})
	if err == nil && changed {
		m.deps.Audit.Record(context.WithoutCancel(ctx), u, "synergy", "daily-report.review", id, map[string]any{"ownerId": r.OwnerID}, ip)
	}
	return r, err
}

func receipt(u *shared.AuthUser, r *reviewRecord) error {
	if u.ID != r.OwnerID || u.ID == r.ReviewerID {
		return errDenied
	}
	if r.ReviewStatus != "已批复" {
		return errPending
	}
	r.ReadByOwner = true
	return nil
}

func (m *Module) acknowledge(ctx context.Context, u *shared.AuthUser, id string) (time.Time, error) {
	var at time.Time
	err := m.db(ctx).Transaction(func(tx *gorm.DB) error {
		var r reviewRecord
		q := tx.Table("syn_daily_reports").Clauses(clause.Locking{Strength: "UPDATE"}).
			Select("owner_id,reviewer_id,review_status").Where("id=? AND owner_id=?", id, u.ID).Limit(1).Find(&r)
		if q.Error != nil {
			return q.Error
		}
		if err := receipt(u, &r); err != nil {
			return err
		}
		return tx.Raw(`UPDATE syn_daily_reports SET read_by_owner=true,read_at=COALESCE(read_at,clock_timestamp())
            WHERE id=? RETURNING read_at`, id).Row().Scan(&at)
	})
	return at, err
}

// 编辑或删除日报时撤销这一次计数，不覆盖另行登记的较新跟进。
func (m *Module) removeVisit(tx *gorm.DB, u *shared.AuthUser, customerID, id, date string) error {
	if !m.canRead(tx.Statement.Context, u, "basics.customer") {
		return nil
	}
	var locked string
	if err := m.visible(tx, u, "crm_customers").Select("id").Where("id=?", customerID).Clauses(clause.Locking{Strength: "UPDATE"}).Row().Scan(&locked); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return errDenied
		}
		return err
	}
	old, _ := time.ParseInLocation(time.DateOnly, date, china)
	return tx.Exec(`UPDATE crm_customers SET visit_count=greatest(visit_count-1,0),
 last_visit_at=CASE WHEN last_visit_at=? THEN prior.at ELSE last_visit_at END,
 last_follow_at=CASE WHEN last_follow_at=? THEN prior.at ELSE last_follow_at END,updated_at=now()
 FROM (SELECT max(report_date)::timestamp AT TIME ZONE 'Asia/Shanghai' AS at FROM syn_daily_reports
 WHERE customer_id=? AND id<>? AND customer_follow_json IS NOT NULL) prior WHERE id=?`, old, old, customerID, id, locked).Error
}

func (m *Module) report(c *gin.Context) {
	ctx, u, id := c.Request.Context(), shared.CurrentUser(c), c.Param("id")
	var r struct {
		DailyReport
		CustomerID       string `json:"customerId,omitempty"`
		ExpenseClaimedID string `json:"expenseClaimedId,omitempty"`
		HasVisit         bool   `json:"-"`
	}
	err := m.db(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Table("syn_daily_reports").Where("id=?", id)
		if c.Request.Method == http.MethodGet {
			if !u.IsAdmin {
				q = q.Where("owner_id IN (?)", m.roster(ctx, u, "").Select("emp.id"))
			}
		} else {
			q = q.Clauses(clause.Locking{Strength: "UPDATE"})
		}
		if err := q.Select(`id,owner_id,owner_name,dept_id,dept_name,report_date::text AS date,
            work_type,COALESCE(NULLIF(reported_mode,''),work_mode) AS work_mode,customer_short,
            plan_content AS plan,result_content AS result,status,review_status,review_comment,
            reviewer_id,reviewer_name AS reviewer,reviewed_at,read_by_owner,read_at,source_project_id,
            to_jsonb(syn_daily_reports)->>'customer_id' AS customer_id,
            to_jsonb(syn_daily_reports)->>'expense_claimed_id' AS expense_claimed_id,
            (to_jsonb(syn_daily_reports)->>'customer_follow_json') IS NOT NULL AS has_visit`).Take(&r).Error; err != nil {
			return err
		}
		r.Reviewed = r.ReviewStatus == "已批复"
		if c.Request.Method == http.MethodGet {
			return nil
		}
		if (!u.IsAdmin && u.ID != r.OwnerID) || r.Reviewed || r.SourceProjectID != "" || r.ExpenseClaimedID != "" {
			return errDenied
		}
		if c.Request.Method == http.MethodDelete {
			if r.HasVisit {
				if err := m.removeVisit(tx, u, r.CustomerID, id, r.Date); err != nil {
					return err
				}
			}
			return tx.Exec("DELETE FROM syn_daily_reports WHERE id=?", id).Error
		}
		oldDate, oldKind := r.Date, r.WorkType
		links := reportLinks{CustomerID: r.CustomerID}
		input := struct {
			*ReportInput
			*reportLinks
		}{&r.ReportInput, &links}
		if c.ShouldBindJSON(&input) != nil {
			return errInvalid
		}
		original := r.WorkMode
		if err := normalizeReport(&r.ReportInput); err != nil {
			return err
		}
		mode := r.WorkMode
		r.WorkMode = original
		if err := m.resolveProject(ctx, u, &links); err != nil {
			return err
		}
		if links.CustomerID != r.CustomerID && r.CustomerID != "" {
			return errInvalid
		}
		if r.HasVisit && (oldDate != r.Date || oldKind != r.WorkType) && m.canRead(ctx, u, "basics.customer") {
			if err := m.removeVisit(tx, u, r.CustomerID, id, oldDate); err != nil {
				return err
			}
			if err := tx.Table("syn_daily_reports").Where("id=?", id).Update("customer_follow_json", nil).Error; err != nil {
				return err
			}
			r.HasVisit = false
		}
		if links.ProjectID != "" || r.CustomerID != "" || links.CustomerID != "" || isVisit(r.WorkType) && r.CustomerShort != "" {
			if u.ID != r.OwnerID {
				return errDenied
			}
			if err := m.syncReport(tx, u, id, r.ReportInput, &links, r.HasVisit); err != nil {
				return err
			}
			r.CustomerID, r.SourceProjectID = links.CustomerID, links.ProjectID
			if links.customerLabel != "" {
				r.CustomerShort = links.customerLabel
			}
		}
		err := tx.Table("syn_daily_reports").Where("id=?", id).Updates(map[string]any{
			"source_project_id": gorm.Expr("nullif(?, '')", links.ProjectID),
			"report_date":       r.Date, "report_month": r.Date[:7], "work_type": r.WorkType, "work_mode": mode,
			"reported_mode": original, "customer_short": r.CustomerShort, "plan_content": r.Plan,
			"result_content": r.Result, "status": r.Status,
		}).Error
		if errors.Is(err, gorm.ErrDuplicatedKey) {
			return errInvalid
		}
		return err
	})
	date, _ := time.Parse(time.DateOnly, r.Date)
	r.Day = date.Day()
	r.forPage()
	finish(c, r, err)
}
