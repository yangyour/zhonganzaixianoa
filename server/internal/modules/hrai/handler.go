package hrai

import (
	"encoding/json"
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
	{"employees", "hr_employee_archives", "name dept_id track title hire_date", false, false},
	{"candidates", "hr_candidates", "name dept_id track title status resume_key", false, true},
	{"certificates", "hr_employee_certificates", "employee_id vendor_brand name expire_date file_key", false, false},
	{"attendance", "hr_attendance_monthly", "employee_id month days", false, false},
	{"leaves", "hr_leave_requests", "employee_id start_date end_date reason status", false, false},
	{"payroll", "hr_payroll_slips", "employee_id month base_salary net_pay published", false, false},
	{"performance", "hr_annual_growth_records", "employee_id year grade score summary", true, false},
	{"competency", "hr_competency_assessments", "employee_id year dimensions composite_score", true, false},
	{"contributions", "hr_contribution_records", "employee_id description points", true, false},
	{"idp", "hr_idp_plans", "employee_id mentor_id day30 day60 day90", true, false},
	{"portraits", "hr_role_portrait_molds", "track traits benchmark_scores", true, true},
}

func camel(s string) string {
	parts := strings.Split(s, "_")
	for i := 1; i < len(parts); i++ {
		parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
	}
	return strings.Join(parts, "")
}

// Read through PostgreSQL JSON so dates, decimals and jsonb arrays retain their types.
func records(db *gorm.DB) ([]gin.H, error) {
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
			q = q.Where("t.id=?", id)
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

			q = q.Where("published")
		}
		if read {
			if month := c.Query("month"); month != "" && (s.path == "payroll" || s.path == "attendance") {
				if _, e := time.Parse("2006-01", month); e != nil {
					response.BadRequest(c, "请检查月份")
					return
				}
				q = q.Where("t.month=?", month+"-01")
			}
			rows, err := records(q)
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
			if body["status"] == "Offer" || body["stage"] == "Offer待入职" {
				body["status"] = "offer"
			}
		}
		values := map[string]any{}
		for _, field := range strings.Fields(s.fields) {
			v, exists := body[camel(field)]
			if !exists {
				continue
			}
			if field == "dimensions" || field == "benchmark_scores" {
				scores, ok := v.([]any)
				if !ok || len(scores) != 5 {
					response.BadRequest(c, "请提供五项评分")
					return
				}
				for _, score := range scores {
					if n, ok := score.(float64); !ok || n < 0 || n > 100 {
						response.BadRequest(c, "评分须在 0 到 100 之间")
						return
					}
				}
				raw, _ := json.Marshal(v)
				v = string(raw)
			}
			values[field] = v
		}
		if !staff {
			if emp, ok := values["employee_id"]; ok && emp != u.ID {
				response.Forbidden(c, "仅可提交本人请假")
				return
			}
			delete(values, "status")
			values["employee_id"] = u.ID
		}
		if len(values) == 0 {
			response.BadRequest(c, "请填写记录")
			return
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
			err = db.Table(s.table).Create(&values).Error
		} else {
			delete(values, "employee_id")
			if s.path == "payroll" {
				delete(values, "base_salary")
				delete(values, "month")
			}
			if len(values) == 0 {
				response.BadRequest(c, "请填写变更内容")
				return
			}
			err = changed(q.Updates(values))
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
	data["employee"] = employees[0]
	for key, table := range tables {
		data[key], err = records(db.Table(table+" AS t").Where("employee_id=?", id))
		if err != nil {
			result(c, nil, err)
			return
		}
	}
	response.OK(c, data)
}
