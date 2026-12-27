package hrai

import (
	"encoding/json"
	"errors"
	"gorm.io/gorm/clause"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// Only these columns may be assigned by a request. Account status, handover
// and salary changes have separate transactional commands.
type resourceSpec struct {
	path, table, fields string
	talent, private     bool
}

var resources = []resourceSpec{
	{"employees", "hr_employee_archives", "name dept_id track title hire_date education school major work_years previous_company resume_summary", false, false},
	{"candidates", "hr_candidates", "name dept_id track title status resume_summary phone education school major work_years last_company expected_salary_k vendor_certs cert_summary interviewer cand_scores interview_note", false, true},
	{"certificates", "hr_employee_certificates", "employee_id vendor_brand name expire_date category level cert_no issue_date", false, false},
	{"attendance", "hr_attendance_monthly", "employee_id month days", false, false},
	{"leaves", "hr_leave_requests", "employee_id start_date end_date reason status type days approver", false, false},
	{"payroll", "hr_payroll_slips", "employee_id month base_salary net_pay perf_bonus contribution_bonus social_deduction", false, false},
	{"performance", "hr_annual_growth_records", "employee_id year grade score summary", true, false},
	{"competency", "hr_competency_assessments", "employee_id year dimensions composite_score", true, false},
	{"contributions", "hr_contribution_records", "employee_id description points", true, false},
	{"idp", "hr_idp_plans", "employee_id mentor_id day30 day60 day90", true, false},
	{"portraits", "hr_role_portrait_molds", "track traits benchmark_scores mold_name dimension_labels education_req exp_req core_vendors required_certs contribution_standards hiring_traits", true, true},
}

func camel(s string) string {
	parts := strings.Split(s, "_")
	for i := 1; i < len(parts); i++ {
		if len(parts[i]) > 0 {
			parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
		}
	}
	return strings.Join(parts, "")
}

// Read through PostgreSQL JSON so dates, decimals and jsonb arrays retain their types.
// Falls back cleanly to standard GORM scanning on non-Postgres test drivers.
func records(db *gorm.DB) ([]gin.H, error) {
	if db.Dialector.Name() != "postgres" {
		var raw []map[string]any
		err := db.Order("t.id").Find(&raw).Error
		out := make([]gin.H, 0, len(raw))
		for _, row := range raw {
			item := gin.H{}
			for k, v := range row {
				if str, ok := v.(string); ok && (k == "dimensions" || k == "benchmark_scores") {
					var parsed any
					if json.Unmarshal([]byte(str), &parsed) == nil {
						v = parsed
					}
				}
				if b, ok := v.(int64); ok && k == "published" {
					v = b != 0
				}
				item[camel(k)] = v
			}
			out = append(out, item)
		}
		return out, err
	}
	var rows []string
	err := db.Select("to_jsonb(t)::text").Order("t.id").Find(&rows).Error
	out := make([]gin.H, 0, len(rows))
	for _, row := range rows {
		var data map[string]any
		if e := json.Unmarshal([]byte(row), &data); e != nil {
			return nil, e
		}
		item := gin.H{}
		for k, v := range data {
			item[camel(k)] = v
		}
		out = append(out, item)
	}
	return out, err
}

func requestedEmployee(c *gin.Context, u *shared.AuthUser) (string, bool) {
	var target string
	for _, key := range []string{"employeeId", "empId", "userId", "employee_id", "user_id", "id"} {
		for _, v := range c.Request.URL.Query()[key] {
			if v == "" {
				continue
			}
			if !isHR(u) && v != u.ID {
				response.Forbidden(c, "仅可查看本人记录")
				return "", false
			}
			target = v
		}
	}
	if !isHR(u) {
		for _, key := range []string{"deptId", "department", "scope", "orgId", "all"} {
			if v := c.Query(key); v != "" && v != "self" && v != "false" {
				response.Forbidden(c, "仅可查看本人记录")
				return "", false
			}
		}
		target = u.ID
	}
	return target, true
}

func (m module) resource(s resourceSpec) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := shared.CurrentUser(c)
		id := c.Param("id")
		staff := isHR(u)
		read := c.Request.Method == http.MethodGet
		if !staff && !read && s.path != "leaves" {
			response.Forbidden(c, "无权修改")
			return
		}
		target, ok := requestedEmployee(c, u)
		if !ok {
			return
		}
		db := m.db(c)
		q := db.Table(s.table + " AS t")
		if id != "" {
			if s.path == "portraits" && c.FullPath() != "" && strings.Contains(c.FullPath(), "/portrait-molds/") {
				q = q.Where("(t.track=? OR t.id=?)", id, id)
			} else {
				q = q.Where("t.id=?", id)
			}
		}
		if !s.private && target != "" {
			if s.path == "employees" {
				if !staff && id != "" && id != target {
					response.Forbidden(c, "仅可查看本人档案")
					return
				}
				q = q.Where("t.id=?", target)
			} else {
				q = q.Where("t.employee_id=?", target)
			}
		}
		if !staff && s.path == "payroll" {

			q = q.Where("t.published").Order("t.month DESC").Limit(1)
		}
		if read {
			if s.path == "employees" || s.path == "candidates" {
				if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
					q = q.Where("(t.name LIKE ? OR t.title LIKE ?)", "%"+kw+"%", "%"+kw+"%")
				}
				if track := c.Query("track"); track != "" && track != "ALL" {
					q = q.Where("t.track=?", track)
				}
				if s.path == "employees" {
					switch c.Query("status") {
					case "在职", "active":
						q = q.Where("t.status='active'")
					case "试用期":
						q = q.Where("t.status='active' AND t.regular_date IS NULL")
					case "已离职", "resigned":
						q = q.Where("t.status='resigned'")
					}
				} else if stage := c.Query("stage"); stage != "" && stage != "ALL" {
					q = q.Where("t.status=?", candidateStatus(stage))
					if candidateStatus(stage) == "interview" {
						q = q.Where("coalesce(nullif(t.interview_stage,''),'业务一面')=?", stage)
					}
				}
			}
			if month := c.Query("month"); month != "" && (s.path == "payroll" || s.path == "attendance") {
				if _, e := time.Parse("2006-01", month); e != nil {
					response.BadRequest(c, "请检查月份")
					return
				}
				q = q.Where("t.month=?", month+"-01")
			}
			rows, err := m.hrRecords(c, s.table, q)
			if err == nil {
				err = enrichRecords(db, s.path, rows)
			}
			if id != "" && err == nil {
				if len(rows) == 0 && !staff && s.path == "payroll" {
					response.Forbidden(c, "仅可查看本人的已发工资条")
					return
				}
				if len(rows) == 0 {
					response.NotFound(c, "记录不存在")
					return
				}
				response.OK(c, rows[0])
				return
			}
			result(c, rows, err)
			return
		}
		if s.path == "leaves" && staff {
			q = q.Where("status='pending'")
		}
		freezeOnExit := s.path == "certificates" || s.path == "performance" || s.path == "competency" || s.path == "contributions" || s.path == "idp"
		if freezeOnExit {
			q = q.Where("employee_id IN (SELECT id FROM hr_employee_archives WHERE status='active')")
		}
		if s.path == "performance" {
			q = q.Where("archived_at IS NULL")
		}
		if s.path == "candidates" {
			q = q.Where("status <> 'onboarded'")
		}
		if s.path == "employees" {
			q = q.Where("status='active'")
		}
		if !staff {
			q = q.Where("status='pending'")
		}
		if s.path == "payroll" {
			q = q.Where("NOT published")
		}
		if c.Request.Method == http.MethodDelete {
			if s.path == "employees" || s.path == "payroll" {
				response.Forbidden(c, "档案和工资条须保留")
				return
			}
			result(c, gin.H{"id": id}, changed(q.Delete(&map[string]any{})))
			return
		}
		var body map[string]any
		if c.ShouldBindJSON(&body) != nil {
			response.BadRequest(c, "请检查填写内容")
			return
		}
		if body == nil {
			response.BadRequest(c, "请填写记录")
			return
		}
		if s.path == "candidates" && body["resumeKey"] != nil || s.path == "certificates" && body["fileKey"] != nil {
			response.BadRequest(c, "请从档案上传原件")
			return
		}
		if s.path == "candidates" && id != "" && body["status"] != nil && body["status"] != "rejected" {
			result(c, nil, errInvalid)
			return
		}
		if s.path == "employees" && id == "" && (body["employeeId"] == nil || body["baseMonthlySalary"] != nil) {
			m.createEmployee(c, body)
			return
		}
		if s.path == "competency" && id != "" && body["scores"] != nil {
			m.saveScores(c, body)
			return
		}
		if s.path == "leaves" && id != "" && (body["status"] != nil || body["approver"] != nil) {
			result(c, nil, errInvalid)
			return
		}
		if s.path == "leaves" && id == "" {
			if err := resolveLeaveOwner(db, u, body); err != nil {
				result(c, nil, err)
				return
			}
			delete(body, "status")
			delete(body, "approver")
		}
		if s.path == "leaves" && !staff && (body["empId"] != nil && body["empId"] != u.ID || body["empName"] != nil && u.Name != "" && body["empName"] != u.Name) {
			response.Forbidden(c, "仅可提交本人请假")
			return
		}
		if s.path == "employees" && id != "" && body["deptId"] == nil && body["dept"] != nil {
			var ids []string
			if e := db.Table("sys_depts").Where("status='active' AND name=?", body["dept"]).Limit(2).Pluck("id", &ids).Error; e != nil || len(ids) != 1 {
				result(c, nil, errInvalid)
				return
			}
			body["deptId"] = ids[0]
		}
		if s.path == "portraits" && body["hiringTraits"] != nil {
			traits, err := textList(body["hiringTraits"])
			if err != nil {
				result(c, nil, err)
				return
			}
			body["traits"] = strings.Join(traits, "、")
		}
		if s.path == "certificates" && body["vendorBrand"] == nil && body["vendor"] != nil {
			body["vendorBrand"] = body["vendor"]
		}
		if s.path == "attendance" && body["actualDays"] != nil {
			body["days"] = body["actualDays"]
		}
		if s.path == "payroll" || s.path == "attendance" {
			if body["basePay"] != nil {
				body["baseSalary"] = body["basePay"]
			}
			if body["empId"] != nil {
				body["employeeId"] = body["empId"]
			}
			if month, ok := body["month"].(string); ok && len(month) == 7 {
				body["month"] = month + "-01"
			}
		}
		if s.path == "candidates" {
			if body["title"] == nil {
				if title, ok := body["applyTitle"].(string); ok {
					body["title"] = title
				}
			}
			if dept, ok := body["dept"].(string); ok && body["deptId"] == nil {
				var ids []string
				if e := db.Table("sys_depts").Where("name=? AND status='active'", dept).Limit(2).Pluck("id", &ids).Error; e != nil {
					result(c, nil, e)
					return
				}
				if len(ids) != 1 {
					response.BadRequest(c, "请指定招聘部门")
					return
				}
				body["deptId"] = ids[0]
			}
			if id == "" && (body["status"] == "Offer" || body["stage"] == "Offer待入职") {
				body["status"] = "offer"
			}
		}
		values := map[string]any{}
		for _, field := range strings.Fields(s.fields) {
			v, exists := body[camel(field)]
			if !exists {
				continue
			}
			switch field {
			case "composite_score":
				continue
			case "dimensions", "benchmark_scores", "cand_scores":
				scores, err := fiveScores(v)
				if err != nil {
					response.BadRequest(c, "请提供五项 0 到 100 的评分")
					return
				}
				v = asJSON(scores)
				if field == "dimensions" {
					rules, e := loadHR(db)
					if e != nil {
						result(c, nil, e)
						return
					}
					values["composite_score"] = rules.composite(scores)
				}
			case "vendor_certs", "dimension_labels", "core_vendors", "required_certs", "hiring_traits":
				list, err := textList(v)
				if err != nil || field == "dimension_labels" && len(list) != 5 {
					result(c, nil, errInvalid)
					return
				}
				v = asJSON(list)
			case "contribution_standards":
				if _, ok := v.([]any); !ok {
					result(c, nil, errInvalid)
					return
				}
				v = asJSON(v)
			case "expire_date", "issue_date":
				if v == "" {
					v = nil
				}
			}
			values[field] = v
		}
		if !staff {
			delete(values, "approver")
			if emp, ok := values["employee_id"]; ok && emp != u.ID {
				response.Forbidden(c, "仅可提交本人请假")
				return
			}
			delete(values, "status")
			values["employee_id"] = u.ID
		}
		if len(values) == 0 && !(s.path == "employees" && id != "" && body["phone"] != nil) {
			response.BadRequest(c, "请填写记录")
			return
		}
		if s.path == "candidates" || s.path == "portraits" {
			values["updated_at"] = time.Now()
		}
		if s.path == "portraits" && id != "" && db.Dialector.Name() == "postgres" {
			// 首次编辑也保留修改前的招聘口径，直到 HR 确认同步。
			values["recruitment_snapshot"] = gorm.Expr("coalesce(recruitment_snapshot,to_jsonb(t)-'recruitment_snapshot'-'synced_at')")
		}
		if s.path == "payroll" && (values["perf_bonus"] != nil || values["contribution_bonus"] != nil || values["social_deduction"] != nil) {
			values["net_pay"] = nil
		}
		var err error
		if id == "" {
			id = uuid.NewString()
			if s.path == "employees" {
				id, _ = body["employeeId"].(string)
				if id == "" {
					response.BadRequest(c, "请选择在职账号")
					return
				}
				var count int64
				if err = db.Table("sys_users").Where("id=? AND status='active'", id).Count(&count).Error; err != nil || count == 0 {
					result(c, nil, gorm.ErrRecordNotFound)
					return
				}
			}
			values["id"] = id
			if freezeOnExit {
				emp, _ := values["employee_id"].(string)
				err = db.Transaction(func(tx *gorm.DB) error {
					if e := lockActiveArchive(tx, emp); e != nil {
						return e
					}
					return tx.Table(s.table).Create(&values).Error
				})
			} else {
				err = db.Table(s.table).Create(&values).Error
			}
		} else {
			delete(values, "employee_id")
			if s.path == "payroll" {
				delete(values, "base_salary")
				delete(values, "month")
			}
			if len(values) == 0 && !(s.path == "employees" && body["phone"] != nil) {
				response.BadRequest(c, "请填写变更内容")
				return
			}
			if s.path == "employees" {
				err = db.Transaction(func(tx *gorm.DB) error {
					updates := map[string]any{}
					for _, k := range []string{"name", "title", "dept_id"} {
						if val, ok := values[k]; ok {
							updates[k] = val
						}
					}
					if dept, ok := updates["dept_id"]; ok {
						var name string
						if e := tx.Table("sys_depts").Select("name").Where("id=? AND status='active'", dept).Row().Scan(&name); e != nil {
							return errInvalid
						}
						updates["dept_name"] = name
					}
					if phone, ok := body["phone"].(string); ok {
						updates["phone"] = phone
					}
					if len(updates) > 0 {
						updates["updated_at"] = time.Now()
						if e := changed(tx.Table("sys_users").Where("id=? AND status='active'", id).Updates(updates)); e != nil {
							return e
						}
					}
					if len(updates) == 0 && len(values) == 0 {
						return errInvalid
					}
					if len(values) == 0 {
						return nil
					}
					return changed(tx.Table(s.table).Where("id=? AND status='active'", id).Updates(values))
				})
			} else {
				err = changed(q.Updates(values))
			}
		}
		if err == nil && (s.path == "leaves" || s.path == "candidates" || s.path == "portraits") {
			readBack := db.Table(s.table+" AS t").Where("t.id=?", id)
			if s.path == "portraits" {
				readBack = db.Table(s.table+" AS t").Where("t.id=? OR t.track=?", id, id)
			}
			rows, e := records(readBack)
			if e == nil {
				e = enrichRecords(db, s.path, rows)
			}
			if e != nil {
				result(c, nil, e)
				return
			}
			if len(rows) > 0 {
				response.OK(c, rows[0])
				return
			}
		}
		result(c, gin.H{"id": id}, err)
	}
}

func (m module) employee360(c *gin.Context) {
	id, u := c.Param("id"), shared.CurrentUser(c)
	if !isHR(u) && id != u.ID {
		response.Forbidden(c, "仅可查看本人档案")
		return
	}
	db := m.db(c)
	data := gin.H{}
	tables := map[string]string{"milestones": "hr_lifecycle_milestones", "certificates": "hr_employee_certificates", "attendance": "hr_attendance_monthly"}
	if m.Features.IsEnabled(c.Request.Context(), "hr.talent") {
		tables["performance"] = "hr_annual_growth_records"
		tables["competency"] = "hr_competency_assessments"
		tables["contributions"] = "hr_contribution_records"
		tables["idp"] = "hr_idp_plans"
	}
	if isHR(u) {
		tables["salaryAdjustments"] = "hr_salary_honor_logs"
	}
	employees, err := records(db.Table("hr_employee_archives AS t").Where("id=?", id))
	if err == nil && len(employees) == 0 {
		err = gorm.ErrRecordNotFound
	}
	if err != nil {
		result(c, nil, err)
		return
	}
	if err = enrichRecords(db, "employees", employees); err != nil {
		result(c, nil, err)
		return
	}
	for k, v := range employees[0] {
		data[k] = v
	}
	data["employee"] = employees[0]
	for key, table := range tables {
		rows, e := m.hrRecords(c, table, db.Table(table+" AS t").Where("employee_id=?", id))
		if e == nil {
			e = enrichRecords(db, key, rows)
		}
		data[key], err = rows, e
		if err != nil {
			result(c, nil, err)
			return
		}
	}
	response.OK(c, data)
}

func (m module) hrBootstrap(c *gin.Context) {
	u := shared.CurrentUser(c)
	staff := isHR(u)
	talentEnabled := m.Features != nil && m.Features.IsEnabled(c.Request.Context(), "hr.talent")
	db := m.db(c)

	queryScoped := func(table, ownerCol string) ([]gin.H, error) {
		q := db.Table(table + " AS t")
		if !staff {
			q = q.Where("t."+ownerCol+"=?", u.ID)
		}
		return m.hrRecords(c, table, q)
	}

	employees, err := queryScoped("hr_employee_archives", "id")
	if err != nil {
		result(c, nil, err)
		return
	}

	candidates := make([]gin.H, 0)
	if staff && db.Dialector.Name() == "postgres" {
		// 人事可能看不到销售明细，只提示离职时是否必须指定接棒人。
		var owners []string
		if err := db.Raw("SELECT owner_id FROM crm_customers WHERE owner_id<>'' UNION SELECT owner_id FROM sal_projects WHERE " + activeProjects).Scan(&owners).Error; err != nil {
			result(c, nil, err)
			return
		}
		busy := make(map[string]bool, len(owners))
		for _, id := range owners {
			busy[id] = true
		}
		for _, row := range employees {
			id, _ := row["id"].(string)
			row["requiresHandover"] = busy[id]
		}
	}
	if staff {
		candidates, err = records(db.Table("hr_candidates AS t"))
		if err != nil {
			result(c, nil, err)
			return
		}
	}

	attendance, err := queryScoped("hr_attendance_monthly", "employee_id")
	if err != nil {
		result(c, nil, err)
		return
	}

	leaves, err := queryScoped("hr_leave_requests", "employee_id")
	if err != nil {
		result(c, nil, err)
		return
	}

	certificates, err := queryScoped("hr_employee_certificates", "employee_id")
	if err != nil {
		result(c, nil, err)
		return
	}

	milestones, err := queryScoped("hr_lifecycle_milestones", "employee_id")
	if err != nil {
		result(c, nil, err)
		return
	}

	// 非管理员/非 HR（如 SELF_ONLY）严禁返回他人薪资，仅限当前用户本人已发放工资条。
	var payroll []gin.H
	if staff {
		payroll, err = records(db.Table("hr_payroll_slips AS t"))
	} else {
		payroll, err = records(db.Table("hr_payroll_slips AS t").Where("t.employee_id=? AND t.published=?", u.ID, true).Order("t.month DESC").Limit(1))
	}
	if err != nil {
		result(c, nil, err)
		return
	}

	salaryAdjustments := make([]gin.H, 0)
	if staff {
		salaryAdjustments, err = records(db.Table("hr_salary_honor_logs AS t"))
		if err != nil {
			result(c, nil, err)
			return
		}
	}

	performance := make([]gin.H, 0)
	competency := make([]gin.H, 0)
	contributions := make([]gin.H, 0)
	idp := make([]gin.H, 0)
	talentGrid := make([]talentGridRow, 0)
	portraits := make([]gin.H, 0)

	if talentEnabled {
		performance, err = queryScoped("hr_annual_growth_records", "employee_id")
		if err != nil {
			result(c, nil, err)
			return
		}
		competency, err = queryScoped("hr_competency_assessments", "employee_id")
		if err != nil {
			result(c, nil, err)
			return
		}
		contributions, err = queryScoped("hr_contribution_records", "employee_id")
		if err != nil {
			result(c, nil, err)
			return
		}
		idp, err = queryScoped("hr_idp_plans", "employee_id")
		if err != nil {
			result(c, nil, err)
			return
		}
		if staff {
			talentGrid, err = m.loadTalentGrid(db, c.Query("year"))
			if err != nil {
				result(c, nil, err)
				return
			}
			portraits, err = records(db.Table("hr_role_portrait_molds AS t"))
			if err != nil {
				result(c, nil, err)
				return
			}
		}
	}

	for path, rows := range map[string][]gin.H{"employees": employees, "candidates": candidates, "certificates": certificates, "leaves": leaves, "idp": idp, "contributions": contributions, "milestones": milestones, "portraits": portraits} {
		if err = enrichRecords(db, path, rows); err != nil {
			result(c, nil, err)
			return
		}
	}
	roleName := strings.TrimSpace(u.Role)
	if roleName == "" {
		if u.IsAdmin {
			roleName = "系统管理员"
		} else if len(u.RoleIDs) > 0 {
			roleName = u.RoleIDs[0]
		} else {
			roleName = "员工"
		}
	}

	response.OK(c, gin.H{
		"employees":             employees,
		"candidates":            candidates,
		"attendance":            attendance,
		"leaves":                leaves,
		"certificates":          certificates,
		"milestones":            milestones,
		"payroll":               payroll,
		"salaryAdjustments":     salaryAdjustments,
		"performance":           performance,
		"competency":            competency,
		"contributions":         contributions,
		"idp":                   idp,
		"talentGrid":            talentGrid,
		"portraits":             portraits,
		"canManageCompensation": staff,
		"currentUserRole":       roleName,
	})
}

func (m module) releaseAllPayrolls(c *gin.Context) {
	var in struct {
		Month string `json:"month"`
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Month) == "" {
		response.BadRequest(c, "请指定发薪月份")
		return
	}
	db := m.db(c)
	q := db.Table("hr_payroll_slips").Where("published = ?", false)
	month := strings.TrimSpace(in.Month)
	if month != "" {
		if _, err := time.Parse("2006-01", month); err != nil {
			response.BadRequest(c, "请检查月份格式")
			return
		}
		q = q.Where("month = ?", month+"-01")
	}
	res := q.Updates(map[string]any{
		"net_pay":   netPayExpr(m.db(c)),
		"published": true,
	})
	if res.Error != nil {
		result(c, nil, res.Error)
		return
	}
	response.OK(c, gin.H{
		"released":      true,
		"month":         month,
		"releasedCount": res.RowsAffected,
	})
}

func (m module) releaseSinglePayroll(c *gin.Context) {
	id := c.Param("id")
	res := m.db(c).Table("hr_payroll_slips").Where("id = ? AND NOT published", id).Updates(map[string]any{
		"net_pay":   netPayExpr(m.db(c)),
		"published": true,
	})
	if err := changed(res); err != nil {
		result(c, nil, err)
		return
	}
	response.OK(c, gin.H{"id": id, "status": "已发放", "published": true})
}

func (m module) recordSalaryOrHonor(c *gin.Context) {
	var in struct {
		EmployeeID  string   `json:"employeeId"`
		EmpID       string   `json:"empId"`
		ChangeType  string   `json:"changeType"`
		NewSalary   *float64 `json:"newSalary"`
		AfterSalary *float64 `json:"afterSalary"`
		HonorTitle  string   `json:"honorTitle"`
		Reason      string   `json:"reason"`
		Confirmed   bool     `json:"confirmed"`
	}
	if c.ShouldBindJSON(&in) != nil || !in.Confirmed {
		response.BadRequest(c, "请确认薪酬或荣誉变动")
		return
	}
	empID := strings.TrimSpace(in.EmployeeID)
	if empID == "" {
		empID = strings.TrimSpace(in.EmpID)
	}
	newSalary := in.NewSalary
	if newSalary == nil {
		newSalary = in.AfterSalary
	}
	reason := strings.TrimSpace(in.Reason)
	if empID == "" || reason == "" {
		response.BadRequest(c, "请填写员工和变动原因")
		return
	}
	honor := in.ChangeType == "荣誉表彰"
	if honor && (strings.TrimSpace(in.HonorTitle) == "" || newSalary != nil) || !honor && newSalary == nil {
		result(c, nil, errInvalid)
		return
	}
	if newSalary != nil && *newSalary < 0 {
		response.BadRequest(c, "薪资金额不能为负")
		return
	}
	id := uuid.NewString()
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if err := lockActiveArchive(tx, empID); err != nil {
			return err
		}
		var slip struct {
			ID         string
			BaseSalary float64
			Published  bool
		}
		slipErr := tx.Table("hr_payroll_slips").Clauses(clause.Locking{Strength: "UPDATE"}).Where("employee_id=?", empID).Order("month DESC").Take(&slip).Error
		prevSalary := slip.BaseSalary
		targetSalary := prevSalary
		if newSalary != nil {
			targetSalary = *newSalary
		}
		if slipErr != nil && !(honor && errors.Is(slipErr, gorm.ErrRecordNotFound)) {
			return slipErr
		}
		if !honor && slip.Published {
			return errConflict
		}
		logReason := reason
		if title := strings.TrimSpace(in.HonorTitle); title != "" {
			logReason = title + "：" + reason
		}
		if e := tx.Exec(
			"INSERT INTO hr_salary_honor_logs(id,employee_id,previous_salary,new_salary,reason,confirmed_by,change_type,honor_title) VALUES(?,?,?,?,?,?,?,?)",
			id, empID, prevSalary, targetSalary, logReason, shared.CurrentUser(c).ID, in.ChangeType, in.HonorTitle,
		).Error; e != nil {
			return e
		}
		if newSalary != nil && slipErr == nil && !slip.Published {
			if e := changed(tx.Exec("UPDATE hr_payroll_slips SET base_salary=?,net_pay=NULL WHERE id=? AND NOT published", *newSalary, slip.ID)); e != nil {
				return e
			}
		}
		ev := "薪酬调整"
		if strings.Contains(in.ChangeType, "荣誉") {
			ev = "年度表彰"
		}
		return milestone(tx, empID, ev)
	})
	result(c, gin.H{"id": id, "empId": empID, "changeType": in.ChangeType}, err)
}
