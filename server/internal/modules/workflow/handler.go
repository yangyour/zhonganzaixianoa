package workflow

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func finish(c *gin.Context, data any, err error) {
	switch {
	case err == nil:
		response.OK(c, data)
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在")
	case errors.Is(err, errForbidden):
		response.Forbidden(c, err.Error())
	case errors.Is(err, errInvalid), errors.Is(err, errCycle):
		response.BadRequest(c, err.Error())
	case errors.Is(err, errConflict):
		response.Fail(c, http.StatusConflict, 40901, err.Error())
	default:
		_ = c.Error(err)
		response.ServerError(c, "操作失败，请稍后重试")
	}
}

func (m *Module) db(c *gin.Context) *gorm.DB {
	return m.service.deps.DB.WithContext(c.Request.Context())
}
func visibleTemplates(db *gorm.DB, c *gin.Context) *gorm.DB {
	if u := shared.CurrentUser(c); u != nil && u.ActiveOrgMode != "" && shared.ProductLine(c) == "ecp" {
		return db.Where("feature_key NOT IN ?", []string{"commerce.loan", "basics.channel"})
	}
	return db
}
func (m *Module) templates(c *gin.Context) {
	list, err := templates(visibleTemplates(m.db(c), c))
	finish(c, list, err)
}

// StartContract connects the generic drawer to the commerce transaction without an import cycle.
var StartContract func(*gin.Context, *shared.Deps, StartRequest)

func (m *Module) start(c *gin.Context) {
	var payload struct {
		StartRequest
		CCUserIDs []string `json:"ccUserIds"`
	}
	if c.ShouldBindJSON(&payload) != nil {
		finish(c, nil, errInvalid)
		return
	}
	r := payload.StartRequest
	// 必须从业务单据发起，避免产生没有关联单据的空审批。
	if r.TemplateCode == "wf_channel_change" || r.TemplateCode == "wf_project_loan" || r.RelatedBizType == "channelChange" || r.RelatedBizType == "projectLoan" {
		finish(c, nil, errForbidden)
		return
	}
	// 发起抽屉将抄送人放在顶层。统一到表单后再交给合同入口和幂等校验。
	if len(payload.CCUserIDs) > 0 {
		form := map[string]json.RawMessage{}
		if len(r.FormData) > 0 && (json.Unmarshal(r.FormData, &form) != nil || form == nil) {
			finish(c, nil, errInvalid)
			return
		}
		if _, ok := form["ccUserIds"]; !ok {
			form["ccUserIds"], _ = json.Marshal(payload.CCUserIDs)
			r.FormData, _ = json.Marshal(form)
		}
	}
	if StartContract != nil && (r.TemplateCode == "wf_sales_contract" || r.TemplateCode == "wf_purchase_contract") && (r.RelatedBizType == "" || r.RelatedBizType == "project") {
		StartContract(c, m.service.deps, r)
		return
	}
	if key := c.GetHeader("Idempotency-Key"); key != "" {
		r.IdempotencyKey = key
	}
	i, err := m.service.start(c.Request.Context(), shared.CurrentUser(c), r)
	if err == nil {
		markNodes(i)
	}
	finish(c, i, err)
}

func (m *Module) action(c *gin.Context) {
	var r struct {
		ActionRequest
		TargetUserID   string `json:"targetUserId"`
		TargetUserName string `json:"targetUserName"`
	}
	if c.ShouldBindJSON(&r) != nil {
		finish(c, nil, errInvalid)
		return
	}
	if r.TargetID == "" {
		r.TargetID = r.TargetUserID
	}
	if r.TargetName == "" {
		r.TargetName = r.TargetUserName
	}
	switch r.Action {
	case "addSign":
		r.Action = "add_sign"
	case "forwardRead":
		r.Action = "forward_read"
	case "forceComplete":
		r.Action = "force_complete"
	}
	page := "wf-todo"
	switch r.Action {
	case "withdraw", "urge":
		page = "wf-mine"
	case "read":
		page = "wf-unread"
	}
	if rbac.MenuDenied(m.service.deps.Perm, shared.CurrentUser(c), "wf-core", page) {
		finish(c, nil, errForbidden)
		return
	}
	err := m.service.act(c.Request.Context(), shared.CurrentUser(c), []string{c.Param("id")}, r.ActionRequest, c.GetHeader("Idempotency-Key"))
	finish(c, gin.H{"taskId": c.Param("id"), "action": r.Action}, err)
}

func (m *Module) batch(defaultAction string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var r struct {
			TaskIDs        []string `json:"taskIds"`
			Action         string   `json:"action"`
			Comment        string   `json:"comment"`
			TargetID       string   `json:"targetId"`
			TargetName     string   `json:"targetName"`
			TargetUserID   string   `json:"targetUserId"`
			TargetUserName string   `json:"targetUserName"`
		}
		if c.ShouldBindJSON(&r) != nil {
			finish(c, nil, errInvalid)
			return
		}
		action := defaultAction
		if r.Action != "" && r.Action != defaultAction {
			if defaultAction != "approve" || r.Action != "transfer" {
				finish(c, nil, errInvalid)
				return
			}
			action = r.Action
		}
		u := shared.CurrentUser(c)
		if defaultAction == "approve" {
			allowed := u.IsAdmin
			if perm := m.service.deps.Perm; perm != nil {
				allowed = perm.HasAction(c.Request.Context(), u, "workflow", "batchApprove")
			}
			if !allowed {
				finish(c, nil, errForbidden)
				return
			}
		}
		if r.TargetID == "" {
			r.TargetID = r.TargetUserID
		}
		if r.TargetName == "" {
			r.TargetName = r.TargetUserName
		}
		err := m.service.act(c.Request.Context(), shared.CurrentUser(c), r.TaskIDs, ActionRequest{
			Action: action, Comment: r.Comment, TargetID: r.TargetID, TargetName: r.TargetName,
		}, c.GetHeader("Idempotency-Key"))
		finish(c, gin.H{"count": len(r.TaskIDs), "processedCount": len(r.TaskIDs), "updatedCount": len(r.TaskIDs)}, err)
	}
}

// 参与人可追溯本人的办理记录，过期且从未办理的代理人不能继续查阅。
func visible(q *gorm.DB, u *shared.AuthUser) *gorm.DB {
	if u.IsAdmin {
		return q
	}
	aliases := userAliases(u)
	return q.Where(`(i.initiator_id IN ? OR EXISTS (SELECT 1 FROM wf_tasks t WHERE t.instance_id=i.id AND
 (`+ownerSQL+` IN ? OR (t.state='PENDING' AND `+canHandle+`)))
 OR EXISTS (SELECT 1 FROM wf_approval_logs l WHERE l.instance_id=i.id AND l.actor_id IN ?))`, aliases, aliases, aliases, aliases, aliases)
}

// 详情包含原始表单快照。列表与详情均按当前权限隐藏采购底价，不能改写历史记录。
func (m *Module) canViewCost(c *gin.Context) bool {
	perm := m.service.deps.Perm
	u := shared.CurrentUser(c)
	if perm == nil {
		return u.IsAdmin
	}
	return perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount")
}

func maskFormCosts(i *Instance) error {
	if len(i.FormData) == 0 {
		return nil
	}
	var form map[string]any
	decoder := json.NewDecoder(strings.NewReader(string(i.FormData)))
	decoder.UseNumber()
	if err := decoder.Decode(&form); err != nil {
		return err
	}
	for _, key := range []string{"marginRate", "grossProfitAmount", "grossMarginRate", "purchaseTotalAmount", "purchaseLines", "costPrice"} {
		delete(form, key)
	}
	lines, _ := form["items"].([]any)
	for _, line := range lines {
		row, _ := line.(map[string]any)
		delete(row, "costPrice")
		delete(row, "purchaseUnitPrice")
		if i.TemplateCode == "wf_purchase_contract" {
			delete(row, "unitPrice")
		}
	}
	var err error
	i.FormData, err = json.Marshal(form)
	return err
}

func (m *Module) detail(c *gin.Context) {
	db := m.db(c)
	var i Instance
	q := visible(db.Table("wf_instances AS i"), shared.CurrentUser(c))
	refID := c.Param("id")
	if err := q.Where("i.id=? OR i.id=(SELECT t.instance_id FROM wf_tasks t WHERE t.id=? LIMIT 1)", refID, refID).Take(&i).Error; err != nil {
		finish(c, nil, err)
		return
	}
	var tasks []Task
	var logs []ApprovalLog
	if err := db.Where("instance_id=?", i.ID).Order("node_index,created_at,id").Find(&tasks).Error; err != nil {
		finish(c, nil, err)
		return
	}
	if err := db.Where("instance_id=?", i.ID).Order("created_at,id").Find(&logs).Error; err != nil {
		finish(c, nil, err)
		return
	}
	markNodes(&i)
	for j := range i.Nodes {
		if i.Nodes[j].Type == "SUBMIT" && len(i.Nodes[j].Assignees) == 0 && i.InitiatorName != "" {
			i.Nodes[j].Assignees = []Person{{ID: i.InitiatorID, Name: i.InitiatorName}}
		}
		if j > i.CurrentNodeIndex {
			break
		}
		var assigned []Person
		seen := map[string]bool{}
		for _, task := range tasks {
			if task.NodeIndex != j || task.TaskType != i.Nodes[j].Type || task.Result == "转办" || task.State == "CANCELLED" {
				continue
			}
			if j == i.CurrentNodeIndex && i.Status == "RUNNING" && task.State != "PENDING" {
				continue
			}
			if !seen[task.AssigneeID] {
				assigned = append(assigned, Person{task.AssigneeID, task.AssigneeName})
				seen[task.AssigneeID] = true
			}
		}
		if len(assigned) > 0 {
			i.Nodes[j].Assignees = assigned
		}
	}
	var instance any = i
	if !m.canViewCost(c) {
		if err := maskFormCosts(&i); err != nil {
			finish(c, nil, err)
			return
		}
		instance = i
		if i.TemplateCode == "wf_purchase_contract" {
			instance = struct {
				Instance
				Amount *json.Number `json:"amount"`
			}{Instance: i}
		}
	}
	finish(c, gin.H{"instance": instance, "nodes": i.Nodes, "tasks": tasks, "logs": logs}, nil)
}

type item struct {
	Task
	InstanceNo    string       `json:"instanceNo"`
	TemplateCode  string       `json:"templateCode"`
	TemplateName  string       `json:"templateName"`
	Category      string       `json:"category"`
	Title         string       `json:"title"`
	InitiatorID   string       `json:"initiatorId"`
	InitiatorName string       `json:"initiatorName"`
	DeptName      string       `json:"deptName"`
	Status        string       `json:"status"`
	Amount        *json.Number `json:"amount"`
	SLADeadline   time.Time    `gorm:"column:sla_deadline" json:"slaDeadline"`
	IsOverdue     bool         `json:"isOverdue"`
	CustomerName  string       `json:"customerName,omitempty"`
}

const inboxJoin = "wf_tasks AS t JOIN wf_instances i ON i.id=t.instance_id"

func (m *Module) tasks(c *gin.Context) {
	page, e1 := strconv.Atoi(c.DefaultQuery("page", "1"))
	size, e2 := strconv.Atoi(c.DefaultQuery("pageSize", "20"))
	if e1 != nil || e2 != nil || page < 1 || size < 1 || size > 500 || page > 10000000 {
		finish(c, nil, errInvalid)
		return
	}
	db, u := m.db(c), shared.CurrentUser(c)
	aliases := userAliases(u)
	mode := c.DefaultQuery("mode", "todo")
	group, menuKey := "wf-core", "wf-"+mode
	switch mode {
	case "query-instance":
		group, menuKey = "wf-manage", "wf-instance"
	case "query-task":
		group, menuKey = "wf-manage", "wf-task-query"
	}
	if rbac.MenuDenied(m.service.deps.Perm, u, group, menuKey) {
		finish(c, nil, errForbidden)
		return
	}
	q := db.Table(inboxJoin)
	fields := "t.*"
	order := "t.created_at DESC,t.id"
	switch mode {
	case "todo", "unread":
		kind := "APPROVE"
		if mode == "unread" {
			kind = "CC"
		}
		q = q.Where("t.state='PENDING' AND t.task_type=?", kind).Where(canHandle, aliases, aliases)
	case "finished", "read":
		kind := "APPROVE"
		if mode == "read" {
			kind = "CC"
		}
		q = q.Where(`t.state='DONE' AND t.task_type=? AND EXISTS (SELECT 1 FROM wf_approval_logs a
   WHERE a.task_id=t.id AND a.actor_id IN ? AND a.action IN ('approve','force_complete','reject','transfer','read'))`, kind, aliases)
		order = "t.acted_at DESC,t.id"
	case "query-task":
		q = visible(q, u)
	case "mine", "query-instance":
		q = db.Table("wf_instances AS i")
		if mode == "mine" {
			q = q.Where("i.initiator_id IN ?", aliases)
		} else {
			q = visible(q, u)
		}
		fields = `i.id, i.id AS instance_id, i.created_at,i.version,i.current_node_index AS node_index,
   COALESCE(i.nodes_json->i.current_node_index->>'label', '') AS node_name,
   COALESCE((SELECT string_agg(DISTINCT t2.assignee_name, '、') FROM wf_tasks t2 WHERE t2.instance_id=i.id AND t2.node_index=i.current_node_index AND t2.state='PENDING'),
     COALESCE(i.nodes_json->i.current_node_index->'assignees'->0->>'name', '')) AS assignee_name`
		order = "i.created_at DESC,i.id"
	default:
		finish(c, nil, errInvalid)
		return
	}
	q = q.Joins("LEFT JOIN wf_templates w ON w.code=i.template_code")
	if k := strings.TrimSpace(c.Query("keyword")); k != "" {
		k = "%" + k + "%"
		q = q.Where("(i.title ILIKE ? OR i.instance_no ILIKE ? OR i.template_name ILIKE ? OR i.initiator_name ILIKE ? OR i.form_data->>'customerName' ILIKE ?)", k, k, k, k, k)
	}
	if code := c.DefaultQuery("templateCode", c.DefaultQuery("templateName", c.Query("template"))); code != "" {
		q = q.Where("(i.template_code=? OR i.template_name=?)", code, code)
	}
	if id := strings.TrimSpace(c.DefaultQuery("initiatorId", c.Query("initiator"))); id != "" {
		q = q.Where("(i.initiator_id IN ? OR i.initiator_name ILIKE ?)", idAliases(id), "%"+id+"%")
	}
	filter := c.Query("subFilter")
	switch mode {
	case "todo":
		if filter == "系统转办" {
			q = q.Where("t.delegated_from<>'' OR EXISTS (SELECT 1 FROM wf_approval_logs l WHERE l.instance_id=i.id AND l.node_index=t.node_index AND l.action='transfer' AND l.target_id=t.assignee_id)")
		}
	case "mine", "query-instance":
		if statuses := map[string][]string{"进行中": {"RUNNING"}, "已完成": {"APPROVED"}, "流程异常": {"REJECTED"}, "已作废": {"CANCELLED", "WITHDRAWN"}, "审批草稿": {"DRAFT"}}[filter]; len(statuses) > 0 {
			q = q.Where("i.status IN ?", statuses)
		}
	case "query-task":
		switch filter {
		case "未打开":
			q = q.Where("t.state='PENDING' AND t.task_type='CC' AND NOT t.is_read")
		case "处理中":
			q = q.Where("t.state='PENDING' AND (t.task_type='APPROVE' OR t.is_read)")
		case "已完成":
			q = q.Where("t.state='DONE'")
		case "被取消":
			q = q.Where("t.state='CANCELLED'")
		}
	}
	if c.Query("overdueOnly") == "true" || (mode == "todo" && filter == "已超时") {
		q = q.Where("i.status='RUNNING' AND i.sla_deadline<now()")
	}
	sortColumns := map[string]string{"amount": "i.amount", "summaryAmount": "i.amount", "dueDate": "i.sla_deadline", "docNo": "i.instance_no", "title": "i.title", "initiator": "i.initiator_name", "templateName": "i.template_name", "receivedAt": "t.created_at", "createdAt": "t.created_at", "handledAt": "t.acted_at"}
	if mode == "mine" || mode == "query-instance" {
		sortColumns["createdAt"], sortColumns["receivedAt"], sortColumns["handledAt"] = "i.created_at", "i.created_at", "i.updated_at"
	}
	if col := sortColumns[c.Query("sortBy")]; col != "" {
		dir := " DESC"
		if c.Query("sortDir") == "asc" {
			dir = " ASC"
		}
		order = col + dir + " NULLS LAST," + order
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		finish(c, nil, err)
		return
	}
	var items []item
	fields += `,i.instance_no,i.template_code,i.template_name,COALESCE(w.category,'') AS category,i.title,i.initiator_id,i.initiator_name,
  i.dept_name,i.status,i.amount,i.sla_deadline,(i.status='RUNNING' AND i.sla_deadline<now()) AS is_overdue,
  COALESCE(i.form_data->>'customerName','') AS customer_name`
	if err := q.Select(fields).Order(order).Offset((page - 1) * size).Limit(size).Scan(&items).Error; err != nil {
		finish(c, nil, err)
		return
	}
	if items == nil {
		items = []item{}
	}
	if !m.canViewCost(c) {
		for j := range items {
			if items[j].TemplateCode == "wf_purchase_contract" {
				items[j].Amount = nil
			}
		}
	}
	todo, unread, err := InboxCounts(db, u)
	if err != nil {
		finish(c, nil, err)
		return
	}
	response.OKPage(c, gin.H{"items": items, "todoCount": todo, "unreadCount": unread}, page, size, total)
}

// InboxCounts applies the same active delegation checks to the portal and workflow inbox.
func InboxCounts(db *gorm.DB, u *shared.AuthUser) (int64, int64, error) {
	aliases := userAliases(u)
	var counts struct{ Todo, Unread int64 }
	err := db.Table(inboxJoin).Where("t.state='PENDING'").Where(canHandle, aliases, aliases).
		Select("count(*) FILTER (WHERE t.task_type='APPROVE') AS todo,count(*) FILTER (WHERE t.task_type='CC' AND NOT t.is_read) AS unread").Scan(&counts).Error
	return counts.Todo, counts.Unread, err
}

func (m *Module) delegations(c *gin.Context) {
	u := shared.CurrentUser(c)
	aliases := userAliases(u)
	q := m.db(c).Where("active")
	if !u.IsAdmin {
		q = q.Where("delegator_id IN ? OR delegatee_id IN ?", aliases, aliases)
	}
	rows := make([]Delegation, 0)
	err := q.Order("created_at DESC").Find(&rows).Error
	finish(c, rows, err)
}
func (m *Module) delegate(c *gin.Context) {
	var r struct {
		IdempotencyKey string   `json:"idempotencyKey"`
		Delegatee      string   `json:"delegatee"`
		Type           string   `json:"type"`
		TemplateCodes  []string `json:"templateCodes"`
		DelegateeID    string   `json:"delegateeId"`
		DelegateeName  string   `json:"delegateeName"`
		DelegationType string   `json:"delegationType"`
		ScopeTemplates []string `json:"scopeTemplates"`
		StartDate      string   `json:"startDate"`
		EndDate        string   `json:"endDate"`
	}
	if c.ShouldBindJSON(&r) != nil {
		finish(c, nil, errInvalid)
		return
	}
	if r.DelegateeName == "" {
		r.DelegateeName = r.Delegatee
	}
	if r.DelegationType == "" {
		r.DelegationType = r.Type
	}
	if r.ScopeTemplates == nil {
		r.ScopeTemplates = r.TemplateCodes
	}
	from, e1 := time.Parse(time.DateOnly, r.StartDate)
	to, e2 := time.Parse(time.DateOnly, r.EndDate)
	if e1 != nil || e2 != nil {
		finish(c, nil, errInvalid)
		return
	}
	u := shared.CurrentUser(c)
	d := Delegation{DelegatorID: authCanonicalID(u), DelegatorName: u.Name, DelegateeID: canonicalUserID(r.DelegateeID), DelegateeName: r.DelegateeName,
		DelegationType: r.DelegationType, ScopeTemplates: r.ScopeTemplates, StartDate: from, EndDate: to}
	if d.DelegationType == "" {
		d.DelegationType = "ALL"
		if len(d.ScopeTemplates) > 0 {
			d.DelegationType = "TEMPLATE"
		}
	}
	if (d.DelegationType == "TEMPLATE" || d.DelegationType == "指定模板委托") && len(d.ScopeTemplates) == 0 {
		finish(c, nil, errInvalid)
		return
	}
	d.ID = c.Param("id")
	if key := c.GetHeader("Idempotency-Key"); key != "" {
		r.IdempotencyKey = key
	}
	err := saveDelegation(m.db(c), &d, r.IdempotencyKey)
	finish(c, d, err)
}
func (m *Module) revoke(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		id = c.Query("id")
	}
	u := shared.CurrentUser(c)
	q := m.db(c).Model(&Delegation{}).Where("id=?", id)
	if !u.IsAdmin {
		q = q.Where("delegator_id IN ?", userAliases(u))
	}
	result := q.Update("active", false)
	if result.Error == nil && result.RowsAffected == 0 {
		finish(c, nil, gorm.ErrRecordNotFound)
		return
	}
	finish(c, gin.H{"id": id}, result.Error)
}
