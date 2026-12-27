package hrai

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// 建议只读。人员、薪酬和招聘状态均由相应业务命令确认后变更。
type employeeEvidence struct {
	ID, Name, Track, Title, DeptName, Grade, Dimensions, VendorList, CertList string
	Salary, Score, CompositeScore                                             float64
	Points, Projects                                                          int
}

func (m module) teamEvidence(c *gin.Context, track string) ([]employeeEvidence, error) {
	db := m.db(c)
	projects := m.visibleBusiness(c, "sal_projects", "sales.projects").Where(activeProjects).Select("owner_id,pre_sales_owner_id,delivery_owner_id")
	var people []employeeEvidence
	err := db.Raw(`SELECT a.id,a.name,a.track,a.title,u.dept_name,
        (SELECT base_salary FROM hr_payroll_slips WHERE employee_id=a.id AND month<=current_date ORDER BY month DESC LIMIT 1) salary,
        (SELECT sum(points) FROM hr_contribution_records WHERE employee_id=a.id AND extract(year FROM created_at)=extract(year FROM current_date)) points,
        (SELECT count(*) FROM (?) p WHERE a.id IN (owner_id,pre_sales_owner_id,delivery_owner_id)) projects,
        (SELECT jsonb_agg(DISTINCT vendor_brand)::text FROM hr_employee_certificates WHERE employee_id=a.id AND (issue_date IS NULL OR issue_date<=current_date) AND (expire_date IS NULL OR expire_date>=current_date)) vendor_list,
        (SELECT jsonb_agg(DISTINCT name)::text FROM hr_employee_certificates WHERE employee_id=a.id AND (issue_date IS NULL OR issue_date<=current_date) AND (expire_date IS NULL OR expire_date>=current_date)) cert_list,
        b.dimensions::text,b.composite_score,g.grade,g.score
        FROM hr_employee_archives a JOIN sys_users u ON u.id=a.id
        LEFT JOIN LATERAL (SELECT * FROM hr_competency_assessments WHERE employee_id=a.id AND year=extract(year FROM current_date)) b ON true
        LEFT JOIN LATERAL (SELECT * FROM hr_annual_growth_records WHERE employee_id=a.id AND year=extract(year FROM current_date)) g ON true
        WHERE a.status='active' AND u.status='active' AND (?='' OR a.track=?) ORDER BY b.composite_score DESC NULLS LAST,a.id`, projects, track, track).Scan(&people).Error
	if err != nil {
		return nil, err
	}
	rules, err := loadHR(db)
	if err != nil {
		return nil, err
	}
	for i, p := range people {
		var scores []float64
		if json.Unmarshal([]byte(p.Dimensions), &scores) == nil && len(scores) == 5 {
			people[i].CompositeScore = rules.composite(scores)
		}
	}
	sort.SliceStable(people, func(i, j int) bool { return people[i].CompositeScore > people[j].CompositeScore })
	return people, nil
}
func medianSalary(rows []employeeEvidence) float64 {
	salaries := []float64{}
	for _, r := range rows {
		if r.Salary > 0 {
			salaries = append(salaries, r.Salary)
		}
	}
	if len(salaries) == 0 {
		return 0
	}
	slices.Sort(salaries)
	mid := len(salaries) / 2
	return (salaries[mid] + salaries[(len(salaries)-1)/2]) / 2
}

type roleMold struct {
	Track           string
	BenchmarkScores []float64 `json:"benchmark_scores"`
	DimensionLabels []string  `json:"dimension_labels"`
	CoreVendors     []string  `json:"core_vendors"`
	RequiredCerts   []string  `json:"required_certs"`
}

func getMold(db *gorm.DB, track string, recruiting bool) (roleMold, error) {
	var mold roleMold
	var raw string
	err := db.Raw("SELECT (CASE WHEN ? AND recruitment_snapshot IS NOT NULL THEN recruitment_snapshot ELSE to_jsonb(t) END)::text FROM hr_role_portrait_molds t WHERE track=?", recruiting, track).Row().Scan(&raw)
	if err != nil {
		return mold, gorm.ErrRecordNotFound
	}
	if json.Unmarshal([]byte(raw), &mold) != nil || len(mold.BenchmarkScores) != 5 {
		return mold, errInvalid
	}
	if len(mold.DimensionLabels) != 5 {
		mold.DimensionLabels = []string{"专业能力", "执行能力", "沟通协作", "客户服务", "持续成长"}
	}
	return mold, nil
}
func scoreMap(scores []float64) gin.H {
	out := gin.H{}
	for i, n := range scores {
		out[fmt.Sprintf("d%d", i+1)] = n
	}
	return out
}
func missing(want, have []string) []string {
	out := []string{}
	for _, item := range want {
		if !slices.Contains(have, item) {
			out = append(out, item)
		}
	}
	return out
}

func (m module) talentAdvice(kind string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in struct {
			EmpID, ChangeType, DraftGrade string
			DraftScore                    float64
		}
		if c.ShouldBindJSON(&in) != nil || in.EmpID == "" {
			result(c, nil, errInvalid)
			return
		}
		db := m.db(c)
		var emp struct{ Track string }
		if e := db.Table("hr_employee_archives").Select("track").Where("id=? AND status='active'", in.EmpID).Take(&emp).Error; e != nil {
			result(c, nil, e)
			return
		}
		team, e := m.teamEvidence(c, emp.Track)
		if e != nil {
			result(c, nil, e)
			return
		}
		i := slices.IndexFunc(team, func(p employeeEvidence) bool { return p.ID == in.EmpID })
		if i < 0 {
			result(c, nil, gorm.ErrRecordNotFound)
			return
		}
		p := team[i]
		evidence := fmt.Sprintf("在途项目 %d 个，贡献积分 %d 分，能力综合 %.1f 分。", p.Projects, p.Points, p.CompositeScore)
		switch kind {
		case "retention-merit":
			median := medianSalary(team)
			if median <= 0 || p.Salary <= 0 {
				result(c, nil, gorm.ErrRecordNotFound)
				return
			}
			ratio := math.Round(p.Salary / median * 100)
			band, level := "中位区间", "状态稳健"
			if ratio < 92 {
				band = "偏低分位"
			} else if ratio > 110 {
				band = "高位区间"
			}
			reasons := []string{}
			if ratio < 96 && (p.Grade == "S" || p.Grade == "A") {
				level = "重点保留"
				reasons = append(reasons, "绩效良好，薪资低于同序列中位水平")
			}
			low := map[string]int{"S": 10, "A": 7, "B+": 4}[p.Grade]
			if low > 0 && ratio < 92 {
				low += 2
			}
			if in.ChangeType == "晋升调薪" {
				low += 3
			}
			high := low + 3
			if low == 0 {
				high = 2
			}
			suggested := math.Round(p.Salary*(1+float64(low+high)/200)/100) * 100
			response.OK(c, gin.H{"empId": p.ID, "empName": p.Name, "track": p.Track, "currentSalary": p.Salary, "trackMedianSalary": median, "compaRatioPct": ratio, "bandLabel": band, "retentionLevel": level, "riskReasons": reasons, "suggestedMinPct": low, "suggestedMaxPct": high, "suggestedSalary": suggested, "suggestedHonor": p.Track + "年度贡献奖", "draftReason": evidence})
		case "perf-calibration":
			var warn any
			if p.Grade == "" {
				result(c, nil, gorm.ErrRecordNotFound)
				return
			}
			if math.Abs(in.DraftScore-p.Score) >= 10 || in.DraftGrade != p.Grade {
				warn = gin.H{"tone": "amber", "title": "与已登记绩效存在差异", "detail": fmt.Sprintf("最近一次记录为 %s 级，%.1f 分。", p.Grade, p.Score)}
			}
			response.OK(c, gin.H{"recommendedScore": p.Score, "recommendedGrade": p.Grade, "evidenceSummary": evidence, "draftNote": evidence, "biasWarning": warn})
		default:
			mold, err := getMold(db, p.Track, false)
			if err != nil {
				result(c, nil, err)
				return
			}
			var dims []float64
			if json.Unmarshal([]byte(p.Dimensions), &dims) != nil || len(dims) != 5 {
				result(c, nil, gorm.ErrRecordNotFound)
				return
			}
			hints, focus := []string{}, []string{}
			for j, n := range dims {
				label := mold.DimensionLabels[j]
				hints = append(hints, fmt.Sprintf("%s %.1f 分，岗位基准 %.1f 分", label, n, mold.BenchmarkScores[j]))
				if n < mold.BenchmarkScores[j] {
					focus = append(focus, label)
				}
			}
			if kind == "competency-anchor" {
				action := "专项能力辅导"
				if len(focus) == 0 {
					action = "核心激励保留"
				}
				response.OK(c, gin.H{"suggestedScores": scoreMap(dims), "suggestedAction": action, "draftNote": evidence, "anchorHints": hints})
				return
			}
			mentor := employeeEvidence{}
			for _, person := range team {
				if person.ID != p.ID {
					mentor = person
					break
				}
			}
			if len(focus) == 0 {
				focus = append(focus, mold.DimensionLabels[0])
			}
			cert, vendor := "", ""
			if list := missing(mold.RequiredCerts, parseStringSlice(p.CertList)); len(list) > 0 {
				cert = list[0]
			}
			if list := missing(mold.CoreVendors, parseStringSlice(p.VendorList)); len(list) > 0 {
				vendor = list[0]
			}
			response.OK(c, gin.H{"mentorId": mentor.ID, "mentorName": mentor.Name, "mentorTitle": mentor.Title, "targetCert": cert, "targetVendor": vendor, "focusDimensions": focus, "updatedAt": time.Now().Format(time.DateOnly),
				"milestones": gin.H{"day30": "梳理" + focus[0] + "相关案例及差距", "day60": "完成一个" + p.Track + "岗位实操任务", "day90": "复盘成果并重评" + strings.Join(focus, "、")}})
		}
	}
}
func (m module) minePortrait(c *gin.Context) {
	var in struct{ Track string }
	if c.ShouldBindJSON(&in) != nil || in.Track == "" {
		result(c, nil, errInvalid)
		return
	}
	db := m.db(c)
	mold, e := getMold(db, in.Track, false)
	if e != nil {
		result(c, nil, e)
		return
	}
	team, e := m.teamEvidence(c, in.Track)
	if e != nil {
		result(c, nil, e)
		return
	}
	names, vendors := []string{}, []string{}
	avg := make([]float64, 5)
	for _, p := range team {
		var dims []float64
		if p.Grade != "A" && p.Grade != "S" || json.Unmarshal([]byte(p.Dimensions), &dims) != nil || len(dims) != 5 {
			continue
		}
		for j, v := range dims {
			avg[j] += v
		}
		names = append(names, p.Name)
		for _, v := range parseStringSlice(p.VendorList) {
			if v != "" && !slices.Contains(vendors, v) {
				vendors = append(vendors, v)
			}
		}
	}
	diffs := []gin.H{}
	for j, n := range avg {
		base := mold.BenchmarkScores[j]
		avg[j] = base
		if len(names) > 0 {
			avg[j] = math.Round(n / float64(len(names)))
		}
		diffs = append(diffs, gin.H{"label": mold.DimensionLabels[j], "currentBench": base, "starAvg": avg[j], "recommended": avg[j], "delta": avg[j] - base})
	}
	response.OK(c, gin.H{"track": in.Track, "starNames": names, "recommendedScores": scoreMap(avg), "dimensionDiffs": diffs, "topStarVendors": vendors, "newVendorsToInclude": missing(vendors, mold.CoreVendors), "insightSummary": fmt.Sprintf("纳入 %d 名已有五维评分的 A 或 S 级在岗员工。", len(names))})
}

// 业务权限先于员工匹配。仅返回本年可见记录，接手存量客户和渠道不算新开。
func (m module) contributionEvidence(c *gin.Context, db *gorm.DB, key string, dismissed []string) ([]gin.H, error) {
	out := []gin.H{}
	if m.Perm == nil {
		return out, nil
	}
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	type source struct{ kind, flag, table, dimension, label, fields, filter string }
	sources := []source{
		{"customer", "basics.customer", "crm_customers", "新开客户", "客户档案", "owner_id,name,created_at",
			"NOT EXISTS (SELECT 1 FROM crm_customer_transfer_logs l WHERE l.customer_id=crm_customers.id)"},
		{"channel", "basics.channel", "chn_partners", "新开渠道", "渠道档案", "owner_id,name,created_at",
			"NOT EXISTS (SELECT 1 FROM chn_handover_logs l WHERE l.partner_id=chn_partners.id)"},
		{"project", "sales.projects", "sal_projects", "新增立项", "销售项目", "owner_id,name,created_at",
			"EXISTS (SELECT 1 FROM sal_project_tracks t WHERE t.project_id=sal_projects.id AND t.action IN ('立项','线索转立项') AND t.actor_id=sal_projects.owner_id)"},
		{"presales", "sales.projects", "sal_projects", "产品方案", "售前项目", "pre_sales_owner_id AS owner_id,name,created_at",
			"pre_sales_owner_id<>'' AND EXISTS (SELECT 1 FROM sal_project_products p WHERE p.project_id=sal_projects.id)"},
		{"report", "synergy.dailyReport", "syn_daily_reports", "技术成果", "已批复日报", "owner_id,work_type AS name,report_date AS created_at",
			"status='已闭环' AND review_status='已批复' AND result_content<>'' AND concat_ws(' ',work_type,result_content) ~ '(产品|方案|研发|开发|上线|交付|验收|排障)'"},
	}
	for _, src := range sources {
		prefix := src.kind + ":"
		if key != "" && !strings.HasPrefix(key, prefix) || !m.Features.IsEnabled(ctx, src.flag) {
			continue
		}
		cols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "owner_id", DeptCol: "dept_id"}
		if src.flag == "sales.projects" && !m.Perm.HasAction(ctx, u, src.flag, "view") {
			continue
		}
		if src.flag == "sales.projects" || src.flag == "basics.customer" {
			cols.PreSalesCol, cols.AfterSalesCol, cols.CollabArrayCol = "pre_sales_owner_id", "delivery_owner_id", "collaborators"
		} else if src.kind == "channel" {
			cols.CollabArrayCol = "collaborators"
		}
		visible := m.Perm.ApplyDataScope(db.Table(src.table), u, cols).Select("id," + src.fields).Where(src.filter)
		if key != "" {
			visible = visible.Where("id=?", strings.TrimPrefix(key, prefix))
		}
		q := db.Table("(?) AS v", visible).Joins("JOIN hr_employee_archives a ON a.id=v.owner_id AND a.status='active'").
			Select("a.id,a.name,a.track,v.name title,v.id source,v.created_at::date::text AS day").
			Where("v.created_at>=date_trunc('year',current_date) AND v.created_at<current_date+1").
			Where("NOT EXISTS (SELECT 1 FROM hr_contribution_records r WHERE r.id=concat('oa:',?::text,v.id))", prefix)
		if src.kind == "report" {
			q = q.Where("a.track IN ('售前方案','交付售后','技术开发')")
		}
		if len(dismissed) > 0 {
			q = q.Where("concat(?::text,v.id) NOT IN ?", prefix, dismissed)
		}
		var rows []struct{ ID, Name, Track, Title, Source, Day string }
		if err := q.Order("v.created_at DESC,v.id").Limit(100).Scan(&rows).Error; err != nil {
			return nil, err
		}
		for _, r := range rows {
			out = append(out, gin.H{"key": prefix + r.Source, "empId": r.ID, "empName": r.Name, "track": r.Track,
				"dimension": src.dimension, "title": r.Title, "metricText": r.Day + " · " + src.dimension, "points": 1, "sourceLabel": src.label})
		}
	}
	return out, nil
}

func (m module) discoverContributions(c *gin.Context) {
	var in struct{ DismissedKeys []string }
	if c.ShouldBindJSON(&in) != nil {
		result(c, nil, errInvalid)
		return
	}
	rows, err := m.contributionEvidence(c, m.db(c), "", in.DismissedKeys)
	result(c, rows, err)
}

func (m module) leaveConflict(c *gin.Context) {
	var in struct{ LeaveID string }
	if c.ShouldBindJSON(&in) != nil || in.LeaveID == "" {
		result(c, nil, errInvalid)
		return
	}
	db := m.db(c)
	var leave struct{ EmployeeID string }
	if e := db.Table("hr_leave_requests").Where("id=?", in.LeaveID).Take(&leave).Error; e != nil {
		result(c, nil, e)
		return
	}
	u := shared.CurrentUser(c)
	if !isHR(u) && leave.EmployeeID != u.ID {
		response.Forbidden(c, "仅可查看本人申请")
		return
	}
	var n int
	err := db.Raw(`SELECT count(*) FROM hr_leave_requests a JOIN hr_leave_requests b ON a.id<>b.id AND a.employee_id=b.employee_id AND a.start_date<=b.end_date AND b.start_date<=a.end_date WHERE a.id=? AND b.status<>'rejected'`, in.LeaveID).Row().Scan(&n)
	out := gin.H{"level": "ok", "tag": "日期无冲突", "detail": "未发现同一员工的重叠申请。"}
	if n > 0 {
		out = gin.H{"level": "warn", "tag": "申请重叠", "detail": fmt.Sprintf("与已有的 %d 条申请重叠。", n)}
	}
	result(c, out, err)
}

var numberText = regexp.MustCompile(`[0-9]+(?:\.[0-9]+)?`)

func midpoint(raw string) float64 {
	vals := numberText.FindAllString(raw, 2)
	var sum float64
	for _, v := range vals {
		n, _ := strconv.ParseFloat(v, 64)
		sum += n
	}
	return sum / float64(max(1, len(vals)))
}

func (m module) interviewAdvice(c *gin.Context) {
	var in struct{ CandidateID string }
	if c.ShouldBindJSON(&in) != nil || in.CandidateID == "" {
		result(c, nil, errInvalid)
		return
	}
	db := m.db(c)
	var cand struct{ Track, CandScores, VendorCerts, ExpectedSalaryK string }
	if e := db.Table("hr_candidates").Where("id=?", in.CandidateID).Take(&cand).Error; e != nil {
		result(c, nil, e)
		return
	}
	mold, e := getMold(db, cand.Track, true)
	if e != nil {
		result(c, nil, e)
		return
	}
	var scores []float64
	_ = json.Unmarshal([]byte(cand.CandScores), &scores)
	strengths, gaps, questions := []gin.H{}, []gin.H{}, []gin.H{}
	match := 0.0
	for i, base := range mold.BenchmarkScores {
		label := mold.DimensionLabels[i]
		if len(scores) == 5 {
			v := scores[i]
			match += min(1, v/max(1, base)) * 20
			row := gin.H{"label": label, "score": v, "benchmark": base, "delta": v - base}
			if v >= base {
				strengths = append(strengths, row)
				continue
			}
			gaps = append(gaps, row)
		}
		questions = append(questions, gin.H{"id": fmt.Sprintf("d%d", i+1), "targetDimension": label, "gapLabel": "待面试核实", "question": "请举例说明你在最近项目中如何体现" + label + "。", "verifyPoints": "核对个人职责、关键行动与可验证的结果。"})
	}
	people, e := m.teamEvidence(c, cand.Track)
	if e != nil {
		result(c, nil, e)
		return
	}
	median, expect := medianSalary(people)/1000, midpoint(cand.ExpectedSalaryK)
	tag := "区间合理"
	if median > 0 && expect > median {
		tag = "高于团队中位"
	} else if expect > 0 && expect < median*0.9 {
		tag = "性价比优"
	}
	response.OK(c, gin.H{"matchScore": math.Round(match), "strengths": strengths, "gaps": gaps, "starQuestions": questions, "missingVendors": missing(mold.CoreVendors, parseStringSlice(cand.VendorCerts)), "salaryInsight": gin.H{"trackMedianK": median, "expectedMidK": expect, "tag": tag, "detail": "按同序列员工最近一期基本工资比较。"}})
}

// 仅提取简历中的明确字段，不把原文发送到外部模型。
func (m module) parseResume(c *gin.Context) {
	var in struct{ RawText string }
	if c.ShouldBindJSON(&in) != nil || len(in.RawText) > 64000 || strings.TrimSpace(in.RawText) == "" {
		result(c, nil, errInvalid)
		return
	}
	raw := strings.TrimSpace(in.RawText)
	values := map[string]string{}
	for _, field := range strings.FieldsFunc(raw, func(r rune) bool { return strings.ContainsRune("\r\n；;，,|", r) }) {
		k, v, ok := strings.Cut(strings.ReplaceAll(field, "：", ":"), ":")
		if ok {
			values[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	if values["姓名"] == "" {
		values["姓名"] = values["候选人"]
	}
	if values["毕业院校"] == "" {
		values["毕业院校"] = values["院校"]
	}
	if values["上家公司"] == "" {
		values["上家公司"] = values["上家单位"]
	}
	phone := regexp.MustCompile(`1[3-9][0-9]{9}`).FindString(raw)
	edu := values["学历"]
	for _, s := range []string{"硕士", "本科", "大专"} {
		if strings.Contains(raw, s) {
			edu = s
			break
		}
	}
	title := values["应聘岗位"]
	if title == "" {
		title = values["岗位"]
	}
	track := values["序列"]
	if track == "" {
		switch {
		case strings.Contains(raw, "售前"):
			track = "售前方案"
		case strings.Contains(raw, "交付") || strings.Contains(raw, "售后"):
			track = "交付售后"
		case strings.Contains(raw, "开发"):
			track = "技术开发"
		case strings.Contains(raw, "销售"):
			track = "销售序列"
		default:
			track = "商务职能"
		}
	}
	certs := []string{}
	for _, v := range []string{"华为", "深信服", "华三", "阿里云", "腾讯云", "思科", "安恒", "天融信", "长亭", "IP-guard"} {
		if strings.Contains(values["证书"]+" "+values["原厂认证"], v) {
			certs = append(certs, v)
		}
	}
	years := numberText.FindString(values["工作年限"])
	y, _ := strconv.ParseFloat(years, 64)
	salary := values["期望薪资"]
	money := midpoint(salary)
	if strings.Contains(strings.ToLower(salary), "k") {
		money *= 1000
	}
	if strings.Contains(salary, "万") {
		money *= 10000
	}
	response.OK(c, gin.H{"name": values["姓名"], "phone": phone, "education": edu, "school": values["毕业院校"], "major": values["专业"], "workYears": y, "lastCompany": values["上家公司"], "applyTitle": title, "track": track, "dept": values["部门"], "expectedSalaryK": salary, "baseMonthlySalary": money, "vendorCerts": certs, "certSummary": values["证书"], "resumeSummary": redact(raw), "highlights": certs, "candScores": scoreMap(make([]float64, 5))})
}

type heldCert struct {
	ID, EmployeeID, EmpName, DeptName, Track, Name, VendorBrand, Category, Level, CertNo string
	IssueDate, ExpireDate                                                                *time.Time
}

func activeCerts(db *gorm.DB) ([]heldCert, error) {
	var rows []heldCert
	err := db.Raw(`SELECT c.*,a.name emp_name,a.track,u.dept_name FROM hr_employee_certificates c JOIN hr_employee_archives a ON a.id=c.employee_id JOIN sys_users u ON u.id=a.id WHERE a.status='active' AND u.status='active' ORDER BY c.expire_date,c.id`).Scan(&rows).Error
	return rows, err
}
func (m module) credentialAudit(c *gin.Context) {
	db := m.db(c)
	certs, e := activeCerts(db)
	if e != nil {
		result(c, nil, e)
		return
	}
	rules, e := loadHR(db)
	if e != nil {
		result(c, nil, e)
		return
	}
	alerts, gaps := []gin.H{}, []gin.H{}
	for _, r := range certs {
		if r.ExpireDate == nil {
			continue
		}
		days, _ := expiryWarning(time.Now().In(time.FixedZone("CST", 8*3600)), *r.ExpireDate, rules)
		if days > rules.CertExpiryWarnDays {
			continue
		}
		urgency := "warning"
		if days < 0 {
			urgency = "expired"
		} else if days <= rules.CertExpiryCriticalDays {
			urgency = "critical"
		}
		alerts = append(alerts, gin.H{"empId": r.EmployeeID, "empName": r.EmpName, "dept": r.DeptName, "track": r.Track, "daysLeft": days, "urgency": urgency,
			"cert": gin.H{"id": r.ID, "name": r.Name, "category": r.Category, "vendor": r.VendorBrand, "level": r.Level, "certNo": r.CertNo, "expireDate": r.ExpireDate.Format(time.DateOnly)}})
	}
	var tracks []struct {
		Track, CoreVendors, Assignee string
		TeamCount                    int
	}
	e = db.Raw(`SELECT t.track,t.core_vendors::text,count(a.id) team_count,min(a.name) assignee FROM hr_role_portrait_molds t LEFT JOIN hr_employee_archives a ON a.track=t.track AND a.status='active' GROUP BY t.track,t.core_vendors ORDER BY t.track`).Scan(&tracks).Error
	for _, r := range tracks {
		required := parseStringSlice(r.CoreVendors)
		covered := []string{}
		holders := map[string]bool{}
		for _, cert := range certs {
			if cert.Track != r.Track || cert.VendorBrand == "" {
				continue
			}
			if cert.ExpireDate != nil {
				if n, _ := expiryWarning(time.Now(), *cert.ExpireDate); n < 0 {
					continue
				}
			}
			holders[cert.EmployeeID] = true
			if !slices.Contains(covered, cert.VendorBrand) {
				covered = append(covered, cert.VendorBrand)
			}
		}
		gaps = append(gaps, gin.H{"track": r.Track, "requiredVendors": required, "coveredVendors": covered, "missingVendors": missing(required, covered), "teamCount": r.TeamCount, "holderCount": len(holders), "recommendAssignee": r.Assignee})
	}
	result(c, gin.H{"expiringCerts": alerts, "trackGaps": gaps}, e)
}
func (m module) vendorReadiness(c *gin.Context) {
	var in struct {
		VendorStats []struct {
			Brand                                string
			ContractAmountWan, PipelineAmountWan float64
			CustomerCount                        int
		}
		BaseDateStr string
	}
	if c.ShouldBindJSON(&in) != nil {
		result(c, nil, errInvalid)
		return
	}
	day := time.Now()
	if in.BaseDateStr != "" {
		dt, e := time.Parse(time.DateOnly, in.BaseDateStr)
		if e != nil {
			result(c, nil, errInvalid)
			return
		}
		day = dt
	}
	rules, e := loadHR(m.db(c))
	if e != nil {
		result(c, nil, e)
		return
	}
	certs, e := activeCerts(m.db(c))
	if e != nil {
		result(c, nil, e)
		return
	}
	out := []gin.H{}
	for _, s := range in.VendorStats {
		seen := map[string]bool{}
		names := []string{}
		expiring := 0
		for _, r := range certs {
			if r.IssueDate != nil {
				if days, _ := expiryWarning(day, *r.IssueDate); days > 0 {
					continue
				}
			}
			if !strings.EqualFold(s.Brand, r.VendorBrand) || r.VendorBrand == "" {
				continue
			}
			if r.ExpireDate != nil {
				n, soon := expiryWarning(day, *r.ExpireDate, rules)
				if n < 0 {
					continue
				}
				if soon {
					expiring++
				}
			}
			if !seen[r.EmployeeID] {
				names = append(names, r.EmpName)
				seen[r.EmployeeID] = true
			}
		}
		required := 0
		volume := s.ContractAmountWan + s.PipelineAmountWan
		switch {
		case s.Brand == "华为" || s.Brand == "深信服":
			required = 3
		case volume >= 120 || slices.Contains([]string{"IP-guard", "腾讯云", "阿里云", "安恒", "天融信", "长亭", "华三"}, s.Brand):
			required = 2
		case volume > 0:
			required = 1
		}
		status, advice := "常规生态合作", "暂无持证要求"
		switch {
		case len(names) < required:
			status = "持证缺口待补"
			advice = fmt.Sprintf("还需 %d 人持证", required-len(names))
		case expiring > 0:
			status = "证书临期预警"
			advice = fmt.Sprintf("%d 张证书将在 %d 天内到期", expiring, rules.CertExpiryWarnDays)
		case required > 0:
			status = "金牌保级稳健"
			advice = "有效持证人数达标"
		}
		out = append(out, gin.H{"brand": s.Brand, "contractAmountWan": s.ContractAmountWan, "pipelineAmountWan": s.PipelineAmountWan, "customerCount": s.CustomerCount, "certifiedCount": len(names), "holderNames": names, "requiredCertCount": required, "expiringCount": expiring, "status": status, "advice": advice})
	}
	response.OK(c, out)
}
