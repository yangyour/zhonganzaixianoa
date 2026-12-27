package synergy

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type memoFollow struct {
	CustomerID     string `json:"customerId"`
	CustomerName   string `json:"customerName"`
	ContactName    string `json:"contactName"`
	FollowType     string `json:"followType"`
	Content        string `json:"content"`
	NextFollowDate string `json:"nextFollowDate"`
}
type memoProject struct {
	ProjectID        string `json:"projectId"`
	ProjectName      string `json:"projectName"`
	StageHint        string `json:"stageHint"`
	ProgressNote     string `json:"progressNote"`
	NextStep         string `json:"nextStep"`
	ExpectedSignDate string `json:"expectedSignDate,omitempty"`
	RiskNote         string `json:"riskNote,omitempty"`
}
type memoDraft struct {
	Daily struct {
		ReportInput
		CustomerID string `json:"customerId"`
	} `json:"dailyReportDraft"`
	Follow  memoFollow  `json:"customerFollowDraft"`
	Project memoProject `json:"projectPatch"`
}

var (
	contactPattern = regexp.MustCompile(`[赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕张孔曹严华金魏陶姜谢邹苏潘范彭鲁马方任袁柳唐罗梁郭林黄刘徐胡高肖杜董邓曾廖叶程萧田汪宋丁傅余顾孟白熊蔡钟谭陆][一-龥]?(?:总监|经理|主任|处长|科长|老师|总|工)`)
	nextPattern    = regexp.MustCompile(`(?:下一步|接下来|明天|后天|下周|后续|计划|约定)[^。；！!?？\n]*`)
	riskPattern    = regexp.MustCompile(`[^。；！!?？\n]*(?:竞品|友商|预算紧|压价|延期|审批慢)[^。；！!?？\n]*`)
)

func draftMemo(text string, now time.Time) memoDraft {
	var d memoDraft
	r := &d.Daily
	r.Date = now.Format(time.DateOnly)
	if strings.HasPrefix(text, "昨天") {
		r.Date = now.AddDate(0, 0, -1).Format(time.DateOnly)
	}
	contains := func(words ...string) bool {
		for _, w := range words {
			if strings.Contains(text, w) {
				return true
			}
		}
		return false
	}
	switch {
	case contains("电话", "致电", "通话"):
		r.WorkMode = "电话沟通"
	case contains("线上", "远程", "视频会议", "腾讯会议"):
		r.WorkMode = "远程会议"
	case contains("驻场", "割接", "上架"):
		r.WorkMode = "驻场实施"
	default:
		r.WorkMode = "现场上门"
	}
	switch {
	case contains("报价", "谈判", "合同", "签约", "商务", "回款"):
		r.WorkType = "商务谈判"
	case contains("方案", "演示", "测试", "交流", "POC", "架构"):
		r.WorkType = "方案交流"
	case contains("部署", "交付", "实施", "验收", "上架"):
		r.WorkType = "项目交付"
	default:
		r.WorkType = "客户拜访"
	}
	r.Result = text
	r.Plan = r.WorkType
	d.Project.NextStep = nextPattern.FindString(text)
	d.Project.ProgressNote = text
	d.Project.RiskNote = riskPattern.FindString(text)
	r.Status = "已闭环"
	if d.Project.NextStep != "" || contains("待确认", "尚未", "还没", "未完成") {
		r.Status = "存在未闭环"
	}
	d.Follow = memoFollow{Content: text, ContactName: contactPattern.FindString(text), FollowType: r.WorkMode}
	for i, w := range []string{"明天", "后天", "下周"} {
		if strings.Contains(d.Project.NextStep, w) {
			days := []int{1, 2, 7}[i]
			if i == 2 {
				_, suffix, _ := strings.Cut(d.Project.NextStep, "下周")
				for j, w := range []string{"一", "二", "三", "四", "五", "六", "日", "天"} {
					if strings.HasPrefix(suffix, w) {
						days = 7 - (int(now.Weekday())+6)%7 + min(j, 6)
						break
					}
				}
			}
			d.Follow.NextFollowDate = now.AddDate(0, 0, days).Format(time.DateOnly)
			break
		}
	}
	return d
}

type memoMatch struct {
	ID, Name, ShortName, CustomerID, Stage string
	Score                                  int
}

// 只从可见记录中匹配全名、简称或编号。等长同名时留给员工确认。
func bestMatch(q *gorm.DB, text string, project bool) (memoMatch, error) {
	extra, code := "short_name", "code"
	if project {
		extra, code = "customer_id,stage", "project_no"
	}
	score := func(col string) string {
		return "CASE WHEN length(" + col + ")>=2 AND strpos(lower(?),lower(" + col + "))>0 THEN length(" + col + ") ELSE 0 END"
	}
	expr := "greatest(" + score("name") + "," + score(code)
	args := []any{text, text}
	if !project {
		expr += "," + score("short_name")
		args = append(args, text)
	}
	rows := []memoMatch{}
	err := q.Select("id,name,"+extra+","+expr+") AS score", args...).Order("score DESC,id").Limit(2).Find(&rows).Error
	if err != nil || len(rows) == 0 || rows[0].Score == 0 || len(rows) > 1 && rows[0].Score == rows[1].Score {
		return memoMatch{}, err
	}
	return rows[0], nil
}

func (m *Module) extractMemo(c *gin.Context) {
	var in struct {
		RawText string `json:"rawText"`
	}
	if !bind(c, &in) {
		return
	}
	text := strings.TrimSpace(in.RawText)
	if text == "" || len(text) > 32768 {
		finish(c, nil, errInvalid)
		return
	}
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	db := m.db(ctx)
	d := draftMemo(text, nowCN())
	var customer, project memoMatch
	var err error
	crm := m.canRead(ctx, u, "basics.customer")
	if crm {
		customer, err = bestMatch(m.visible(db, u, "crm_customers"), text, false)
		if err != nil {
			finish(c, nil, err)
			return
		}
	}
	if m.canRead(ctx, u, "sales.projects") {
		q := m.visible(db, u, "sal_projects")
		if customer.ID != "" {
			q = q.Where("customer_id=?", customer.ID)
		}
		project, err = bestMatch(q, text, true)
		if err != nil {
			finish(c, nil, err)
			return
		}
		if crm && customer.ID == "" && project.CustomerID != "" {
			err = m.visible(db, u, "crm_customers").Select("id,name,short_name").Where("id=?", project.CustomerID).Find(&customer).Error
			if err != nil {
				finish(c, nil, err)
				return
			}
		}
	}
	d.Daily.CustomerID, d.Follow.CustomerID, d.Follow.CustomerName = customer.ID, customer.ID, customer.Name
	d.Daily.CustomerShort = customer.ShortName
	if d.Daily.CustomerShort == "" {
		d.Daily.CustomerShort = customer.Name
	}
	if customer.ID != "" {
		d.Daily.Plan = d.Daily.CustomerShort + " · " + d.Daily.WorkType
	}
	d.Project.ProjectID, d.Project.ProjectName, d.Project.StageHint = project.ID, project.Name, canonicalStage(project.Stage)
	finish(c, d, nil)
}

func (m *Module) commitMemo(c *gin.Context) {
	var d memoDraft
	if !bind(c, &d) {
		return
	}
	if strings.TrimSpace(d.Daily.Result) == "" || d.Follow.CustomerID != "" && d.Daily.CustomerID != "" && d.Follow.CustomerID != d.Daily.CustomerID ||
		d.Follow.NextFollowDate != "" && !validDate(d.Follow.NextFollowDate) || d.Project.ExpectedSignDate != "" && !validDate(d.Project.ExpectedSignDate) {
		finish(c, nil, errInvalid)
		return
	}
	links := reportLinks{CustomerID: d.Follow.CustomerID, ProjectID: d.Project.ProjectID, memo: &d}
	if links.CustomerID == "" {
		links.CustomerID = d.Daily.CustomerID
	}
	id, err := m.saveLinked(c.Request.Context(), shared.CurrentUser(c), d.Daily.ReportInput, &links)
	followID := ""
	if links.CustomerID != "" {
		followID = id
	}
	if errors.Is(err, errDuplicateReport) {
		response.Fail(c, 409, 40901, err.Error())
		return
	}
	finish(c, gin.H{"dailyReportId": id, "customerFollowId": followID, "projectId": links.ProjectID}, err)
}

type reportLinks struct {
	CustomerID      string `json:"customerId,omitempty"`
	ProjectID       string `json:"projectId,omitempty"`
	SourceProjectID string `json:"sourceProjectId,omitempty"`
	memo            *memoDraft
	customerLabel   string
}

func isVisit(kind string) bool {
	switch strings.TrimSpace(kind) {
	case "拜访", "客户拜访", "交流", "方案交流", "技术交流", "谈判", "商务谈判":
		return true
	}
	return false
}

func (m *Module) createLinkedReport(c *gin.Context) {
	var in struct {
		ReportInput
		reportLinks
	}
	if !bind(c, &in) {
		return
	}
	u := shared.CurrentUser(c)
	id, err := m.saveLinked(c.Request.Context(), u, in.ReportInput, &in.reportLinks)
	if errors.Is(err, errDuplicateReport) {
		response.Fail(c, 409, 40901, err.Error())
		return
	}
	if err != nil {
		finish(c, nil, err)
		return
	}
	date, _ := time.Parse(time.DateOnly, in.Date)
	if in.Status == "" {
		in.Status = "跟进中"
	}
	in.Status = statusValue(in.Status)
	if in.customerLabel != "" {
		in.CustomerShort = in.customerLabel
	}
	r := DailyReport{ID: id, Day: date.Day(), Owner: identity(u), ReportInput: in.ReportInput, ReviewStatus: "未批复", SourceProjectID: in.ProjectID}
	r.forPage()
	finish(c, struct {
		DailyReport
		CustomerID string `json:"customerId,omitempty"`
	}{r, in.CustomerID}, nil)
}

func (m *Module) resolveProject(ctx context.Context, u *shared.AuthUser, links *reportLinks) error {
	if links.ProjectID == "" {
		links.ProjectID = links.SourceProjectID
	}
	if links.SourceProjectID != "" && links.SourceProjectID != links.ProjectID {
		return errInvalid
	}
	if links.ProjectID != "" && !m.canRead(ctx, u, "sales.projects") {
		if m.deps.Features != nil && m.deps.Features.IsEnabled(ctx, "sales.projects") {
			return errDenied
		}
		links.ProjectID = ""
	}
	return nil
}

func (m *Module) saveLinked(ctx context.Context, u *shared.AuthUser, in ReportInput, links *reportLinks) (string, error) {
	original := in.WorkMode
	if err := normalizeReport(&in); err != nil {
		return "", err
	}
	if err := m.resolveProject(ctx, u, links); err != nil {
		return "", err
	}
	id := newID("dr")
	err := m.db(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Exec(`INSERT INTO syn_daily_reports
 (id,report_date,report_month,owner_id,owner_name,dept_id,dept_name,work_type,work_mode,customer_short,plan_content,result_content,status,reported_mode,source_project_id)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,nullif(?,'')) ON CONFLICT(owner_id,report_date,source_project_id) DO NOTHING`,
			id, in.Date, in.Date[:7], u.ID, u.Name, u.DeptID, u.Department, in.WorkType, in.WorkMode, in.CustomerShort, in.Plan, in.Result, in.Status, original, links.ProjectID)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return errDuplicateReport
		}
		return m.syncReport(tx, u, id, in, links, false)
	})
	return id, err
}

var errDuplicateReport = errors.New("该项目当日已有日报")

func (m *Module) syncReport(tx *gorm.DB, u *shared.AuthUser, id string, in ReportInput, l *reportLinks, already bool) error {
	ctx := tx.Statement.Context
	visit := isVisit(in.WorkType) || l.memo != nil || already
	var project, customer memoMatch
	if l.ProjectID != "" {
		err := m.visible(tx, u, "sal_projects").Clauses(clause.Locking{Strength: "UPDATE"}).Select("id,customer_id,stage").Where("id=?", l.ProjectID).Take(&project).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return errDenied
		}
		if err != nil {
			return err
		}
		if l.CustomerID != "" && project.CustomerID != "" && l.CustomerID != project.CustomerID {
			return errInvalid
		}
	}
	if !m.canRead(ctx, u, "basics.customer") {
		if l.CustomerID != "" && m.deps.Features != nil && m.deps.Features.IsEnabled(ctx, "basics.customer") {
			return errDenied
		}
		l.CustomerID = ""
	} else {
		q := m.visible(tx, u, "crm_customers").Select("id,name,short_name").Clauses(clause.Locking{Strength: "UPDATE"})
		target := l.CustomerID
		if target == "" {
			target = project.CustomerID
		}
		if target != "" {
			err := q.Where("id=?", target).Find(&customer).Error
			if err != nil {
				return err
			}
			if customer.ID == "" && l.CustomerID != "" {
				return errDenied
			}
		} else if visit && l.memo == nil && strings.TrimSpace(in.CustomerShort) != "" {
			var rows []memoMatch
			key := strings.TrimSpace(in.CustomerShort)
			if err := q.Where("(name=? OR short_name=?)", key, key).Order("id").Limit(2).Find(&rows).Error; err != nil {
				return err
			}
			if len(rows) == 1 {
				customer = rows[0]
			}
		}
		l.CustomerID = customer.ID
	}
	if customer.ID != "" {
		fields := map[string]any{"customer_id": customer.ID}
		if strings.TrimSpace(in.CustomerShort) == "" {
			l.customerLabel = customer.ShortName
			if l.customerLabel == "" {
				l.customerLabel = customer.Name
			}
			fields["customer_short"] = l.customerLabel
		}
		if visit {
			f := memoFollow{Content: in.Result, FollowType: in.WorkMode}
			if l.memo != nil {
				f = l.memo.Follow
			}
			f.CustomerID, f.CustomerName = customer.ID, customer.Name
			if f.Content == "" {
				f.Content = in.Result
			}
			if f.Content == "" {
				f.Content = in.Plan
			}
			raw, err := json.Marshal(f)
			if err != nil {
				return err
			}
			fields["customer_follow_json"] = string(raw)
			// 041 的关注表按人和客户唯一，逐次跟进正文保存在来源日报，取消关注不会删除历史。
			if err := tx.Exec("INSERT INTO crm_customer_follows(user_id,customer_id) VALUES(?,?) ON CONFLICT DO NOTHING", u.ID, customer.ID).Error; err != nil {
				return err
			}
			at, _ := time.ParseInLocation(time.DateOnly, in.Date, china)
			increment := 1
			if already {
				increment = 0
			}
			if err := tx.Exec(`UPDATE crm_customers SET visit_count=visit_count+?,last_visit_at=greatest(last_visit_at,?),
 last_follow_at=greatest(last_follow_at,?),follow_status=CASE WHEN follow_status IN ('待跟进','低活跃') AND ?::timestamptz>=coalesce(last_follow_at,'-infinity') THEN '正常' ELSE follow_status END,updated_at=now() WHERE id=?`, increment, at, at, at, customer.ID).Error; err != nil {
				return err
			}
		}
		if err := tx.Table("syn_daily_reports").Where("id=?", id).Updates(fields).Error; err != nil {
			return err
		}
	}
	if !visit || project.ID == "" {
		return nil
	}
	p := memoProject{ProgressNote: in.Result}
	if l.memo != nil {
		p = l.memo.Project
	}
	if p.ProgressNote == "" {
		p.ProgressNote = in.Result
	}
	if p.ProgressNote == "" {
		p.ProgressNote = in.Plan
	}
	raw, err := json.Marshal(gin.H{"id": id, "date": in.Date, "operator": u.Name, "stage": project.Stage, "content": p.ProgressNote, "plan": p.NextStep, "strategy": p.RiskNote, "stageHint": p.StageHint, "expectedSignDate": p.ExpectedSignDate, "syncDailyReport": true})
	if err != nil {
		return err
	}
	return tx.Exec(`INSERT INTO sal_project_follow_logs(project_id,actor_id,action,content,request_id)
 VALUES(?,?,'follow',?,?)`, project.ID, u.ID, string(raw), "daily:"+id).Error
}
