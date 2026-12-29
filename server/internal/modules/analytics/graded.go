package analytics

import (
	"math"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type gradeMetric struct {
	ID               string   `json:"id"`
	TenantID         string   `json:"-"`
	OrgMode          string   `json:"-"`
	Code             string   `json:"code" binding:"required,max=80"`
	Name             string   `json:"name" binding:"required,max=120"`
	Category         string   `json:"category"`
	PostCategory     string   `json:"postCategory" binding:"oneof=通用 销售 售前 售后 服务专员 商务"`
	ApplicableGrades []string `json:"applicableGrades" binding:"min=1,max=4,dive,oneof=初级 中级 高级 组长" gorm:"serializer:json;type:jsonb"`
	Unit             string   `json:"unit"`
	DefaultWeight    float64  `json:"defaultWeight" binding:"gt=0,lte=100"`
	FormulaDesc      string   `json:"formulaDesc"`
	SourceType       string   `json:"sourceType" binding:"oneof=自动取数 主管评分"`
	IsCustom         bool     `json:"isCustom"`
	Enabled          bool     `json:"enabled"`
}

func (m module) gradeMetrics(c *gin.Context) {
	q := scopedTable(m.db(c), c, "kpi_graded_metrics")
	id := c.Param("id")
	switch c.Request.Method {
	case "GET":
		if post := c.Query("postCategory"); post != "" && post != "全部" {
			q = q.Where("post_category IN ?", []string{"通用", post})
		}
		list := []gradeMetric{}
		if err := q.Order("code").Find(&list).Error; err != nil {
			fail(c, err)
			return
		}
		response.OK(c, list)
		return
	case "DELETE":
		changed(c, q.Where("id=? AND is_custom", id).Delete(&gradeMetric{}), true)
		return
	}
	var v gradeMetric
	if c.ShouldBindJSON(&v) != nil || strings.TrimSpace(v.Code) == "" || strings.TrimSpace(v.Name) == "" {
		fail(c, errInvalid)
		return
	}
	v.ID = id
	v.TenantID = shared.TenantOf(c)
	v.OrgMode = shared.OrgMode(c)
	v.IsCustom = true
	v.Code = strings.ToUpper(strings.TrimSpace(v.Code))
	v.Name = strings.TrimSpace(v.Name)
	if id == "" {
		v.ID = uuid.NewString()
		changed(c, q.Create(&v), v)
		return
	}
	changed(c, q.Where("id=?", id).Select("*").Omit("id", "tenant_id", "org_mode", "is_custom").Updates(&v), v)
}

type gradeItem struct {
	MetricID   string  `json:"metricId" binding:"required"`
	MetricName string  `json:"metricName"`
	Weight     float64 `json:"weight" binding:"gt=0"`
	Target     float64 `json:"target" binding:"gte=0"`
	Actual     float64 `json:"actual" binding:"gte=0"`
	Unit       string  `json:"unit"`
	Score      float64 `json:"score"`
}
type gradeEvaluation struct {
	ID             string      `json:"id"`
	TenantID       string      `json:"-"`
	OrgMode        string      `json:"-"`
	EmpID          string      `json:"empId"`
	EmpName        string      `json:"empName" binding:"required"`
	DeptName       string      `json:"deptName"`
	PostCategory   string      `json:"postCategory" binding:"oneof=销售 售前 售后 服务专员 商务"`
	GradeLevel     string      `json:"gradeLevel" binding:"oneof=初级 中级 高级 组长"`
	PeriodType     string      `json:"periodType"`
	PeriodValue    string      `json:"periodValue"`
	Score          float64     `json:"score"`
	RankNo         int         `json:"rankNo" gorm:"-"`
	Status         string      `json:"status"`
	SupervisorName string      `json:"supervisorName"`
	ApproverName   string      `json:"approverName"`
	DeadlineDate   string      `json:"deadlineDate"`
	Items          []gradeItem `json:"items" binding:"min=1,max=200,dive" gorm:"serializer:json;type:jsonb"`
}

var draftEmployeeID = regexp.MustCompile(`^emp-[0-9]+$`)
var periods = map[string]*regexp.Regexp{
	"月度": regexp.MustCompile(`^[0-9]{4}-(0[1-9]|1[0-2])$`), "季度": regexp.MustCompile(`^[0-9]{4}-Q[1-4]$`),
	"半年": regexp.MustCompile(`^[0-9]{4}-H[12]$`), "年度": regexp.MustCompile(`^[0-9]{4}$`),
}

func (v *gradeEvaluation) calculate(metrics []gradeMetric) error {
	valid := map[string]gradeMetric{}
	for _, m := range metrics {
		if m.Enabled && (m.PostCategory == "通用" || m.PostCategory == v.PostCategory) && slices.Contains(m.ApplicableGrades, v.GradeLevel) {
			valid[m.ID] = m
		}
	}
	var weight, total float64
	for i := range v.Items {
		it := &v.Items[i]
		metric, ok := valid[it.MetricID]
		if !ok || it.Weight <= 0 || it.Actual < 0 || it.Target < 0 {
			return errInvalid
		}
		delete(valid, it.MetricID)
		it.MetricName = metric.Name
		it.Unit = metric.Unit
		it.Score = 85
		if it.Target > 0 {
			it.Score = roundOneDecimal(math.Min(1.15, it.Actual/it.Target) * 100)
		}
		total += it.Score * it.Weight
		weight += it.Weight
	}
	if weight <= 0 || math.IsInf(total, 0) {
		return errInvalid
	}
	v.Score = roundOneDecimal(total / weight)
	return nil
}

func (m module) grades(c *gin.Context) {
	db := m.db(c)
	u := shared.CurrentUser(c)
	people := m.people(db, u)
	if c.Request.Method == "GET" {
		q := scopedTable(db, c, "kpi_graded_evaluations").Where("emp_id IN (?)", people.Select("u.id"))
		for k, col := range map[string]string{"postCategory": "post_category", "gradeLevel": "grade_level", "periodType": "period_type", "periodValue": "period_value"} {
			if val := c.Query(k); val != "" && val != "全部" {
				q = q.Where(col+"=?", val)
			}
		}
		rows := []gradeEvaluation{}
		if err := q.Order("period_value desc,score desc,id").Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		ranks := map[[3]string]int{}
		for i, v := range rows {
			k := [3]string{v.PostCategory, v.PeriodType, v.PeriodValue}
			ranks[k]++
			rows[i].RankNo = ranks[k]
		}
		response.OK(c, rows)
		return
	}
	var v gradeEvaluation
	if c.ShouldBindJSON(&v) != nil || periods[v.PeriodType] == nil || !periods[v.PeriodType].MatchString(v.PeriodValue) {
		fail(c, errInvalid)
		return
	}
	if _, err := time.Parse(time.DateOnly, v.DeadlineDate); err != nil {
		fail(c, errInvalid)
		return
	}
	// The draft form supplies a temporary emp-* id. Resolve a unique, visible employee before saving.
	var users []struct{ ID, Name, DeptName string }
	people = people.Where("u.status='active' AND u.name=?", strings.TrimSpace(v.EmpName))
	if v.EmpID != "" && !draftEmployeeID.MatchString(v.EmpID) {
		people = people.Where("u.id=?", v.EmpID)
	}
	if v.DeptName != "" {
		people = people.Where("u.dept_name=?", v.DeptName)
	}
	if err := people.Limit(2).Find(&users).Error; err != nil {
		fail(c, err)
		return
	}
	if len(users) != 1 {
		response.BadRequest(c, "请核对考核人姓名和部门")
		return
	}
	v.ID = uuid.NewString()
	v.TenantID = shared.TenantOf(c)
	v.OrgMode = shared.OrgMode(c)
	v.EmpID = users[0].ID
	v.EmpName = users[0].Name
	v.DeptName = users[0].DeptName
	v.Status = "考核中"
	v.RankNo = 1
	err := db.Transaction(func(tx *gorm.DB) error {
		ids := []string{}
		for _, it := range v.Items {
			ids = append(ids, it.MetricID)
		}
		var metrics []gradeMetric
		if err := scopedTable(tx, c, "kpi_graded_metrics").Where("id IN ?", ids).Find(&metrics).Error; err != nil {
			return err
		}
		if err := v.calculate(metrics); err != nil {
			return err
		}
		if err := tx.Table("kpi_graded_evaluations").Create(&v).Error; err != nil {
			return err
		}
		var better int64
		err := scopedTable(tx, c, "kpi_graded_evaluations").Where("emp_id IN (?)", m.people(tx, u).Select("u.id")).Where("post_category=? AND period_type=? AND period_value=? AND (score>? OR (score=? AND id<?))", v.PostCategory, v.PeriodType, v.PeriodValue, v.Score, v.Score, v.ID).Count(&better).Error
		v.RankNo += int(better)
		return err
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, v)
}
