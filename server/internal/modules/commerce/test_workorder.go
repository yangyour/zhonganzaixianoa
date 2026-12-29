package commerce

import (
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (m module) canLinkLoan(c *gin.Context) bool {
	ctx := c.Request.Context()
	u := shared.CurrentUser(c)
	return m.deps.Features.IsEnabled(ctx, "commerce.loan") && m.deps.Perm.HasAction(ctx, u, "commerce.loan", "view") && !rbac.MenuDenied(m.deps.Perm, u, "commerce", "loanContractsOverview")
}

func (m module) orderScope(c *gin.Context, tx *gorm.DB) *gorm.DB {
	u := shared.CurrentUser(c)
	q := m.loanScope(tx, u, testOrderTable)
	if !m.canLinkLoan(c) {
		return q.Where("loan_id IS NULL")
	}
	return q.Where("(loan_id IS NULL OR loan_id IN (?))", m.loanScope(tx, u, loanTable).Select("id"))
}

func (m module) testOrders(c *gin.Context) {
	q := m.orderScope(c, m.db(c))
	if id := c.Query("loanId"); id != "" {
		q = q.Where("loan_id=?", id)
	}
	var rows []struct{ Payload json.RawMessage }
	if err := q.Select("payload").Order("created_at DESC,id").Find(&rows).Error; err != nil {
		reply(c, nil, err)
		return
	}
	showChannel := m.deps.Features.IsEnabled(c.Request.Context(), "basics.channel")
	orders := []testOrder{}
	for _, row := range rows {
		var o testOrder
		if err := json.Unmarshal(row.Payload, &o); err != nil {
			reply(c, nil, err)
			return
		}
		o.OverdueDays = overdueDays(o.PlanEndDate, o.Stage == "完成")
		o.IsOverdue = o.OverdueDays > 0
		if !matchQuery(c, "stage", o.Stage) || c.Query("onlyOverdue") == "1" && !o.IsOverdue || !hasKeyword(c, o.Code, o.ProjectName, o.ChannelName, o.CustomerName, o.ProductLine, o.PmName, o.TechOwner) {
			continue
		}
		if !showChannel {
			o.ChannelName, o.ChannelID = "", ""
		}
		orders = append(orders, o)
	}
	reply(c, orders, nil)
}

func (m module) createTestOrder(c *gin.Context) {
	var in testInput
	if !bind(c, &in) {
		return
	}
	if !validDay(in.PlanStartDate) || !validDay(in.PlanEndDate) || in.PlanStartDate > in.PlanEndDate || in.PlannedManDays <= 0 || strings.TrimSpace(in.ProjectName) == "" || strings.TrimSpace(in.CustomerName) == "" {
		response.BadRequest(c, "请检查项目、客户、测试日期与计划人天")
		return
	}
	if in.LoanID != "" && !m.canLinkLoan(c) {
		response.Forbidden(c, "无法关联该借测单")
		return
	}
	if !m.deps.Features.IsEnabled(c.Request.Context(), "basics.channel") {
		in.ChannelName = ""
	}
	u := shared.CurrentUser(c)
	id := uuid.NewString()
	now := time.Now()
	o := testOrder{testInput: in, ID: id, Code: "CS-" + now.In(beijing).Format("200601") + "-" + strings.ToUpper(id[:8]), Stage: "未开始", TestResult: "进行中", UpdatedAt: formatDateTime(&now)}
	o.OverdueDays = overdueDays(in.PlanEndDate, false)
	o.IsOverdue = o.OverdueDays > 0
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var loanID any
		if o.LoanID != "" {
			l, err := m.lockLoan(tx, u, o.LoanID)
			if err != nil {
				return err
			}
			if l.ApprovalStatus != "已通过" || l.Stage == "完成" || l.IsReturned {
				return badRequest("请选择审批通过且尚未归还的借测单")
			}
			o.LoanNo, o.ChannelID, o.ChannelName, o.CustomerName, o.ProjectName = l.LoanNo, l.ChannelID, l.ChannelName, l.CustomerName, l.ProjectName
			l.TestStatus = "测试中"
			if err = l.save(tx); err != nil {
				return err
			}
			loanID = o.LoanID
		}
		ids, err := loanCollaborators(tx, o.TechOwner, o.PmName, o.SalesOwner, o.PresalesOwner)
		if err != nil {
			return err
		}
		raw, err := json.Marshal(o)
		if err != nil {
			return err
		}
		return tx.Table(testOrderTable).Create(map[string]any{"id": id, "owner_id": u.ID, "collaborators": ids, "loan_id": loanID, "payload": string(raw)}).Error
	})
	reply(c, o, err)
}

func (m module) changeTestOrder(c *gin.Context) {
	var in struct {
		NextStage, TestResult, ActualStartDate, ActualEndDate string
		ReportSummary, ReportFileName                         *string
		ActualManDays                                         *float64
	}
	if !bind(c, &in) {
		return
	}
	now := time.Now()
	var o testOrder
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var row struct{ Payload json.RawMessage }
		if err := m.orderScope(c, tx).Select("payload").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", c.Param("id")).Take(&row).Error; err != nil {
			return err
		}
		if err := json.Unmarshal(row.Payload, &o); err != nil {
			return err
		}
		idx := slices.Index(testStages, o.Stage)
		if idx < 0 || idx >= len(testStages)-1 {
			return badRequest("工单已完成")
		}
		if in.NextStage == "" {
			in.NextStage = testStages[idx+1]
		}
		if slices.Index(testStages, in.NextStage) < idx {
			return badRequest("请检查目标阶段")
		}
		o.Stage = in.NextStage
		if in.TestResult != "" {
			o.TestResult = in.TestResult
		}
		if !slices.Contains([]string{"进行中", "测试成功", "测试失败"}, o.TestResult) || o.Stage == "完成" && o.TestResult == "进行中" {
			return badRequest("请检查测试结果")
		}
		if in.ActualManDays != nil {
			o.ActualManDays = *in.ActualManDays
		}
		if in.ActualStartDate != "" {
			o.ActualStartDate = in.ActualStartDate
		}
		if o.ActualStartDate == "" {
			o.ActualStartDate = formatDateOnly(now)
		}
		if in.ActualEndDate != "" {
			o.ActualEndDate = in.ActualEndDate
		}
		if o.Stage == "完成" && o.ActualEndDate == "" {
			o.ActualEndDate = formatDateOnly(now)
		}
		if o.ActualManDays < 0 || !validDay(o.ActualStartDate) || o.ActualEndDate != "" && (!validDay(o.ActualEndDate) || o.ActualStartDate > o.ActualEndDate) {
			return badRequest("请检查实际测试日期与人天")
		}
		if in.ReportSummary != nil {
			o.ReportSummary = *in.ReportSummary
		}
		if in.ReportFileName != nil {
			o.ReportFileName = *in.ReportFileName
		}
		o.UpdatedAt = formatDateTime(&now)
		o.OverdueDays = overdueDays(o.PlanEndDate, o.Stage == "完成")
		o.IsOverdue = o.OverdueDays > 0
		raw, err := json.Marshal(o)
		if err != nil {
			return err
		}
		if err = tx.Table(testOrderTable).Where("id=?", o.ID).Updates(map[string]any{"payload": string(raw), "updated_at": now}).Error; err != nil {
			return err
		}
		if o.LoanID == "" {
			return nil
		}
		l, err := m.lockLoan(tx, shared.CurrentUser(c), o.LoanID)
		if err != nil {
			return err
		}
		l.TestStatus = o.TestResult
		if l.TestStatus == "进行中" {
			l.TestStatus = "测试中"
		}
		var pending int64
		if err = tx.Table(testOrderTable).Where("loan_id=? AND id<>? AND payload->>'testResult'='进行中'", o.LoanID, o.ID).Count(&pending).Error; err != nil {
			return err
		}
		if pending > 0 {
			l.TestStatus = "测试中"
		}
		return l.save(tx)
	})
	reply(c, o, err)
}
