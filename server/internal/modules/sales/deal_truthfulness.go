package sales

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// 与策略保存共用项目行锁和事务。按日历日期比较，避免数据库时区影响三天边界。
func recordSlip(tx *gorm.DB, u *shared.AuthUser, p project, changes map[string]any) error {
	next, ok := changes["expected_sign_date"].(time.Time)
	if !ok || !p.StageActive || p.Stage == "4-1" || p.Stage == "lost" || p.ExpectedSignDate == nil {
		return nil
	}
	prev := p.ExpectedSignDate.Format(time.DateOnly)
	if next.AddDate(0, 0, -3).Format(time.DateOnly) <= prev {
		return nil
	}
	changes["last_sign_date_prev"] = prev
	changes["slip_count"] = gorm.Expr("slip_count + 1")
	return writeTrack(tx, u, p.ID, "预签日推迟", gin.H{"previousSignDate": prev, "expectedSignDate": next.Format(time.DateOnly)})
}

type dealEvidence struct {
	ProjectID                                           string
	Large, Commit                                       bool
	Contacts, Visits, Quotes, Tests, Reviews, SlipCount int
	Dismissed                                           string
}
type dealSignal struct {
	Code     string `json:"code"`
	Label    string `json:"label"`
	Severity string `json:"severity"`
	Evidence string `json:"evidence"`
}
type dealAudit struct {
	ProjectID    string       `json:"projectId"`
	TruthScore   int          `json:"truthScore"`
	SlipCount    int          `json:"slipCount"`
	Signals      []dealSignal `json:"signals"`
	CoachActions []string     `json:"coachActions"`
}

func (e dealEvidence) audit() dealAudit {
	a := dealAudit{ProjectID: e.ProjectID, TruthScore: 100, SlipCount: e.SlipCount, Signals: []dealSignal{}}
	dismissed := strings.Split(e.Dismissed, ",")
	add := func(code, label, severity, evidence, action string, cost int) {
		if slices.Contains(dismissed, code) {
			return
		}
		a.Signals = append(a.Signals, dealSignal{code, label, severity, evidence})
		a.TruthScore -= cost
		a.CoachActions = append(a.CoachActions, action)
	}
	if e.Large && e.Contacts < 2 {
		add("SINGLE_THREAD", "单线联系", "high", fmt.Sprintf("仅有 %d 位有效联系人", e.Contacts), "请客户引荐技术负责人和采购决策人，分别确认验收与预算要求。", 30)
	}
	noProgress := e.Commit && e.Visits+e.Quotes+e.Tests+e.Reviews == 0
	if noProgress {
		add("FAKE_COMMIT", "21 天无推进", "high", "近 21 天无上门、报价、测试或拆标记录", "本周与售前一起拜访客户，确认采购意向并提交更新报价。", 40)
	}
	if e.SlipCount >= 2 {
		add("CHRONIC_SLIP", fmt.Sprintf("滑坡 x%d", e.SlipCount), "warn", fmt.Sprintf("预签日已推迟 %d 次", e.SlipCount), "与采购逐项核对审批节点，为每个未决事项约定负责人和截止日。", 30)
	}
	if e.Quotes == 0 && !noProgress {
		a.CoachActions = append(a.CoachActions, "按客户预算准备报价，约定反馈日期。")
	}
	if e.Tests == 0 {
		a.CoachActions = append(a.CoachActions, "请售前与客户确认是否需要测试，列出验收指标。")
	}
	a.CoachActions = append(a.CoachActions, "与客户确认下一次会面时间和参会人。", "核对竞争方案，向决策人确认最重要的选型标准。", "请采购确认合同审核流程和预计签署日期。")[:3]
	return a
}

// 所有来源先按可见项目或客户聚合，避免多张明细表联接造成重复计数。
func (s service) evidence(db *gorm.DB, u *shared.AuthUser, pool, id string) ([]dealEvidence, error) {
	tenant := salesTenant(u)
	visible := s.projects(db, u).Where(projectTenant, tenant).Where("stage_active AND stage NOT IN ('4-1','lost')").
		Select("id,customer_id,slip_count,expected_amount>=300000 AS large,(win_status='必签' OR win_rate>=75) AS commit_flag")
	if pool != "" {
		visible = visible.Where("win_status=?", pool)
	}
	if id != "" {
		visible = visible.Where("id=?", id)
	}
	poc := db.Table("del_pmp_orders AS o").Select("project_id,count(*) AS tests").
		Where("order_type='POC_TEST' AND project_id IN (SELECT id FROM visible) AND created_at BETWEEN now()-interval '21 days' AND now()").
		Where("COALESCE(to_jsonb(o)->>'tenant_id','default')=?", tenant).Group("project_id")
	if !s.deps.Features.IsEnabled(db.Statement.Context, "consign.pmpDelivery") {
		poc = db.Raw("SELECT NULL::text AS project_id,0 AS tests WHERE false")
	}
	var rows []dealEvidence
	err := db.Raw(`WITH visible AS (?),
 contacts AS (SELECT customer_id,count(*) AS contacts FROM crm_customer_contacts c
 WHERE customer_id IN (SELECT customer_id FROM visible) AND btrim(name)<>''
 AND COALESCE(to_jsonb(c)->>'tenant_id','default')=?
 AND status NOT IN ('离职','已离职','失效','已失效','无效','停用','已停用','inactive','resigned')
 GROUP BY customer_id),
 visits AS (SELECT source_project_id AS project_id,count(*) AS visits FROM syn_daily_reports r
 WHERE source_project_id IN (SELECT id FROM visible) AND work_mode='现场上门'
 AND report_date BETWEEN (now() AT TIME ZONE 'Asia/Shanghai')::date-20 AND (now() AT TIME ZONE 'Asia/Shanghai')::date
 AND COALESCE(to_jsonb(r)->>'tenant_id',?)=? GROUP BY source_project_id),
 quotes AS (SELECT project_id,count(*) AS quotes FROM sal_quote_versions
 WHERE project_id IN (SELECT id FROM visible) AND created_at BETWEEN now()-interval '21 days' AND now() GROUP BY project_id),
 tests AS (?),
 reviews AS (SELECT project_id,count(*) AS reviews FROM sal_project_rfp_reviews WHERE tenant_id=?
 AND project_id IN (SELECT id FROM visible) AND created_at BETWEEN now()-interval '21 days' AND now() GROUP BY project_id),
 dismissed AS (SELECT project_id,string_agg(signal_code,',') AS dismissed FROM sal_project_coach_dismissals
 WHERE tenant_id=? AND project_id IN (SELECT id FROM visible) GROUP BY project_id)
 SELECT v.id AS project_id,v.large,v.commit_flag AS "commit",v.slip_count,c.contacts,r.visits,q.quotes,t.tests,b.reviews,d.dismissed
 FROM visible v LEFT JOIN contacts c USING(customer_id) LEFT JOIN visits r ON r.project_id=v.id
 LEFT JOIN quotes q ON q.project_id=v.id LEFT JOIN tests t ON t.project_id=v.id
 LEFT JOIN reviews b ON b.project_id=v.id LEFT JOIN dismissed d ON d.project_id=v.id`, visible, tenant, tenant, tenant, poc, tenant, tenant).Scan(&rows).Error
	return rows, err
}

func (s service) truthfulnessAudit(c *gin.Context) {
	pool := first(c.Query("winStatus"))
	if pool == "全部" {
		pool = ""
	}
	if pool != "" && !validPool(pool) {
		failed(c, invalid("请选择必签、可控或参与"))
		return
	}
	rows, err := s.evidence(s.db(c), shared.CurrentUser(c), pool, "")
	if failed(c, err) {
		return
	}
	out := map[string]dealAudit{}
	for _, e := range rows {
		a := e.audit()
		if len(a.Signals) > 0 || (c.Query("onlyRisky") != "true" && c.Query("onlyRisky") != "1") {
			out[e.ProjectID] = a
		}
	}
	response.OK(c, out)
}

func (s service) coachReview(c *gin.Context) {
	u, id := shared.CurrentUser(c), c.Param("id")
	var in struct{ ActionTitle, DueDate, DismissSignalCode, ManagerNote string }
	if c.ShouldBindJSON(&in) != nil {
		failed(c, invalid("请检查督办内容"))
		return
	}
	title, code, note := first(in.ActionTitle), first(in.DismissSignalCode), first(in.ManagerNote)
	if title == "" && code == "" || code != "" && note == "" {
		failed(c, invalid("请填写计划或风险核实意见"))
		return
	}
	manager := u.IsAdmin || u.IsDeptLead || slices.Contains(u.RoleIDs, "role:director") || slices.Contains(u.RoleIDs, "director")
	if !manager && code != "" {
		response.Forbidden(c, "仅主管可核实风险")
		return
	}
	tenant := salesTenant(u)
	planID := ""
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var p project
		q := s.projects(tx, u).Where(projectTenant, tenant).Where("id=? AND stage_active AND stage NOT IN ('4-1','lost')", id)
		if !manager {
			q = q.Where("owner_id=?", u.ID)
		}
		if err := q.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&p).Error; err != nil {
			return err
		}
		if code != "" {
			rows, err := s.evidence(tx, u, "", id)
			if err != nil {
				return err
			}
			if len(rows) != 1 || !slices.ContainsFunc(rows[0].audit().Signals, func(sig dealSignal) bool { return sig.Code == code }) {
				return invalid("该风险当前不存在")
			}
			if err := tx.Exec(`INSERT INTO sal_project_coach_dismissals(tenant_id,project_id,signal_code,manager_note,reviewed_by)
 VALUES(?,?,?,?,?) ON CONFLICT(tenant_id,project_id,signal_code) DO UPDATE SET manager_note=excluded.manager_note,
 reviewed_by=excluded.reviewed_by,reviewed_at=now()`, tenant, id, code, note, u.ID).Error; err != nil {
				return err
			}
		}
		if title == "" {
			return nil
		}
		due := first(in.DueDate, time.Now().In(businessZone).AddDate(0, 0, 1).Format(time.DateOnly))
		if _, err := time.Parse(time.DateOnly, due); err != nil {
			return invalid("请检查计划日期")
		}
		planID = uuid.NewString()
		plan := map[string]any{"id": planID, "owner_id": p.OwnerID, "owner_name": p.OwnerName, "dept_id": p.DeptID, "dept_name": p.DeptName, "title": title, "content": strings.TrimSpace(p.Name + " " + note), "date": due}
		notification := map[string]any{"id": uuid.NewString(), "user_id": p.OwnerID, "title": "项目跟进提醒", "content": p.Name + " · " + title + " · " + due, "biz_type": "sales.project", "biz_id": id, "link_path": "/application/sales/projectManage"}
		for _, target := range []struct {
			table string
			data  map[string]any
		}{{"syn_work_plans", plan}, {"sys_notifications", notification}} {
			if tx.Migrator().HasColumn(target.table, "tenant_id") {
				target.data["tenant_id"] = tenant
			}
			if err := tx.Table(target.table).Create(target.data).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if !failed(c, err) {
		s.saved(c, "project.coach", id, gin.H{"projectId": id, "planId": planID, "dismissedSignalCode": code, "reviewedAt": time.Now()})
	}
}
