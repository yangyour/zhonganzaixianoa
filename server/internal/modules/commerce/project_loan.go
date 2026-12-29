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
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const loanTable = "com_project_loans"
const testOrderTable = "del_test_workorders"

func (m module) loanRoutes(r *gin.RouterGroup) {
	feature, action := m.deps.Features.RequireFeature, m.deps.Perm.RequireAction
	loans := r.Group("/commerce", feature("commerce.loan"), rbac.RequireMenu(m.deps, "commerce", "loanContractsOverview"), action("commerce.loan", "view"))
	loans.GET("/loans", m.listLoans)
	loans.GET("/loans/:id", m.listLoans)
	loans.GET("/loan-items", m.listLoans)
	loans.POST("/loans/:id/ledgers", m.loanAction("ledgers"))
	loans.POST("/loans", action("commerce.loan", "edit"), m.createLoan)
	for path, permission := range map[string]string{"submit-approval": "edit", "review-approval": "approve", "advance-stage": "edit", "seal": "sign", "urge": "edit"} {
		loans.POST("/loans/:id/"+path, action("commerce.loan", permission), m.loanAction(path))
	}
	orders := r.Group("/delivery/test-workorders", feature("consign.pmpDelivery"), rbac.RequireMenu(m.deps, "consign", "projectTestOverview"), action("consign.pmpDelivery", "view"))
	orders.GET("", m.testOrders)
	orders.POST("", action("consign.pmpDelivery", "edit"), m.createTestOrder)
	orders.PUT("/:id/stage", action("consign.pmpDelivery", "edit"), m.changeTestOrder)
}

var loanStages = []string{"未开始", "设备准备", "到货确认", "测试阶段", "退还阶段", "完成"}
var testStages = []string{"未开始", "需求/方案确认", "技术测试", "测试报告", "测试复核", "邮件推送", "完成"}

type loanItemInput struct {
	VendorBrand  string `json:"vendorBrand"`
	ProductLine  string `json:"productLine"`
	ProductName  string `json:"productName"`
	ProductModel string `json:"productModel"`
	SNCode       string `json:"snCode"`
	LicenseKey   string `json:"licenseKey"`
	Quantity     int    `json:"quantity"`
	UnitDeposit  money  `json:"unitDeposit"`
}

type loanItem struct {
	loanItemInput
	ID              string `json:"id"`
	LoanID          string `json:"loanId"`
	WarehouseStatus string `json:"warehouseStatus"`
	ReturnedAt      string `json:"returnedAt"`
}

type loanInput struct {
	LoanType           string `json:"loanType"`
	ProjectName        string `json:"projectName"`
	ChannelName        string `json:"channelName"`
	CustomerName       string `json:"customerName"`
	VendorBrand        string `json:"vendorBrand"`
	Region             string `json:"region"`
	OwnerName          string `json:"ownerName"`
	PresalesName       string `json:"presalesName"`
	CommerceOwner      string `json:"commerceOwner"`
	AftersalesOwner    string `json:"aftersalesOwner"`
	FinanceOwner       string `json:"financeOwner"`
	DepositRequired    money  `json:"depositRequired"`
	ExpectedReturnDate string `json:"expectedReturnDate"`
	Remark             string `json:"remark"`
}

type loanLedger struct {
	ID           string   `json:"id"`
	LoanID       string   `json:"loanId"`
	LedgerType   string   `json:"ledgerType"`
	RefNo        string   `json:"refNo"`
	Amount       money    `json:"amount"`
	SNCodes      []string `json:"snCodes"`
	OperatorName string   `json:"operatorName"`
	Note         string   `json:"note"`
	CreatedAt    string   `json:"createdAt"`
}

type projectLoan struct {
	loanInput
	ID               string           `json:"id"`
	LoanNo           string           `json:"loanNo"`
	ProjectID        string           `json:"projectId"`
	ChannelID        string           `json:"channelId"`
	CustomerID       string           `json:"customerId"`
	Stage            string           `json:"stage"`
	TestStatus       string           `json:"testStatus"`
	ApprovalStatus   string           `json:"approvalStatus"`
	WorkflowID       string           `json:"workflowId"`
	DepositReceived  money            `json:"depositReceived"`
	DepositRefunded  money            `json:"depositRefunded"`
	LoanDate         string           `json:"loanDate"`
	ActualReturnDate string           `json:"actualReturnDate"`
	IsReturned       bool             `json:"isReturned"`
	OverdueDays      int              `json:"overdueDays"`
	Sealed           bool             `json:"sealed"`
	SealedAt         string           `json:"sealedAt"`
	UrgedAt          string           `json:"urgedAt"`
	StageCards       map[string]gin.H `json:"stageCards"`
	Items            []loanItem       `json:"items"`
	Ledgers          []loanLedger     `json:"ledgers"`
	ApprovalTrail    []gin.H          `json:"approvalTrail"`
	CreatedAt        string           `json:"createdAt"`
}

type testInput struct {
	LoanID         string  `json:"loanId"`
	ProjectName    string  `json:"projectName"`
	ChannelName    string  `json:"channelName"`
	CustomerName   string  `json:"customerName"`
	VendorBrand    string  `json:"vendorBrand"`
	ProductLine    string  `json:"productLine"`
	PmName         string  `json:"pmName"`
	TechOwner      string  `json:"techOwner"`
	SalesOwner     string  `json:"salesOwner"`
	PresalesOwner  string  `json:"presalesOwner"`
	PlanStartDate  string  `json:"planStartDate"`
	PlanEndDate    string  `json:"planEndDate"`
	PlannedManDays float64 `json:"plannedManDays"`
}

type testOrder struct {
	testInput
	ID              string  `json:"id"`
	Code            string  `json:"code"`
	LoanNo          string  `json:"loanNo"`
	ChannelID       string  `json:"channelId"`
	Stage           string  `json:"stage"`
	TestResult      string  `json:"testResult"`
	IsOverdue       bool    `json:"isOverdue"`
	OverdueDays     int     `json:"overdueDays"`
	ActualStartDate string  `json:"actualStartDate"`
	ActualEndDate   string  `json:"actualEndDate"`
	ActualManDays   float64 `json:"actualManDays"`
	ReportSummary   string  `json:"reportSummary"`
	ReportFileName  string  `json:"reportFileName"`
	UpdatedAt       string  `json:"updatedAt"`
}

func (m module) loanScope(tx *gorm.DB, u *shared.AuthUser, table string) *gorm.DB {
	return m.deps.Perm.ApplyDataScope(tx.Table(table).Where("tenant_id=?", shared.TenantID(u.TenantID)), u, shared.ScopeColumns{
		OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators",
	})
}

func validDay(day string) bool {
	d, err := time.Parse(time.DateOnly, day)
	return err == nil && d.Year() > 0
}

func overdueDays(day string, done bool) int {
	if done {
		return 0
	}
	_, days := expiryWarning(time.Now(), day, 0)
	if days == nil {
		return 0
	}
	return max(0, -*days)
}

func (l *projectLoan) refresh() {
	l.OverdueDays = overdueDays(l.ExpectedReturnDate, l.IsReturned)
	if l.Stage == "未开始" && l.ApprovalStatus == "已通过" {
		l.Stage = "设备准备"
	}
	if l.StageCards == nil {
		l.StageCards = map[string]gin.H{}
	}
	for idx, stage := range loanStages[1:5] {
		card := l.StageCards[stage]
		if card == nil {
			owners := []string{l.CommerceOwner, l.CommerceOwner + " / " + l.FinanceOwner, l.AftersalesOwner, l.AftersalesOwner + " / " + l.FinanceOwner}
			card = gin.H{"owners": owners[idx]}
			l.StageCards[stage] = card
		}
		card["status"] = "pending"
		if i := slices.Index(loanStages, l.Stage); i > idx+1 {
			card["status"] = "done"
		} else if i == idx+1 {
			card["status"] = "active"
		}
	}
}

type loanRow struct {
	Payload                             json.RawMessage
	ApprovalStatus, WorkflowID, OwnerID string
}

func (row loanRow) decode() (projectLoan, error) {
	var l projectLoan
	if err := json.Unmarshal(row.Payload, &l); err != nil {
		return l, err
	}
	l.ApprovalStatus, l.WorkflowID = row.ApprovalStatus, row.WorkflowID
	l.refresh()
	return l, nil
}

func (m module) lockLoan(tx *gorm.DB, u *shared.AuthUser, id string) (projectLoan, error) {
	var row loanRow
	if err := m.loanScope(tx, u, loanTable).Where("id=?", id).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&row).Error; err != nil {
		return projectLoan{}, err
	}
	return row.decode()
}

func (l *projectLoan) save(tx *gorm.DB) error {
	l.refresh()
	data, err := json.Marshal(l)
	if err != nil {
		return err
	}
	return tx.Table(loanTable).Where("id=?", l.ID).Updates(map[string]any{
		"approval_status": l.ApprovalStatus, "workflow_id": l.WorkflowID, "updated_at": time.Now(), "payload": string(data),
	}).Error
}

// 同名员工无法可靠匹配时，不授予额外的协作权限。
func loanCollaborators(tx *gorm.DB, names ...string) (string, error) {
	var ids []string
	err := tx.Table("sys_users").Select("min(id)").Where("status='active' AND name<>'' AND name IN ?", names).Group("name").Having("count(*)=1").Pluck("min(id)", &ids).Error
	if err != nil {
		return "", err
	}
	if ids == nil {
		ids = []string{}
	}
	data, err := json.Marshal(ids)
	return string(data), err
}

// 表单按名称录入。仅绑定当前账号范围内唯一匹配的主数据，避免串联同名客户或项目。
func (m module) linkLoan(tx *gorm.DB, u *shared.AuthUser, l *projectLoan) error {
	lookup := func(q *gorm.DB, name string) (string, error) {
		var ids []string
		if err := q.Where("name=?", strings.TrimSpace(name)).Limit(2).Pluck("id", &ids).Error; err != nil {
			return "", err
		}
		if len(ids) == 1 {
			return ids[0], nil
		}
		return "", nil
	}
	var err error
	scope := shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"}
	l.CustomerID, err = lookup(m.deps.Perm.ApplyDataScope(tx.Table("crm_customers"), u, scope), l.CustomerName)
	if err != nil {
		return err
	}
	if l.CustomerID != "" && m.deps.Features.IsEnabled(tx.Statement.Context, "sales.projects") && m.deps.Perm.HasAction(tx.Statement.Context, u, "sales.projects", "view") {
		projects := m.deps.Perm.ApplyDataScope(tx.Table("sal_projects"), u, scope)
		l.ProjectID, err = lookup(projects.Where("customer_id=?", l.CustomerID), l.ProjectName)
		if err != nil {
			return err
		}
	}
	if l.ChannelName != "" && m.deps.Features.IsEnabled(tx.Statement.Context, "basics.channel") {
		scope.PreSalesCol, scope.AfterSalesCol = "owner_id", "owner_id"
		l.ChannelID, err = lookup(m.deps.Perm.ApplyDataScope(tx.Table("chn_partners"), u, scope), l.ChannelName)
	}
	return err
}

func (m module) createLoan(c *gin.Context) {
	var in struct {
		loanInput
		Items []loanItemInput
	}
	if !bind(c, &in) {
		return
	}
	now := time.Now()
	today := formatDateOnly(now)
	u := shared.CurrentUser(c)
	if !validDay(in.ExpectedReturnDate) || in.ExpectedReturnDate < today || (in.LoanType != "渠道借测" && in.LoanType != "公司借测") || len(in.Items) == 0 || strings.TrimSpace(in.ProjectName) == "" || strings.TrimSpace(in.CustomerName) == "" || (in.LoanType == "渠道借测" && strings.TrimSpace(in.ChannelName) == "") {
		response.BadRequest(c, "请检查项目、客户、渠道、设备与归还日期")
		return
	}
	id := uuid.NewString()
	l := projectLoan{loanInput: in.loanInput, ID: id, LoanNo: "JC-" + today[:4] + today[5:7] + "-" + strings.ToUpper(id[:8]), Stage: "未开始", ApprovalStatus: "草稿", TestStatus: "待测试", LoanDate: today, CreatedAt: formatDateTime(&now), Ledgers: []loanLedger{}, ApprovalTrail: []gin.H{{"step": 1, "role": "借测申请人", "approver": u.Name, "status": "已完成", "time": formatDateTime(&now)}}}
	if l.OwnerName == "" {
		l.OwnerName = u.Name
	}
	seen := map[string]bool{}
	for _, it := range in.Items {
		it.SNCode = strings.TrimSpace(it.SNCode)
		if it.Quantity <= 0 || strings.TrimSpace(it.ProductName) == "" || seen[it.SNCode] {
			response.BadRequest(c, "请检查设备名称、数量和序列号")
			return
		}
		if it.SNCode != "" && it.SNCode != "待原厂分配" {
			seen[it.SNCode] = true
		}
		l.Items = append(l.Items, loanItem{loanItemInput: it, ID: uuid.NewString(), LoanID: id, WarehouseStatus: "待备货"})
	}
	l.refresh()
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if err := m.linkLoan(tx, u, &l); err != nil {
			return err
		}
		ids, err := loanCollaborators(tx, l.OwnerName, l.PresalesName, l.CommerceOwner, l.AftersalesOwner, l.FinanceOwner)
		if err != nil {
			return err
		}
		data, err := json.Marshal(l)
		if err != nil {
			return err
		}
		return tx.Table(loanTable).Create(map[string]any{"id": id, "owner_id": u.ID, "collaborators": ids, "approval_status": l.ApprovalStatus, "deposit_required": l.DepositRequired, "payload": string(data)}).Error
	})
	reply(c, l, err)
}

func matchQuery(c *gin.Context, key, value string) bool {
	q := strings.TrimSpace(c.Query(key))
	return q == "" || q == "全部" || q == value
}
func hasKeyword(c *gin.Context, fields ...string) bool {
	return strings.Contains(strings.ToLower(strings.Join(fields, " ")), strings.ToLower(strings.TrimSpace(c.Query("keyword"))))
}
func (m module) listLoans(c *gin.Context) {
	q := m.loanScope(m.db(c), shared.CurrentUser(c), loanTable)
	id := c.Param("id")
	if id != "" {
		q = q.Where("id=?", id)
	}
	var rows []loanRow
	if err := q.Order("created_at DESC,id").Find(&rows).Error; err != nil {
		reply(c, nil, err)
		return
	}
	loans := []projectLoan{}
	items := []gin.H{}
	for _, row := range rows {
		l, err := row.decode()
		if err != nil {
			reply(c, nil, err)
			return
		}
		if id != "" {
			err = loadLoanTrail(m.db(c), &l)
			reply(c, l, err)
			return
		}
		if !matchQuery(c, "stage", l.Stage) || !matchQuery(c, "loanType", l.LoanType) || !matchQuery(c, "channelName", l.ChannelName) || !matchQuery(c, "vendorBrand", l.VendorBrand) || (c.Query("onlyOverdue") == "1" && l.OverdueDays == 0) || !hasKeyword(c, l.LoanNo, l.ProjectName, l.ChannelName, l.CustomerName, l.VendorBrand, l.OwnerName) {
			continue
		}
		loans = append(loans, l)
		if strings.HasSuffix(c.FullPath(), "/loan-items") {
			for _, it := range l.Items {
				items = append(items, gin.H{"id": it.ID, "loanId": l.ID, "loanNo": l.LoanNo, "projectName": l.ProjectName, "channelName": l.ChannelName, "customerName": l.CustomerName, "expectedReturnDate": l.ExpectedReturnDate, "overdueDays": l.OverdueDays, "vendorBrand": it.VendorBrand, "productLine": it.ProductLine, "productName": it.ProductName, "productModel": it.ProductModel, "snCode": it.SNCode, "licenseKey": it.LicenseKey, "quantity": it.Quantity, "unitDeposit": it.UnitDeposit, "warehouseStatus": it.WarehouseStatus, "returnedAt": it.ReturnedAt})
			}
		}
	}
	if id != "" {
		reply(c, nil, gorm.ErrRecordNotFound)
		return
	}
	if strings.HasSuffix(c.FullPath(), "/loan-items") {
		reply(c, items, nil)
		return
	}
	reply(c, loans, nil)
}

// 审批中心也可办理借测，从当前流程读取真实办理人和节点，不依赖客户端传入的审批人。
func loadLoanTrail(tx *gorm.DB, l *projectLoan) error {
	if l.WorkflowID == "" {
		return nil
	}
	var tasks []workflow.Task
	if err := tx.Where("instance_id=? AND task_type='APPROVE' AND state<>'CANCELLED'", l.WorkflowID).Order("created_at,id").Find(&tasks).Error; err != nil {
		return err
	}
	l.ApprovalTrail = l.ApprovalTrail[:1]
	for _, t := range tasks {
		status := "审批中"
		if t.Result == "驳回" {
			status = "已驳回"
		} else if t.State == "DONE" {
			status = "已完成"
		}
		l.ApprovalTrail = append(l.ApprovalTrail, gin.H{"step": len(l.ApprovalTrail) + 1, "role": t.NodeName, "approver": t.AssigneeName, "status": status, "time": formatDateTime(t.ActedAt), "comment": t.Comment})
	}
	return nil
}

func (m module) loanAction(path string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in struct {
			loanLedger
			NextStage, Decision, Comment string
		}
		if path != "seal" && path != "submit-approval" && !bind(c, &in) {
			return
		}
		if path == "ledgers" && !m.ledgerAllowed(c, in.LedgerType) {
			response.Forbidden(c, "无权登记此类流水")
			return
		}
		u := shared.CurrentUser(c)
		now := time.Now()
		var l projectLoan
		var event string
		err := m.db(c).Transaction(func(tx *gorm.DB) error {
			id := c.Param("id")
			var err error
			if path == "review-approval" {
				// 与审批中心保持相同锁序：先流程，再单据。
				var row loanRow
				if err = m.loanScope(tx, u, loanTable).Select("approval_status").Where("id=?", id).Take(&row).Error; err != nil {
					return err
				}
				decision := map[string]string{"APPROVED": "approve", "REJECTED": "reject"}[in.Decision]
				if row.ApprovalStatus != "审批中" || decision == "" {
					return badRequest("请检查借测审批状态和处理意见")
				}
				event, err = workflow.ReviewCommerceTask(tx, m.deps, u, "projectLoan", id, decision, in.Comment)
				if err != nil {
					return err
				}
			}
			l, err = m.lockLoan(tx, u, id)
			if err != nil {
				return err
			}
			if l.Stage == "完成" {
				return badRequest("借测已完成")
			}
			if l.ApprovalStatus != "已通过" && path != "submit-approval" && path != "review-approval" {
				return badRequest("请先完成借测审批")
			}
			switch path {
			case "submit-approval":
				if l.ApprovalStatus != "草稿" && l.ApprovalStatus != "已驳回" {
					return badRequest("请勿重复提交审批")
				}
				var owner string
				if err = tx.Table(loanTable).Select("owner_id").Where("id=?", id).Row().Scan(&owner); err != nil {
					return err
				}
				if owner != u.ID {
					return badRequest("请由借测申请人提交")
				}
				l.ApprovalStatus, l.WorkflowID = "审批中", ""
				if err = l.save(tx); err != nil {
					return err
				}
				form, err := json.Marshal(gin.H{"loanNo": l.LoanNo, "loanType": l.LoanType, "projectName": l.ProjectName, "customerName": l.CustomerName, "channelName": l.ChannelName, "expectedReturnDate": l.ExpectedReturnDate, "depositRequired": l.DepositRequired})
				if err != nil {
					return err
				}
				wf, err := workflow.StartInTx(tx, m.deps, u, workflow.StartRequest{TemplateCode: "wf_project_loan", RelatedBizType: "projectLoan", RelatedBizID: l.ID, Title: l.ProjectName + "借测申请", FormData: form, Amount: json.Number(l.DepositRequired.String())})
				if err != nil {
					return err
				}
				l.WorkflowID = wf.ID
				if wf.Status == "APPROVED" {
					l.ApprovalStatus = "已通过"
					event = wf.ID
				}
			case "advance-stage":
				idx := slices.Index(loanStages, l.Stage)
				if idx < 1 || idx >= len(loanStages)-1 || in.NextStage != "" && in.NextStage != loanStages[idx+1] {
					return badRequest("请按顺序推进借测阶段")
				}
				if loanStages[idx+1] == "完成" && !l.settled() {
					return badRequest("请先归还设备并结清押金")
				}
				card := l.StageCards[l.Stage]
				card["updatedAt"], card["updatedBy"], card["note"] = formatDateTime(&now), u.Name, strings.TrimSpace(in.Note)
				l.Stage = loanStages[idx+1]
			case "seal":
				if l.Sealed {
					return badRequest("借测单已盖章")
				}
				l.Sealed, l.SealedAt = true, formatDateTime(&now)
			case "urge":
				if l.IsReturned {
					return badRequest("设备已归还")
				}
				err = tx.Exec(`INSERT INTO sys_notifications(id,user_id,category,title,content,biz_type,biz_id,link_path)
                SELECT gen_random_uuid()::text, id,'commerce','借测归还提醒',?,'projectLoan',?,?
                FROM sys_users WHERE status='active' AND id IN (
                SELECT owner_id FROM com_project_loans WHERE id=?
                UNION SELECT jsonb_array_elements_text(collaborators) FROM com_project_loans WHERE id=?)`, l.LoanNo+" 预计归还日 "+l.ExpectedReturnDate, l.ID, "/application/commerce/loanContractsOverview?q="+l.LoanNo, l.ID, l.ID).Error
				if err != nil {
					return err
				}
				l.UrgedAt = formatDateTime(&now)
			case "ledgers":
				if err = l.addLedger(in.loanLedger, u.Name, now); err != nil {
					return err
				}
			}
			if err = loadLoanTrail(tx, &l); err != nil {
				return err
			}
			return l.save(tx)
		})
		if err == nil {
			workflow.PublishReview(m.deps, event)
			if m.deps.Audit != nil {
				m.deps.Audit.Record(c.Request.Context(), u, "commerce.loan", path, l.ID, map[string]any{"loanNo": l.LoanNo, "stage": l.Stage, "ledgerType": in.LedgerType}, c.ClientIP())
			}
		}
		reply(c, l, err)
	}
}

func (m module) ledgerAllowed(c *gin.Context, kind string) bool {
	ctx := c.Request.Context()
	u := shared.CurrentUser(c)
	switch kind {
	case "押金收款核销", "押金退还核销", "付款核销", "付款申请":
		resource := "commerce.payment"
		if kind == "押金收款核销" {
			resource = "commerce.receivable"
		}
		if !m.deps.Features.IsEnabled(ctx, "commerce.finance") {
			return false
		}
		if kind == "付款申请" {
			return m.deps.Perm.HasAction(ctx, u, "commerce.loan", "edit")
		}
		return m.deps.Perm.HasAction(ctx, u, resource, "verify")
	case "入库单", "出库单", "借测退还", "采购退还":
		action := map[string]string{"入库单": "stockIn", "出库单": "stockOut", "借测退还": "return", "采购退还": "return"}[kind]
		return m.deps.Features.IsEnabled(ctx, "commerce.purchase") && !m.purchaseDenied(c) && m.deps.Perm.HasAction(ctx, u, "commerce.purchase", action)
	}
	return m.deps.Perm.HasAction(ctx, u, "commerce.loan", "edit")
}
func (l *projectLoan) settled() bool {
	return l.IsReturned && l.DepositReceived >= l.DepositRequired && l.DepositReceived == l.DepositRefunded
}

func cleanSerials(codes []string) ([]string, error) {
	seen := map[string]bool{}
	out := []string{}
	for _, s := range codes {
		s = strings.TrimSpace(s)
		if s == "" || s == "待原厂分配" || seen[s] {
			return nil, badRequest("请检查序列号是否重复或为空")
		}
		seen[s] = true
		out = append(out, s)
	}
	return out, nil
}

func (l *projectLoan) addLedger(in loanLedger, operator string, now time.Time) error {
	in.ID, in.LoanID, in.OperatorName, in.CreatedAt = uuid.NewString(), l.ID, operator, formatDateTime(&now)
	in.RefNo = strings.TrimSpace(in.RefNo)
	if in.RefNo == "" {
		in.RefNo = "JC-" + strings.ToUpper(in.ID[:8])
	}
	for _, prev := range l.Ledgers {
		if in.RefNo == prev.RefNo && in.LedgerType == prev.LedgerType {
			return badRequest("该流水已登记")
		}
	}
	codes, err := cleanSerials(in.SNCodes)
	if err != nil {
		return err
	}
	in.SNCodes = codes
	switch in.LedgerType {
	case "押金收款核销":
		if err := checkAmount(l.DepositRequired, l.DepositReceived, in.Amount, "押金收款"); err != nil {
			return err
		}
		l.DepositReceived += in.Amount
	case "押金退还核销":
		if err := checkAmount(l.DepositReceived, l.DepositRefunded, in.Amount, "押金退还"); err != nil {
			return err
		}
		l.DepositRefunded += in.Amount
	case "付款申请", "付款核销":
		if in.Amount <= 0 {
			return badRequest("请输入付款金额")
		}
	case "厂家借测单", "入库单", "出库单", "借测退还", "采购退还":
		if (in.LedgerType == "入库单" || in.LedgerType == "出库单") && len(codes) == 0 {
			return badRequest("请填写设备序列号")
		}
		next := map[string]string{"厂家借测单": "厂家借测中", "入库单": "已入库", "出库单": "已出库", "借测退还": "已退还入库", "采购退还": "已退还原厂"}[in.LedgerType]
		// 指定序列号只操作对应设备。新序列号只能分配给尚未编号的行。
		targets := []int{}
		if len(codes) == 0 {
			for i := range l.Items {
				targets = append(targets, i)
			}
		}
		for _, code := range codes {
			idx := slices.IndexFunc(l.Items, func(it loanItem) bool { return it.SNCode == code })
			if idx < 0 && (next == "厂家借测中" || next == "已入库") {
				idx = slices.IndexFunc(l.Items, func(it loanItem) bool { return it.SNCode == "" || it.SNCode == "待原厂分配" })
				if idx >= 0 {
					l.Items[idx].SNCode = code
				}
			}
			if idx < 0 {
				return badRequest("未找到对应的借测设备")
			}
			targets = append(targets, idx)
		}
		for _, idx := range targets {
			it := &l.Items[idx]
			allowed := map[string][]string{"厂家借测中": {"待备货"}, "已入库": {"待备货", "厂家借测中"}, "已出库": {"已入库"}, "已退还入库": {"已出库"}, "已退还原厂": {"已退还入库", "已入库", "厂家借测中"}}
			if !slices.Contains(allowed[next], it.WarehouseStatus) {
				return badRequest("设备当前状态不允许该操作")
			}
			it.WarehouseStatus = next
			if strings.HasPrefix(next, "已退还") {
				it.ReturnedAt = formatDateOnly(now)
			}
		}
		l.IsReturned = !slices.ContainsFunc(l.Items, func(it loanItem) bool { return it.ReturnedAt == "" })
		if l.IsReturned && l.ActualReturnDate == "" {
			l.ActualReturnDate = formatDateOnly(now)
		}
	default:
		return badRequest("请选择有效流水类型")
	}
	if l.settled() && l.Stage == "退还阶段" {
		l.Stage = "完成"
	}
	l.Ledgers = append([]loanLedger{in}, l.Ledgers...)
	return nil
}
