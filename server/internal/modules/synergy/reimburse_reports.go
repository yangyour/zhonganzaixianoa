package synergy

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

type fieldReport struct {
	ReportInput
	ID                string  `json:"id"`
	Code              string  `json:"code"`
	CustomerID        string  `json:"customerId,omitempty"`
	ProjectID         string  `json:"projectId,omitempty"`
	ProjectName       string  `json:"projectName,omitempty"`
	SuggestedCategory string  `json:"suggestedCategory"`
	SuggestedAmount   float64 `json:"suggestedAmount"`
}

func (m *Module) unclaimed(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return m.owned(db.Table("syn_daily_reports"), u, "owner_id", "dept_id").
		Where("owner_id=? AND work_mode IN ('现场上门','驻场实施') AND expense_claimed_id=''", u.ID).
		Select(`id,report_date::text AS date,customer_id,customer_short,source_project_id AS project_id,work_type,
 coalesce(nullif(reported_mode,''),work_mode) AS work_mode,plan_content AS plan,result_content AS result,status`)
}
func (m *Module) reimbursable(c *gin.Context) {
	month := c.DefaultQuery("month", nowCN().Format("2006-01"))
	if _, err := time.Parse("2006-01", month); err != nil {
		finish(c, nil, errInvalid)
		return
	}
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	db := m.db(ctx)
	rows := []fieldReport{}
	err := m.unclaimed(db, u).Where("report_month=?", month).Order("report_date DESC,id").Find(&rows).Error
	if err != nil {
		finish(c, nil, err)
		return
	}
	ids := []string{}
	for _, r := range rows {
		if r.ProjectID != "" {
			ids = append(ids, r.ProjectID)
		}
	}
	names := map[string]string{}
	if len(ids) > 0 && m.canRead(ctx, u, "sales.projects") {
		var projects []struct{ ID, Name string }
		if err := m.visible(db, u, "sal_projects").Select("id,name").Where("id IN ?", ids).Find(&projects).Error; err != nil {
			finish(c, nil, err)
			return
		}
		for _, p := range projects {
			names[p.ID] = p.Name
		}
	}
	for i := range rows {
		r := &rows[i]
		r.Code = "RB-" + strings.ReplaceAll(r.Date, "-", "") + "-" + r.ID
		r.ProjectName = names[r.ProjectID]
		if r.ProjectName == "" {
			r.ProjectID = ""
		}
		r.SuggestedCategory = "市内交通费"
		if r.WorkMode == "驻场实施" {
			r.SuggestedCategory = "差旅住宿费"
		}
	}
	finish(c, rows, nil)
}

type reportExpense struct {
	ReportIDs []string `json:"reportIds"`
	ProjectID string   `json:"projectId"`
	Items     []struct {
		ReportID string `json:"reportId"`
		ExpenseItem
	} `json:"items"`
}

func (r reportExpense) lines() ([]ExpenseItem, error) {
	if len(r.ReportIDs) == 0 {
		return nil, errInvalid
	}
	seen := map[string]bool{}
	for _, id := range r.ReportIDs {
		if _, ok := seen[id]; ok || strings.TrimSpace(id) == "" {
			return nil, errInvalid
		}
		seen[id] = false
	}
	items := make([]ExpenseItem, 0, len(r.Items))
	for _, line := range r.Items {
		if _, ok := seen[line.ReportID]; !ok {
			return nil, errInvalid
		}
		seen[line.ReportID] = true
		items = append(items, line.ExpenseItem)
	}
	for _, covered := range seen {
		if !covered {
			return nil, errInvalid
		}
	}
	return items, nil
}

func (m *Module) fromReports(c *gin.Context) {
	var in reportExpense
	if !bind(c, &in) {
		return
	}
	lines, err := in.lines()
	if err != nil {
		finish(c, nil, err)
		return
	}
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	a := Expense{Items: lines, Date: nowCN().Format(time.DateOnly)}
	err = m.db(ctx).Transaction(func(tx *gorm.DB) error {
		var rows []fieldReport
		// 固定顺序锁定整批来源，等待上一笔提交后重新检查未报销条件。
		if err := m.unclaimed(tx, u).Where("id IN ?", in.ReportIDs).Order("id").Clauses(clause.Locking{Strength: "UPDATE"}).Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) != len(in.ReportIDs) {
			return errExpenseConflict
		}
		customerID := rows[0].CustomerID
		a.Customer = rows[0].CustomerShort
		for _, r := range rows {
			if customerID != r.CustomerID {
				customerID = ""
			}
			if r.CustomerShort != a.Customer {
				a.Customer = "多客户外勤"
			}
			if in.ProjectID != "" && r.ProjectID != "" && r.ProjectID != in.ProjectID {
				return errInvalid
			}
		}
		if a.Customer == "" {
			a.Customer = "外勤"
		}
		if in.ProjectID != "" {
			if !m.canRead(ctx, u, "sales.projects") {
				return errDenied
			}
			var p struct{ ID, CustomerID string }
			err := m.visible(tx, u, "sal_projects").Select("id,customer_id").Where("id=?", in.ProjectID).Clauses(clause.Locking{Strength: "SHARE"}).Find(&p).Error
			if err != nil {
				return err
			}
			if p.ID == "" {
				return errDenied
			}
			for _, r := range rows {
				if r.CustomerID != "" && r.CustomerID != p.CustomerID {
					return errInvalid
				}
			}
			customerID = p.CustomerID
		}
		if err := prepareExpense(&a, u); err != nil {
			return err
		}
		account := struct {
			*Expense
			ProjectID       string
			CustomerID      string
			SourceReportIDs []string `gorm:"serializer:json"`
		}{&a, in.ProjectID, customerID, in.ReportIDs}
		if err := tx.Table("syn_expense_accounts").Omit("Items").Create(&account).Error; err != nil {
			return err
		}
		if err := tx.Create(&a.Items).Error; err != nil {
			return err
		}
		form, err := json.Marshal(gin.H{"customerName": a.Customer, "date": a.Date, "category": a.Category, "items": in.Items, "reportIds": in.ReportIDs, "projectId": in.ProjectID, "customerId": customerID})
		if err != nil {
			return err
		}
		inst, err := workflow.StartInTx(tx, m.deps, u, workflow.StartRequest{TemplateCode: "wf_expense", Title: a.Customer + " · " + a.Category + "报销", Amount: json.Number(strconv.FormatFloat(a.Amount, 'f', 2, 64)), FormData: form, RelatedBizType: "expense", RelatedBizID: a.ID})
		if err != nil {
			return err
		}
		a.WorkflowID = inst.ID
		res := tx.Table("syn_daily_reports").Where("owner_id=? AND id IN ? AND expense_claimed_id=''", u.ID, in.ReportIDs).Update("expense_claimed_id", a.ID)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != int64(len(rows)) {
			return errExpenseConflict
		}
		return nil
	})
	finish(c, gin.H{"id": a.ID, "docNo": a.DocNo, "totalAmount": a.Amount, "reportCount": len(in.ReportIDs), "status": a.Status, "workflowId": a.WorkflowID}, err)
}
