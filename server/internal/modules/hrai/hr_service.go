package hrai

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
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
		if e := provision(tx, id, in.Username, string(hash), person, *in.BaseSalary); e != nil {
			return e
		}
		if e := tx.Exec(`UPDATE hr_employee_archives a SET education=c.education,school=c.school,major=c.major,work_years=c.work_years,
            previous_company=c.last_company,resume_summary=concat_ws(E'\n',nullif(c.resume_summary,''),nullif(c.cert_summary,'')) FROM hr_candidates c WHERE c.id=? AND a.id=?`, c.Param("id"), id).Error; e != nil {
			return e
		}
		var vendors string
		if e := tx.Raw(`UPDATE sys_users u SET phone=c.phone FROM hr_candidates c
            WHERE c.id=? AND u.id=? RETURNING c.vendor_certs::text`, c.Param("id"), id).Row().Scan(&vendors); e != nil {
			return e
		}
		if e := storeVendorCerts(tx, id, parseStringSlice(vendors)); e != nil {
			return e
		}
		// 同一候选人只录用一次。沿用原件，不复制或移动对象。
		if e := tx.Exec(`UPDATE hr_original_files f SET employee_id=?,
            certificate_id=(SELECT id FROM hr_employee_certificates WHERE employee_id=? AND vendor_brand=f.vendor AND f.vendor<>'')
            WHERE candidate_id=?`, id, id, c.Param("id")).Error; e != nil {
			return e
		}
		return changed(tx.Exec("UPDATE hr_candidates SET status='onboarded',employee_id=? WHERE id=?", id, c.Param("id")))
	})
	if err != nil {
		result(c, nil, err)
		return
	}
	employee, e := employeeByID(m.db(c), id)
	if e == nil {
		employee["baseMonthlySalary"] = *in.BaseSalary
	}
	result(c, gin.H{"employeeId": id, "employee": employee, "candId": c.Param("id"), "passwordResetRequired": resetRequired}, e)
}

func milestone(tx *gorm.DB, id, event string) error {
	return tx.Exec("INSERT INTO hr_lifecycle_milestones(id,employee_id,event) VALUES(?,?,?)", uuid.NewString(), id, event).Error
}

const activeProjects = "stage_active AND stage NOT IN ('lost','4-1')"

func (m module) offboard(c *gin.Context) {
	var in struct{ SuccessorID, SuccessorName, Detail string }
	id := c.Param("id")
	if c.ShouldBindJSON(&in) != nil || (in.SuccessorID == "" && strings.TrimSpace(in.SuccessorName) == "") || id == in.SuccessorID || id == shared.CurrentUser(c).ID {
		response.BadRequest(c, "请选择其他在职接棒人")
		return
	}
	m.archiveEmployee(c, id, in.SuccessorID, in.SuccessorName, in.Detail)
}

func (m module) archiveEmployee(c *gin.Context, id, successorID, successorName, detail string) {
	ctx := c.Request.Context()
	data := gin.H{"empId": id, "archivedAt": time.Now().UTC(), "action": "离职归档", "date": time.Now().Format(time.DateOnly), "handedOverCount": 0}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var next successor
		if err := lockActiveArchive(tx, id); err != nil {
			return err
		}
		if successorID != "" || successorName != "" {
			q := tx.Table("sys_users").Select("id,name,dept_id,dept_name").Where("status='active' AND role_ids @> '[\"role:sales\"]'::jsonb")
			if successorID != "" {
				q = q.Where("id=?", successorID)
			}
			if successorName != "" {
				q = q.Where("name=?", strings.TrimSpace(successorName))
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
			next = candidates[0]
			data["successorId"] = next.ID
		} else {
			var busy bool
			if e := tx.Raw("SELECT EXISTS(SELECT 1 FROM crm_customers WHERE owner_id=?) OR EXISTS(SELECT 1 FROM sal_projects WHERE owner_id=? AND "+activeProjects+")", id, id).Row().Scan(&busy); e != nil {
				return e
			}
			if busy {
				return errConflict
			}
		}
		if e := changed(tx.Exec("UPDATE sys_users SET status='resigned',updated_at=now() WHERE id=? AND status='active'", id)); e != nil {
			return e
		}
		if e := changed(tx.Exec("UPDATE hr_employee_archives SET status='resigned',offboard_date=current_date,successor_id=nullif(?,''),leave_reason=? WHERE id=? AND status='active'", next.ID, detail, id)); e != nil {
			return e
		}
		if e := tx.Exec("INSERT INTO hr_lifecycle_milestones(id,employee_id,event,detail) VALUES(?,?,'离职归档',?)", uuid.NewString(), id, detail).Error; e != nil {
			return e
		}
		data["handoverId"] = uuid.NewString()
		if next.ID != "" {
			// CRM 转移履历、待认领申请与档案在同一事务内处理。
			if e := tx.Exec(`INSERT INTO crm_customer_transfer_logs(customer_id,from_owner_id,to_owner_id,operator_id,reason,batch_id)
              SELECT id,owner_id,?,?,'员工离职交接',? FROM crm_customers WHERE owner_id=? ORDER BY id FOR UPDATE`,
				next.ID, shared.CurrentUser(c).ID, data["handoverId"], id).Error; e != nil {
				return e
			}
			if e := tx.Exec(`UPDATE crm_customer_claim_requests SET status='superseded'
              WHERE status='pending' AND customer_id IN (SELECT customer_id FROM crm_customer_transfer_logs WHERE batch_id=?)`, data["handoverId"]).Error; e != nil {
				return e
			}
			owner := func() map[string]any {
				return map[string]any{"owner_id": next.ID, "owner_name": next.Name, "dept_id": next.DeptID, "dept_name": next.DeptName, "updated_at": gorm.Expr("now()")}
			}
			customerOwner := owner()
			customerOwner["pre_sales_owner_id"] = gorm.Expr("coalesce(nullif(pre_sales_owner_id,?), '')", next.ID)
			customerOwner["delivery_owner_id"] = gorm.Expr("coalesce(nullif(delivery_owner_id,?), '')", next.ID)
			customers := tx.Table("crm_customers").Where("owner_id=?", id).Updates(customerOwner)
			if customers.Error != nil {
				return customers.Error
			}
			projects := tx.Table("sal_projects").Where("owner_id=?", id).Where(activeProjects).Updates(owner())
			if projects.Error != nil {
				return projects.Error
			}
			data["handedOverCount"] = customers.RowsAffected
			data["customers"], data["projects"] = customers.RowsAffected, projects.RowsAffected
		}
		var sessions []string
		if e := tx.Raw("UPDATE sys_auth_sessions SET revoked=true WHERE user_id=? AND NOT revoked RETURNING id", id).Scan(&sessions).Error; e != nil {
			return e
		}
		if e := org.AppendAudit(tx, shared.CurrentUser(c), "hr", "offboard-handover", id, data, c.ClientIP()); e != nil {
			return e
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
		if err := lockActiveArchive(tx, in.EmployeeID); err != nil {
			return err
		}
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
		if e := changed(tx.Exec("UPDATE hr_payroll_slips SET base_salary=?,net_pay=NULL WHERE id=? AND NOT published", *in.NewSalary, slip.ID)); e != nil {
			return e
		}
		return milestone(tx, in.EmployeeID, "薪酬调整")
	})
	result(c, gin.H{"id": id}, err)
}

func gridPosition(grade string, score float64, configured ...nineBox) string {
	cut := defaultHR().NineBoxCutoffs
	if len(configured) > 0 {
		cut = configured[0]
	}
	perf, comp := "low", "low"
	switch {
	case slices.Contains(cut.PerfHighGrades, grade):
		perf = "high"
	case slices.Contains(cut.PerfMidGrades, grade):
		perf = "mid"
	}
	if score >= cut.CompHigh {
		comp = "high"
	} else if score >= cut.CompMid {
		comp = "mid"
	}
	return perf + "-" + comp
}

func (m module) loadTalentGrid(db *gorm.DB, yearParam string) ([]talentGridRow, error) {
	var rows []talentGridRow
	rules, err := loadHR(db)
	if err != nil {
		return nil, err
	}
	if db.Dialector.Name() == "postgres" {
		err = db.Raw(`SELECT a.id employee_id,a.name,g.grade,b.dimensions::text AS dimensions,
          least(8,round(coalesce((SELECT sum(points) FROM hr_contribution_records r WHERE r.employee_id=a.id AND extract(year FROM r.created_at)=g.year),0)/10.0)) AS bonus FROM hr_employee_archives a
 JOIN hr_annual_growth_records g ON g.employee_id=a.id JOIN hr_competency_assessments b ON b.employee_id=a.id AND b.year=g.year
 WHERE a.status='active' AND g.year=coalesce(nullif(?,'')::int,extract(year FROM current_date)) ORDER BY a.id`, yearParam).Scan(&rows).Error
	} else {
		year := time.Now().Year()
		if y := strings.TrimSpace(yearParam); y != "" {
			if parsed, e := strconv.Atoi(y); e == nil {
				year = parsed
			}
		}
		err = db.Raw(`SELECT a.id AS employee_id,a.name,g.grade,b.dimensions,b.composite_score FROM hr_employee_archives a
 JOIN hr_annual_growth_records g ON g.employee_id=a.id JOIN hr_competency_assessments b ON b.employee_id=a.id AND b.year=g.year
 WHERE a.status='active' AND g.year=? ORDER BY a.id`, year).Scan(&rows).Error
	}
	if rows == nil {
		rows = make([]talentGridRow, 0)
	}
	for i, r := range rows {
		var scores []float64
		if json.Unmarshal([]byte(r.Dimensions), &scores) == nil && len(scores) == 5 {
			rows[i].CompositeScore = math.Min(99, math.Round(rules.composite(scores))+r.Bonus)
		}
		rows[i].CellID = gridPosition(r.Grade, rows[i].CompositeScore, rules.NineBoxCutoffs)
	}
	return rows, err
}

func (m module) grid(c *gin.Context) {
	rows, err := m.loadTalentGrid(m.db(c), c.Query("year"))
	result(c, rows, err)
}

func expiryWarning(today, expiry time.Time, configured ...hrRules) (int, bool) {
	warn := defaultHR().CertExpiryWarnDays
	if len(configured) > 0 {
		warn = configured[0].CertExpiryWarnDays
	}
	date := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	days := int(date(expiry).Sub(date(today)).Hours() / 24)
	return days, days >= 0 && days <= warn
}
func advice(c *gin.Context, items any, basis string, err error) {
	result(c, gin.H{"items": items, "basis": basis, "requiresHumanConfirmation": true}, err)
}
func (m module) radar(c *gin.Context) {
	rules, e := loadHR(m.db(c))
	if e != nil {
		result(c, nil, e)
		return
	}
	var rows []certificate
	db := m.db(c).Table("hr_employee_certificates AS cert").Select("cert.employee_id,cert.name,cert.vendor_brand,cert.expire_date").
		Joins("JOIN hr_employee_archives a ON a.id=cert.employee_id AND a.status='active' AND cert.expire_date IS NOT NULL AND cert.category='原厂认证' AND (cert.issue_date IS NULL OR cert.issue_date<=current_date)")
	if brand := c.Query("vendorBrand"); brand != "" {
		db = db.Where("cert.vendor_brand=?", brand)
	}
	err := db.Order("cert.expire_date,cert.id").Find(&rows).Error
	now := time.Now().In(time.FixedZone("CST", 8*3600))
	for i, r := range rows {
		rows[i].DaysLeft, rows[i].Warning = expiryWarning(now, r.ExpireDate, rules)
		rows[i].Critical = rows[i].DaysLeft >= 0 && rows[i].DaysLeft <= rules.CertExpiryCriticalDays
	}
	advice(c, rows, fmt.Sprintf("在职员工原厂证书在到期前 %d 天内预警，负数表示已过期", rules.CertExpiryWarnDays), err)
}

// 客户与在途商机都在当前用户可见范围内时，才使用商机品牌匹配接棒人的有效认证。
func (m module) successorVendors(c *gin.Context, source string, ids []string) (map[string][]string, error) {
	matches := make(map[string][]string)
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	if len(ids) == 0 || m.Perm == nil || !m.Features.IsEnabled(ctx, "basics.customer") || !m.Features.IsEnabled(ctx, "sales.projects") || !m.Perm.HasAction(ctx, u, "sales.projects", "view") {
		return matches, nil
	}
	cols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators", DeptCol: "dept_id"}
	customers := m.Perm.ApplyDataScope(m.db(c).Table("crm_customers"), u, cols).Select("id").Where("owner_id=? AND id IN ?", source, ids)
	projects := m.Perm.ApplyDataScope(m.db(c).Table("sal_projects"), u, cols).Select("jsonb_array_elements_text(vendor_brands_json)").Where(activeProjects).Where("customer_id IN (?)", customers)
	var certs []struct{ EmployeeID, VendorBrand string }
	err := m.db(c).Table("hr_employee_certificates").Distinct("employee_id", "vendor_brand").
		Where(validCert).Where("vendor_brand <> '' AND vendor_brand IN (?)", projects).
		Order("vendor_brand").Find(&certs).Error
	for _, cert := range certs {
		matches[cert.EmployeeID] = append(matches[cert.EmployeeID], cert.VendorBrand)
	}
	return matches, err
}

const validCert = "(issue_date IS NULL OR issue_date<=current_date) AND (expire_date IS NULL OR expire_date>=current_date)"

// 人事推荐与评估只统计发起人按业务权限能看到的项目、客户和交付单。
func (m module) visibleBusiness(c *gin.Context, table, flag string) *gorm.DB {
	u, ctx := shared.CurrentUser(c), c.Request.Context()
	q := m.db(c).Table(table)
	if m.Perm == nil || !m.Features.IsEnabled(ctx, flag) || (flag != "basics.customer" && !m.Perm.HasAction(ctx, u, flag, "view")) {
		return q.Where("1=0")
	}
	cols := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators", DeptCol: "dept_id"}
	if table == "del_pmp_orders" {
		cols.PreSalesCol, cols.AfterSalesCol = "tech_lead_id", "tech_lead_id"
	}
	return m.Perm.ApplyDataScope(q, u, cols)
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
		projects := m.visibleBusiness(c, "sal_projects", "sales.projects").Where(activeProjects).Select("owner_id,pre_sales_owner_id,delivery_owner_id")
		var delivery *gorm.DB
		deliveryLoad := "0"
		if kind != "offboard-successor-recommend" && m.Features.IsEnabled(c.Request.Context(), "consign.pmpDelivery") {
			delivery = m.visibleBusiness(c, "del_pmp_orders", "consign.pmpDelivery").Where("pmp_stage<>'完成'").Select("tech_lead_id")
			deliveryLoad = "(SELECT count(*) FROM (?) d WHERE d.tech_lead_id=a.id)"
		}
		brand := c.Query("vendorBrand")
		var in struct {
			Brand, FromOwner string
			CustomerIDs      []string
			IsDelivery       *bool
		}
		if c.Request.Method == "POST" {
			if c.ShouldBindJSON(&in) != nil {
				result(c, nil, errInvalid)
				return
			}
			brand = strings.TrimSpace(in.Brand)
			if in.IsDelivery != nil && !*in.IsDelivery && kind == "delivery-dispatch-recommend" {
				tracks = []string{"售前方案"}
			}
			if kind == "offboard-successor-recommend" {
				var ids []string
				if e := m.db(c).Table("sys_users").Where("id=? OR name=?", in.FromOwner, in.FromOwner).Limit(2).Pluck("id", &ids).Error; e != nil {
					result(c, nil, e)
					return
				}
				if len(ids) != 1 {
					result(c, nil, errInvalid)
					return
				}
				source = ids[0]
			}
		}
		args := []any{}
		extra := ""
		var matches map[string][]string
		handover := kind == "offboard-successor-recommend" && c.Request.Method == "POST"
		if handover {
			var e error
			matches, e = m.successorVendors(c, source, in.CustomerIDs)
			if e != nil {
				result(c, nil, e)
				return
			}
			args = append(args, m.visibleBusiness(c, "crm_customers", "basics.customer").Select("owner_id"))
			extra = "(SELECT count(*) FROM (?) c WHERE c.owner_id=a.id) clients,"
			if m.Features.IsEnabled(c.Request.Context(), "hr.talent") {
				extra += "(SELECT grade FROM hr_annual_growth_records WHERE employee_id=a.id ORDER BY year DESC LIMIT 1) grade,"
			}
		}
		args = append(args, source, brand, brand, projects)
		if delivery != nil {
			args = append(args, delivery)
		}
		args = append(args, tracks, kind, source)
		err := m.db(c).Raw(`SELECT a.id employee_id,a.name,a.track,a.title,u.dept_name,`+extra+`coalesce(a.dept_id=(SELECT dept_id FROM sys_users WHERE id=?),false) same_dept,
 (SELECT count(*) FROM hr_employee_certificates e WHERE e.employee_id=a.id AND `+validCert+` AND (?='' OR vendor_brand=?)) certificates,
 (SELECT count(*) FROM (?) p WHERE a.id IN (owner_id,pre_sales_owner_id,delivery_owner_id)) projects, `+deliveryLoad+` deliveries
 FROM hr_employee_archives a JOIN sys_users u ON u.id=a.id WHERE a.status='active' AND u.status='active'
 AND a.track IN ? AND (?<>'offboard-successor-recommend' OR (a.id<>? AND u.role_ids @> '["role:sales"]'::jsonb))
 AND NOT EXISTS(SELECT 1 FROM hr_leave_requests l WHERE l.employee_id=a.id AND l.status='approved' AND current_date BETWEEN start_date AND end_date)
 ORDER BY a.id`, args...).Scan(&rows).Error
		for i, r := range rows {
			score := 50 + min(r.Certificates, 3)*10 - min(r.Projects+r.Deliveries, 10)*4
			if r.SameDept {
				score += 20
			}
			rows[i].Score = float64(score)
			rows[i].Reasons = []string{r.Track, fmt.Sprintf("有效证书 %d 张", r.Certificates), fmt.Sprintf("在途项目 %d 个", r.Projects)}
			if handover {
				vendors := matches[r.EmployeeID]
				rows[i].Score += 14*float64(len(vendors)) - 3.5*float64(r.Clients)
				if len(vendors) > 0 {
					rows[i].Reasons = append(rows[i].Reasons, "匹配认证 "+strings.Join(vendors, "、"))
				}
				rows[i].Reasons = append(rows[i].Reasons, fmt.Sprintf("现管客户 %d 家", r.Clients))
			}
			if kind == "delivery-dispatch-recommend" {
				rows[i].Reasons = append(rows[i].Reasons, fmt.Sprintf("在办交付单 %d 个", r.Deliveries))
			}
			if r.SameDept {
				rows[i].Reasons = append(rows[i].Reasons, "同部门")
			}
		}
		sort.SliceStable(rows, func(i, j int) bool { return rows[i].Score > rows[j].Score })
		if c.Request.Method == "POST" {
			team := gin.H{"preSales": nil, "delivery": nil}
			out := make([]gin.H, 0, len(rows))
			for _, r := range rows {
				load := fmt.Sprintf("在途项目 %d 个，交付单 %d 个", r.Projects, r.Deliveries)
				item := gin.H{"empId": r.EmployeeID, "name": r.Name, "title": r.Title, "reason": strings.Join(r.Reasons, "，")}
				switch kind {
				case "iron-triangle-recommend":
					k := map[string]string{"售前方案": "preSales", "交付售后": "delivery"}[r.Track]
					if k != "" && team[k] == nil {
						item["hasBrandCert"], item["loadLabel"] = r.Certificates > 0 && brand != "", load
						team[k] = item
					}
				case "delivery-dispatch-recommend":
					item["matchedCertText"], item["loadText"], item["score"], item["isHeavyLoad"] = r.Reasons[1], load, r.Score, r.Projects+r.Deliveries >= 5
				case "offboard-successor-recommend":
					item["dept"], item["perfGrade"], item["currentClients"] = r.DeptName, r.Grade, r.Clients
					item["matchedVendors"] = append([]string{}, matches[r.EmployeeID]...)
					item["draftRemark"] = fmt.Sprintf("由%s接手，当前负责 %d 家客户。", r.Name, r.Clients)
				}
				out = append(out, item)
			}
			if kind == "iron-triangle-recommend" {
				result(c, team, err)
			} else {
				result(c, out, err)
			}
			return
		}
		advice(c, rows, "基础 50 分，同部门加 20 分，每张有效证书加 10 分（上限 30），每个在途项目或交付单减 4 分（上限 40）", err)
	}
}

type roiRow struct {
	Name, Title, DeptName, Track, Grade string
	EmployeeID                          string   `json:"employeeId"`
	AnnualCost                          float64  `json:"annualCost"`
	Received                            float64  `json:"received"`
	ROI                                 *float64 `json:"roi"`
}

func loadROI(db *gorm.DB) ([]roiRow, error) {
	var rows []roiRow
	var err error
	if db.Dialector.Name() == "postgres" {
		err = db.Raw(`SELECT a.id employee_id,a.name,a.title,a.track,(SELECT dept_name FROM sys_users WHERE id=a.id) dept_name,
 (SELECT grade FROM hr_annual_growth_records WHERE employee_id=a.id ORDER BY year DESC LIMIT 1) grade,p.base_salary*12 annual_cost,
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
		rows = []roiRow{}
	}
	for i, r := range rows {
		if r.AnnualCost > 0 {
			ratio := math.Round(r.Received/r.AnnualCost*100) / 100
			rows[i].ROI = &ratio
		}
	}
	return rows, err
}

func roiTotals(rows []roiRow) (cost, output, avg float64) {
	for _, r := range rows {
		cost += r.AnnualCost
		output += r.Received
	}
	if cost > 0 {
		avg = math.Round(output/cost*100) / 100
	}
	return
}

func (m module) roi(c *gin.Context) {
	rows, err := loadROI(m.db(c))
	if c.Request.Method == "POST" {
		out := make([]gin.H, 0, len(rows))
		totalCost, totalOutput, avg := roiTotals(rows)
		for _, r := range rows {
			ratio := 0.0
			if r.ROI != nil {
				ratio = *r.ROI
			}
			out = append(out, gin.H{"empId": r.EmployeeID, "name": r.Name, "title": r.Title, "dept": r.DeptName, "track": r.Track, "perfGrade": r.Grade, "annualCostWan": r.AnnualCost / 10000, "attributedOutputWan": r.Received / 10000, "roiMultiple": ratio, "outputNote": "本年新签合同已收金额"})
		}
		for _, row := range out {
			high := row["annualCostWan"].(float64)*10000*float64(len(out)) >= totalCost
			productive := row["roiMultiple"].(float64) >= avg && row["roiMultiple"].(float64) > 0
			switch {
			case high && productive:
				row["quadrant"] = "高产领航标杆"
			case productive:
				row["quadrant"] = "高产低薪洼地"
			case high:
				row["quadrant"] = "高薪低效关注"
			default:
				row["quadrant"] = "新锐蓄力成长"
			}
		}
		result(c, gin.H{"rows": out, "totalAnnualCostWan": totalCost / 10000, "totalAttributedWan": totalOutput / 10000, "avgRoiMultiple": avg}, err)
		return
	}
	advice(c, rows, "本年新签合同实收金额 ÷ 最近月基本工资的 12 倍，成本为零时不计算", err)
}
