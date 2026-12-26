package hrai

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m module) onboard(c *gin.Context) {
	var in offer
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请检查账号、密码和基本工资")
		return
	}
	if in.Employee != nil {
		in.Username, in.BaseSalary = in.Employee.Username, in.Employee.BaseSalary
	}
	if strings.TrimSpace(in.Username) == "" || in.BaseSalary == nil {
		response.BadRequest(c, "请填写账号和基本工资")
		return
	}
	// The HR client may omit the initial password. Only the existing admin
	// reset flow may then provision a usable password.
	resetRequired := in.Password == ""
	if resetRequired {
		in.Password = uuid.NewString()
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		response.BadRequest(c, "请检查密码长度")
		return
	}
	id := "user:" + uuid.NewString()
	err = m.db(c).Transaction(func(tx *gorm.DB) error {
		var person candidate
		if e := tx.Table("hr_candidates").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", c.Param("id")).Take(&person).Error; e != nil {
			return e
		}
		if !strings.EqualFold(person.Status, "offer") {
			return errConflict
		}
		role := map[string]string{"销售序列": "sales", "售前方案": "presales", "交付售后": "delivery", "技术开发": "development"}[person.Track]
		roles := []string{}
		if role != "" {
			roles = append(roles, "role:"+role)
		}
		roleIDs, _ := json.Marshal(roles)
		if e := tx.Exec(`INSERT INTO sys_users(id,username,password_hash,name,dept_id,dept_name,title,role_ids)
 VALUES(?,?,?,?,?,coalesce((SELECT name FROM sys_depts WHERE id=?),''),?,?::jsonb)`,
			id, strings.TrimSpace(in.Username), string(hash), person.Name, person.DeptID, person.DeptID, person.Title, string(roleIDs)).Error; e != nil {
			return e
		}
		if e := tx.Exec("INSERT INTO hr_employee_archives(id,name,dept_id,track,title) VALUES(?,?,?,?,?)", id, person.Name, person.DeptID, person.Track, person.Title).Error; e != nil {
			return e
		}
		if e := tx.Exec("INSERT INTO hr_attendance_monthly(id,employee_id) VALUES(?,?)", uuid.NewString(), id).Error; e != nil {
			return e
		}
		if e := tx.Exec("INSERT INTO hr_payroll_slips(id,employee_id,base_salary) VALUES(?,?,?)", uuid.NewString(), id, *in.BaseSalary).Error; e != nil {
			return e
		}
		if e := milestone(tx, id, "入职"); e != nil {
			return e
		}
		return changed(tx.Exec("UPDATE hr_candidates SET status='onboarded',employee_id=? WHERE id=?", id, c.Param("id")))
	})
	result(c, gin.H{"employeeId": id, "candId": c.Param("id"), "passwordResetRequired": resetRequired}, err)
}

func milestone(tx *gorm.DB, id, event string) error {
	return tx.Exec("INSERT INTO hr_lifecycle_milestones(id,employee_id,event) VALUES(?,?,?)", uuid.NewString(), id, event).Error
}

const activeProjects = "stage_active AND stage NOT IN ('lost','4-1')"

func (m module) offboard(c *gin.Context) {
	var in struct{ SuccessorID, SuccessorName string }
	id := c.Param("id")
	if c.ShouldBindJSON(&in) != nil || (in.SuccessorID == "" && strings.TrimSpace(in.SuccessorName) == "") || id == in.SuccessorID || id == shared.CurrentUser(c).ID {
		response.BadRequest(c, "请选择其他在职接棒人")
		return
	}
	ctx := c.Request.Context()
	data := gin.H{"successorId": in.SuccessorID}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		q := tx.Table("sys_users").Select("id,name,dept_id,dept_name").Where("status='active' AND role_ids @> '[\"role:sales\"]'::jsonb")
		if in.SuccessorID != "" {
			q = q.Where("id=?", in.SuccessorID)
		}
		if in.SuccessorName != "" {
			q = q.Where("name=?", strings.TrimSpace(in.SuccessorName))
		}
		var candidates []successor
		if e := q.Clauses(clause.Locking{Strength: "UPDATE"}).Limit(2).Find(&candidates).Error; e != nil {
			return e
		}
		if len(candidates) == 0 {
			return gorm.ErrRecordNotFound
		}
		if len(candidates) != 1 || candidates[0].ID == id {
			return errInvalid
		}
		next := candidates[0]
		data["successorId"] = next.ID
		data["empId"] = id
		if e := changed(tx.Exec("UPDATE sys_users SET status='resigned',updated_at=now() WHERE id=? AND status='active'", id)); e != nil {
			return e
		}
		if e := changed(tx.Exec("UPDATE hr_employee_archives SET status='resigned',offboard_date=current_date,successor_id=? WHERE id=? AND status='active'", next.ID, id)); e != nil {
			return e
		}
		if e := milestone(tx, id, "离职交接"); e != nil {
			return e
		}
		owner := map[string]any{"owner_id": next.ID, "owner_name": next.Name, "dept_id": next.DeptID, "dept_name": next.DeptName, "updated_at": gorm.Expr("now()")}
		customers := tx.Table("crm_customers").Where("owner_id=?", id).Updates(owner)
		if customers.Error != nil {
			return customers.Error
		}
		projects := tx.Table("sal_projects").Where("owner_id=?", id).Where(activeProjects).Updates(owner)
		if projects.Error != nil {
			return projects.Error
		}
		data["handedOverCount"] = customers.RowsAffected
		data["customers"], data["projects"] = customers.RowsAffected, projects.RowsAffected
		var sessions []string
		if e := tx.Raw("UPDATE sys_auth_sessions SET revoked=true WHERE user_id=? AND NOT revoked RETURNING id", id).Scan(&sessions).Error; e != nil {
			return e
		}
		// The shared writer logs errors without returning them. Verify this exact
		// append inside the same transaction before invalidating any Redis keys.
		ref := uuid.NewString()
		data["handoverId"] = ref
		org.NewAuditService(tx).Record(ctx, shared.CurrentUser(c), "hr", "offboard-handover", id, data, c.ClientIP())
		var recorded bool
		if e := tx.Raw("SELECT EXISTS(SELECT 1 FROM sys_audit_logs WHERE target_id=? AND detail->>'handoverId'=?)", id, ref).Row().Scan(&recorded); e != nil {
			return e
		}
		if !recorded {
			return errors.New("handover audit missing")
		}
		if len(sessions) == 0 {
			return nil
		}
		if m.Redis == nil || m.Cfg == nil || m.Cfg.RedisKeyPrefix != "zhonganoa:" {
			return errors.New("session store unavailable")
		}
		for i, sid := range sessions {
			sessions[i] = m.RedisKey("session:" + sid)
		}
		return m.Redis.Del(ctx, sessions...).Err()
	})
	result(c, data, err)
}

func (m module) salaryHistory(c *gin.Context) {
	q := m.db(c).Table("hr_salary_honor_logs AS t")
	if id := c.Query("employeeId"); id != "" {
		q = q.Where("employee_id=?", id)
	}
	rows, err := records(q)
	result(c, rows, err)
}

func (m module) adjust(c *gin.Context) {
	var in struct {
		EmployeeID string   `json:"employeeId" binding:"required"`
		NewSalary  *float64 `json:"newSalary" binding:"required,gte=0"`
		Reason     string   `json:"reason" binding:"required"`
		Confirmed  bool     `json:"confirmed" binding:"required"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请填写调薪原因并确认")
		return
	}
	id := uuid.NewString()
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var slip struct {
			ID         string
			BaseSalary float64
		}
		if e := tx.Table("hr_payroll_slips").Where("employee_id=? AND NOT published AND month=date_trunc('month',current_date)", in.EmployeeID).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&slip).Error; e != nil {
			return e
		}
		if e := tx.Exec("INSERT INTO hr_salary_honor_logs(id,employee_id,previous_salary,new_salary,reason,confirmed_by) VALUES(?,?,?,?,?,?)", id, in.EmployeeID, slip.BaseSalary, *in.NewSalary, in.Reason, shared.CurrentUser(c).ID).Error; e != nil {
			return e
		}
		if e := changed(tx.Exec("UPDATE hr_payroll_slips SET base_salary=? WHERE id=?", *in.NewSalary, slip.ID)); e != nil {
			return e
		}
		return milestone(tx, in.EmployeeID, "薪酬调整")
	})
	result(c, gin.H{"id": id}, err)
}

func gridPosition(grade string, score float64) string {
	perf, comp := "low", "low"
	switch grade {
	case "S", "A":
		perf = "high"
	case "B+":
		perf = "mid"
	}
	if score >= 89 {
		comp = "high"
	} else if score >= 78 {
		comp = "mid"
	}
	return perf + "-" + comp
}

func (m module) loadTalentGrid(db *gorm.DB, yearParam string) ([]talentGridRow, error) {
	var rows []talentGridRow
	var err error
	if db.Dialector.Name() == "postgres" {
		err = db.Raw(`SELECT a.id employee_id,a.name,g.grade,b.composite_score FROM hr_employee_archives a
 JOIN hr_annual_growth_records g ON g.employee_id=a.id JOIN hr_competency_assessments b ON b.employee_id=a.id AND b.year=g.year
 WHERE a.status='active' AND g.year=coalesce(nullif(?,'')::int,extract(year FROM current_date)) ORDER BY a.id`, yearParam).Scan(&rows).Error
	} else {
		year := time.Now().Year()
		if y := strings.TrimSpace(yearParam); y != "" {
			if parsed, e := strconv.Atoi(y); e == nil {
				year = parsed
			}
		}
		err = db.Raw(`SELECT a.id AS employee_id,a.name,g.grade,b.composite_score FROM hr_employee_archives a
 JOIN hr_annual_growth_records g ON g.employee_id=a.id JOIN hr_competency_assessments b ON b.employee_id=a.id AND b.year=g.year
 WHERE a.status='active' AND g.year=? ORDER BY a.id`, year).Scan(&rows).Error
	}
	if rows == nil {
		rows = make([]talentGridRow, 0)
	}
	for i, r := range rows {
		rows[i].CellID = gridPosition(r.Grade, r.CompositeScore)
	}
	return rows, err
}

func (m module) grid(c *gin.Context) {
	rows, err := m.loadTalentGrid(m.db(c), c.Query("year"))
	result(c, rows, err)
}

func expiryWarning(today, expiry time.Time) (int, bool) {
	date := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	days := int(date(expiry).Sub(date(today)).Hours() / 24)
	return days, days >= 0 && days <= 120
}
func advice(c *gin.Context, items any, basis string, err error) {
	result(c, gin.H{"items": items, "basis": basis, "requiresHumanConfirmation": true}, err)
}
func (m module) radar(c *gin.Context) {
	var rows []certificate
	db := m.db(c).Table("hr_employee_certificates AS cert").Select("cert.employee_id,cert.name,cert.vendor_brand,cert.expire_date").
		Joins("JOIN hr_employee_archives a ON a.id=cert.employee_id AND a.status='active'")
	if brand := c.Query("vendorBrand"); brand != "" {
		db = db.Where("cert.vendor_brand=?", brand)
	}
	err := db.Order("cert.expire_date,cert.id").Find(&rows).Error
	now := time.Now().In(time.FixedZone("CST", 8*3600))
	for i, r := range rows {
		rows[i].DaysLeft, rows[i].Warning = expiryWarning(now, r.ExpireDate)
	}
	advice(c, rows, "在职员工原厂证书在到期前 120 天内预警，负数表示已过期", err)
}

func (m module) recommend(kind string) gin.HandlerFunc {
	return func(c *gin.Context) {
		tracks := []string{"销售序列", "售前方案", "交付售后"}
		source := shared.CurrentUser(c).ID
		switch kind {
		case "delivery-dispatch-recommend":
			tracks = []string{"交付售后"}
		case "offboard-successor-recommend":
			tracks = []string{"销售序列"}
			if id := c.Query("employeeId"); id != "" {
				source = id
			}
		}
		var rows []recommendation
		deliveryLoad := "0"
		if kind == "delivery-dispatch-recommend" && m.Features.IsEnabled(c.Request.Context(), "consign.pmpDelivery") {
			deliveryLoad = "(SELECT count(*) FROM del_pmp_orders d WHERE d.tech_lead_id=a.id AND d.pmp_stage<>'完成')"
		}
		brand := c.Query("vendorBrand")
		err := m.db(c).Raw(`SELECT a.id employee_id,a.name,a.track,coalesce(a.dept_id=(SELECT dept_id FROM sys_users WHERE id=?),false) same_dept,
 (SELECT count(*) FROM hr_employee_certificates e WHERE e.employee_id=a.id AND expire_date>=current_date AND (?='' OR vendor_brand=?)) certificates,
 (SELECT count(*) FROM sal_projects p WHERE `+activeProjects+` AND a.id IN (owner_id,pre_sales_owner_id,delivery_owner_id)) projects, `+deliveryLoad+` deliveries
 FROM hr_employee_archives a JOIN sys_users u ON u.id=a.id WHERE a.status='active' AND u.status='active'
 AND a.track IN ? AND (?<>'offboard-successor-recommend' OR (a.id<>? AND u.role_ids @> '["role:sales"]'::jsonb))
 AND NOT EXISTS(SELECT 1 FROM hr_leave_requests l WHERE l.employee_id=a.id AND l.status='approved' AND current_date BETWEEN start_date AND end_date)
 ORDER BY a.id`, source, brand, brand, tracks, kind, source).Scan(&rows).Error
		for i, r := range rows {
			score := 50 + min(r.Certificates, 3)*10 - min(r.Projects+r.Deliveries, 10)*4
			if r.SameDept {
				score += 20
			}
			rows[i].Score = float64(score)
			rows[i].Reasons = []string{r.Track, fmt.Sprintf("有效证书 %d 张", r.Certificates), fmt.Sprintf("在途项目 %d 个", r.Projects)}
			if kind == "delivery-dispatch-recommend" {
				rows[i].Reasons = append(rows[i].Reasons, fmt.Sprintf("在办交付单 %d 个", r.Deliveries))
			}
			if r.SameDept {
				rows[i].Reasons = append(rows[i].Reasons, "同部门")
			}
		}
		sort.SliceStable(rows, func(i, j int) bool { return rows[i].Score > rows[j].Score })
		advice(c, rows, "基础 50 分，同部门加 20 分，每张有效证书加 10 分（上限 30），每个在途项目或交付单减 4 分（上限 40）", err)
	}
}

func (m module) roi(c *gin.Context) {
	var rows []struct {
		EmployeeID string   `json:"employeeId"`
		AnnualCost float64  `json:"annualCost"`
		Received   float64  `json:"received"`
		ROI        *float64 `json:"roi"`
	}
	db := m.db(c)
	var err error
	if db.Dialector.Name() == "postgres" {
		err = db.Raw(`SELECT a.id employee_id,p.base_salary*12 annual_cost,
 coalesce((SELECT sum(received_amount) FROM com_sales_contracts WHERE owner_id=a.id AND created_at>=date_trunc('year',current_date)),0) received
 FROM hr_employee_archives a JOIN LATERAL (SELECT base_salary FROM hr_payroll_slips WHERE employee_id=a.id AND month<=current_date ORDER BY month DESC LIMIT 1) p ON true
 WHERE a.status='active' ORDER BY a.id`).Scan(&rows).Error
	} else {
		err = db.Raw(`SELECT a.id AS employee_id,
 coalesce((SELECT base_salary FROM hr_payroll_slips WHERE employee_id=a.id ORDER BY month DESC LIMIT 1), 0)*12 AS annual_cost,
 coalesce((SELECT sum(received_amount) FROM com_sales_contracts WHERE owner_id=a.id), 0) AS received
 FROM hr_employee_archives a
 WHERE a.status='active' AND EXISTS (SELECT 1 FROM hr_payroll_slips WHERE employee_id=a.id)
 ORDER BY a.id`).Scan(&rows).Error
	}
	if rows == nil {
		rows = make([]struct {
			EmployeeID string   `json:"employeeId"`
			AnnualCost float64  `json:"annualCost"`
			Received   float64  `json:"received"`
			ROI        *float64 `json:"roi"`
		}, 0)
	}
	for i, r := range rows {
		if r.AnnualCost > 0 {
			ratio := math.Round(r.Received/r.AnnualCost*100) / 100
			rows[i].ROI = &ratio
		}
	}
	advice(c, rows, "本年新签合同实收金额 ÷ 最近月基本工资的 12 倍，成本为零时不计算", err)
}
