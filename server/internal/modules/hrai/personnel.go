package hrai

import (
	"encoding/json"

	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/modules/analytics"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func netPayExpr(db *gorm.DB) clause.Expr {
	if db.Dialector.Name() == "sqlite" && !db.Migrator().HasColumn("hr_payroll_slips", "perf_bonus") {
		return gorm.Expr("COALESCE(net_pay,base_salary)")
	}
	return gorm.Expr("coalesce(net_pay,base_salary+perf_bonus+contribution_bonus-social_deduction)")
}

func asJSON(v any) string { raw, _ := json.Marshal(v); return string(raw) }
func textList(v any) ([]string, error) {
	var out []string
	if json.Unmarshal([]byte(asJSON(v)), &out) != nil || out == nil {
		return nil, errInvalid
	}
	return out, nil
}
func fiveScores(v any) ([]float64, error) {
	if m, ok := v.(map[string]any); ok {
		v = []any{m["d1"], m["d2"], m["d3"], m["d4"], m["d5"]}
	}
	data, ok := v.([]any)
	if !ok || len(data) != 5 {
		return nil, errInvalid
	}
	out := make([]float64, 5)
	for i, d := range data {
		n, ok := d.(float64)
		if !ok || n < 0 || n > 100 {
			return nil, errInvalid
		}
		out[i] = n
	}
	return out, nil
}

var stages = []string{"简历初筛", "HR沟通", "业务一面", "业务二面", "Offer待入职", "已入职"}

func candidateStatus(stage string) string {
	switch stage {
	case "简历初筛":
		return "applied"
	case "HR沟通", "业务一面", "业务二面":
		return "interview"
	case "Offer待入职":
		return "offer"
	case "已入职":
		return "onboarded"
	}
	return stage
}
func candidateStage(status, interview string) string {
	switch status {
	case "interview":
		if interview != "" {
			return interview
		}
		return "业务一面"
	case "offer":
		return "Offer待入职"
	case "onboarded":
		return "已入职"
	case "rejected":
		return "已淘汰"
	}
	return "简历初筛"
}

// 档案只补充白名单中的账号字段，工资始终从单独的受限查询读取。
func enrichRecords(db *gorm.DB, path string, rows []gin.H) error {
	if len(rows) == 0 {
		return nil
	}
	people := map[string]gin.H{}
	deptNames := map[string]string{}
	if path == "candidates" && db.Dialector.Name() == "postgres" {
		var depts []struct{ ID, Name string }
		if e := db.Table("sys_depts").Select("id,name").Find(&depts).Error; e != nil {
			return e
		}
		for _, dept := range depts {
			deptNames[dept.ID] = dept.Name
		}
	}
	if path == "employees" || path == "leaves" {
		ids := make([]string, 0, len(rows))
		for _, row := range rows {
			field := "id"
			if path == "leaves" {
				field = "employeeId"
			}
			if id, ok := row[field].(string); ok {
				ids = append(ids, id)
			}
		}
		cols := "id,username,name,dept_name"
		if db.Dialector.Name() == "postgres" {
			cols += ",phone,email,employee_no"
		}
		var users []struct{ ID, Username, Name, DeptName, Phone, Email, EmployeeNo string }
		if err := db.Table("sys_users").Select(cols).Where("id IN ?", ids).Find(&users).Error; err != nil {
			return err
		}
		for _, person := range users {
			people[person.ID] = gin.H{"username": person.Username, "empName": person.Name, "dept": person.DeptName, "phone": person.Phone, "email": person.Email, "empCode": person.EmployeeNo}
		}
	}
	for _, r := range rows {
		id, _ := r["id"].(string)
		switch path {
		case "employees":
			for key, v := range people[id] {
				r[key] = v
			}
			r["joinDate"] = r["hireDate"]
			r["leaveDate"] = r["offboardDate"]
		case "candidates":
			delete(r, "resumeKey")
			status, _ := r["status"].(string)
			stage, _ := r["interviewStage"].(string)
			r["stage"] = candidateStage(status, stage)
			if dept, ok := r["deptId"].(string); ok {
				r["dept"] = deptNames[dept]
			}
			r["applyTitle"] = r["title"]
			r["code"] = "ZP-" + id
		case "certificates":
			delete(r, "fileKey")
			r["vendor"] = r["vendorBrand"]
		case "leaves":
			emp, _ := r["employeeId"].(string)
			r["empName"], r["dept"], r["code"] = people[emp]["empName"], people[emp]["dept"], "JQ-"+id
		case "milestones":
			r["date"] = r["occurredAt"]
		case "contributions":
			r["date"] = r["createdAt"]
			if dt, ok := r["createdAt"].(string); ok && len(dt) >= 4 {
				r["year"] = json.Number(dt[:4])
			}
		case "idp":
			r["milestones"] = gin.H{"day30": r["day30"], "day60": r["day60"], "day90": r["day90"]}
		case "portraits":
			if list, ok := r["hiringTraits"].([]any); ok && len(list) == 0 {
				delete(r, "hiringTraits")
			}
		}
	}
	return nil
}
func employeeByID(tx *gorm.DB, id string) (gin.H, error) {
	rows, err := records(tx.Table("hr_employee_archives AS t").Where("id=?", id))
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	return rows[0], enrichRecords(tx, "employees", rows)
}

func provision(tx *gorm.DB, id, username, hash string, person candidate, salary float64) error {
	if err := org.CheckSeats(tx); err != nil {
		return err
	}
	role := map[string]string{"销售序列": "sales", "售前方案": "presales", "交付售后": "delivery", "技术开发": "development"}[person.Track]
	roles := []string{}
	if role != "" {
		roles = append(roles, "role:"+role)
	}
	employeeNo, err := analytics.NextBusinessNumber(tx, "employee_no", "EMP-"+strings.ToUpper(strings.TrimPrefix(id, "user:")[:12]), time.Now())
	if err != nil {
		return err
	}
	if e := tx.Exec(`INSERT INTO sys_users(id,username,password_hash,name,dept_id,dept_name,title,role_ids,employee_no)
        VALUES(?,?,?,?,?,coalesce((SELECT name FROM sys_depts WHERE id=?),''),?,?::jsonb,?)`,
		id, strings.TrimSpace(username), hash, person.Name, person.DeptID, person.DeptID, person.Title, asJSON(roles), employeeNo).Error; e != nil {
		return e
	}
	return createArchive(tx, id, person, salary)
}

func createArchive(tx *gorm.DB, id string, person candidate, salary float64) error {
	if e := tx.Exec("INSERT INTO hr_employee_archives(id,name,dept_id,track,title) VALUES(?,?,?,?,?)", id, person.Name, person.DeptID, person.Track, person.Title).Error; e != nil {
		return e
	}
	if e := tx.Exec("INSERT INTO hr_attendance_monthly(id,employee_id) VALUES(?,?)", uuid.NewString(), id).Error; e != nil {
		return e
	}
	if e := tx.Exec("INSERT INTO hr_payroll_slips(id,employee_id,base_salary) VALUES(?,?,?)", uuid.NewString(), id, salary).Error; e != nil {
		return e
	}
	return milestone(tx, id, "入职建档")
}

func lockActiveArchive(tx *gorm.DB, id string) error {
	var row struct{ ID string }
	return tx.Table("hr_employee_archives").Select("id").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND status='active'", id).Take(&row).Error
}

func storeVendorCerts(tx *gorm.DB, id string, vendors []string) error {
	seen := map[string]bool{}
	for _, cert := range vendors {
		cert = strings.TrimSpace(cert)
		if cert == "" || seen[cert] {
			continue
		}
		seen[cert] = true
		if e := tx.Exec("INSERT INTO hr_employee_certificates(id,employee_id,name,vendor_brand) VALUES(?,?,?,?)", uuid.NewString(), id, cert, cert).Error; e != nil {
			return e
		}
	}
	return nil
}

func (m module) createEmployee(c *gin.Context, body map[string]any) {
	var in struct {
		EmployeeID, Name, Dept, DeptID, Track, Title, Education, School, Major, Phone, PreviousCompany, ResumeSummary, Username string
		WorkYears                                                                                                               float64
		BaseMonthlySalary                                                                                                       *float64
		VendorCerts                                                                                                             []string
	}
	if json.Unmarshal([]byte(asJSON(body)), &in) != nil || strings.TrimSpace(in.Name) == "" || in.Track == "" || in.BaseMonthlySalary == nil || *in.BaseMonthlySalary < 0 {
		result(c, nil, errInvalid)
		return
	}
	id := "user:" + uuid.NewString()
	if strings.TrimSpace(in.Username) == "" {
		in.Username = "emp-" + uuid.NewString()[:12]
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(uuid.NewString()), bcrypt.DefaultCost)
	if err != nil {
		result(c, nil, err)
		return
	}
	var employee gin.H
	err = m.db(c).Transaction(func(tx *gorm.DB) error {
		q := tx.Table("sys_depts").Where("status='active'")
		if in.DeptID != "" {
			q = q.Where("id=?", in.DeptID)
		} else {
			q = q.Where("name=?", in.Dept)
		}
		var ids []string
		if e := q.Limit(2).Pluck("id", &ids).Error; e != nil {
			return e
		}
		if len(ids) != 1 {
			return errInvalid
		}
		person := candidate{Name: in.Name, DeptID: ids[0], Title: in.Title, Track: in.Track}
		if in.EmployeeID != "" {
			var account struct{ ID, DeptID, Name string }
			if e := tx.Table("sys_users").Select("id,dept_id,name").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND status='active'", in.EmployeeID).Take(&account).Error; e != nil {
				return e
			}
			if account.DeptID != person.DeptID || account.Name != person.Name {
				return errInvalid
			}
			id = account.ID
			if e := createArchive(tx, id, person, *in.BaseMonthlySalary); e != nil {
				return e
			}
		} else if e := provision(tx, id, in.Username, string(hash), person, *in.BaseMonthlySalary); e != nil {
			return e
		}
		if _, ok := body["phone"]; ok {
			if e := tx.Exec("UPDATE sys_users SET phone=? WHERE id=?", in.Phone, id).Error; e != nil {
				return e
			}
		}
		if e := tx.Exec(`UPDATE hr_employee_archives SET education=?,school=?,major=?,work_years=?,previous_company=?,resume_summary=? WHERE id=?`, in.Education, in.School, in.Major, in.WorkYears, in.PreviousCompany, in.ResumeSummary, id).Error; e != nil {
			return e
		}
		if e := storeVendorCerts(tx, id, in.VendorCerts); e != nil {
			return e
		}
		if v := body["competencyScores"]; v != nil {
			scores, e := fiveScores(v)
			if e != nil {
				return e
			}
			if _, e = upsertScores(tx, id, scores); e != nil {
				return e
			}
		}
		var e error
		employee, e = employeeByID(tx, id)
		return e
	})
	if err == nil {
		employee["baseMonthlySalary"] = *in.BaseMonthlySalary
		employee["passwordResetRequired"] = in.EmployeeID == ""
	}
	result(c, employee, err)
}

func (m module) employeeCertificate(c *gin.Context) {
	var in struct{ Name, Category, Vendor, VendorBrand, Level, CertNo, IssueDate, ExpireDate, FileKey string }
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Name) == "" || in.FileKey != "" {
		result(c, nil, errInvalid)
		return
	}
	if in.VendorBrand == "" {
		in.VendorBrand = in.Vendor
	}
	if in.Category == "" {
		in.Category = "原厂认证"
	}
	if in.ExpireDate != "" && in.IssueDate > in.ExpireDate {
		result(c, nil, errInvalid)
		return
	}
	id := uuid.NewString()
	db := m.db(c)
	err := changed(db.Exec(`INSERT INTO hr_employee_certificates(id,employee_id,name,category,vendor_brand,level,cert_no,issue_date,expire_date)
        SELECT ?,id,?,?,?,?,?,nullif(?,'')::date,nullif(?,'')::date FROM hr_employee_archives WHERE id=? AND status='active'`,
		id, in.Name, in.Category, in.VendorBrand, in.Level, in.CertNo, in.IssueDate, in.ExpireDate, c.Param("id")))
	if err != nil {
		result(c, nil, err)
		return
	}
	response.OK(c, gin.H{"id": id, "employeeId": c.Param("id"), "name": in.Name, "category": in.Category, "vendor": in.VendorBrand, "level": in.Level, "certNo": in.CertNo, "issueDate": in.IssueDate, "expireDate": in.ExpireDate})
}
func (m module) renewCertificate(c *gin.Context) {
	var in struct{ ExpireDate string }
	if c.ShouldBindJSON(&in) != nil {
		result(c, nil, errInvalid)
		return
	}
	if _, e := time.Parse(time.DateOnly, in.ExpireDate); e != nil {
		result(c, nil, errInvalid)
		return
	}
	err := changed(m.db(c).Exec("UPDATE hr_employee_certificates SET expire_date=? WHERE id=? AND employee_id=? AND EXISTS (SELECT 1 FROM hr_employee_archives a WHERE a.id=employee_id AND a.status='active') AND (expire_date IS NULL OR expire_date<?) AND (issue_date IS NULL OR issue_date<=?)", in.ExpireDate, c.Param("certId"), c.Param("id"), in.ExpireDate, in.ExpireDate))
	result(c, gin.H{"certId": c.Param("certId"), "expireDate": in.ExpireDate}, err)
}

func (m module) interview(c *gin.Context) {
	var in struct {
		Stage                      string
		InterviewNote, Interviewer *string
		CandScores                 any
		AdvanceStage               bool
	}
	if c.ShouldBindJSON(&in) != nil || c.Request.Method == "POST" && in.Stage == "" {
		result(c, nil, errInvalid)
		return
	}
	id := c.Param("id")
	now := time.Now().UTC()
	var stage string
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var cand struct{ Status, InterviewStage string }
		if e := tx.Table("hr_candidates").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&cand).Error; e != nil {
			return e
		}
		stage = candidateStage(cand.Status, cand.InterviewStage)
		i := slices.Index(stages, stage)
		if i < 0 || i >= len(stages)-1 || i == len(stages)-2 && (in.AdvanceStage || in.Stage != "") {
			return errConflict
		}
		values := map[string]any{"updated_at": now}
		if in.Interviewer != nil {
			values["interviewer"] = *in.Interviewer
		}
		if in.InterviewNote != nil {
			values["interview_note"] = *in.InterviewNote
		}
		if in.CandScores != nil {
			scores, e := fiveScores(in.CandScores)
			if e != nil {
				return e
			}
			values["cand_scores"] = asJSON(scores)
		}
		if in.AdvanceStage || in.Stage != "" {
			if in.Stage != "" && in.Stage != stages[i+1] {
				return errConflict
			}
			stage = stages[i+1]
			values["interview_stage"], values["status"] = stage, candidateStatus(stage)
		}
		if len(values) == 1 {
			return errInvalid
		}
		return changed(tx.Table("hr_candidates").Where("id=?", id).Updates(values))
	})
	result(c, gin.H{"candId": id, "stage": stage, "updatedAt": now}, err)
}

func resolveLeaveOwner(db *gorm.DB, u *shared.AuthUser, body map[string]any) error {
	if !isHR(u) {
		return nil
	}
	if body["employeeId"] == nil {
		body["employeeId"] = body["empId"]
	}
	q := db.Table("hr_employee_archives").Where("status='active'")
	if body["employeeId"] != nil {
		q = q.Where("id=?", body["employeeId"])
	} else {
		q = q.Where("name=?", body["empName"])
	}
	var ids []string
	if e := q.Limit(2).Pluck("id", &ids).Error; e != nil {
		return e
	}
	if len(ids) != 1 {
		return errInvalid
	}
	body["employeeId"] = ids[0]
	return nil
}

func (m module) decideLeave(c *gin.Context) {
	var in struct{ Decision string }
	if c.ShouldBindJSON(&in) != nil || in.Decision != "已通过" && in.Decision != "驳回" {
		result(c, nil, errInvalid)
		return
	}
	status := "approved"
	if in.Decision == "驳回" {
		status = "rejected"
	}
	res := m.db(c).Exec("UPDATE hr_leave_requests SET status=?,approver=? WHERE id=? AND status='pending'", status, shared.CurrentUser(c).Name, c.Param("id"))
	err := res.Error
	if err == nil && res.RowsAffected == 0 {
		err = errConflict
	}
	result(c, gin.H{"id": c.Param("id"), "status": in.Decision}, err)
}
