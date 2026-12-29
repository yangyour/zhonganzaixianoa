package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

var (
	errForbidden  = errors.New("无权处理此任务")
	errConflict   = errors.New("任务已变更，请刷新")
	errInvalid    = errors.New("请检查流程参数")
	errCycle      = errors.New("不能循环委托")
	amountPattern = regexp.MustCompile(`^-?(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$`)
)

type Service struct{ deps *shared.Deps }

func bareUserID(raw string) string {
	return strings.TrimPrefix(strings.TrimSpace(raw), "user:")
}

func canonicalUserID(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "user:") {
		return s
	}
	return "user:" + s
}

func authCanonicalID(u *shared.AuthUser) string {
	if u == nil {
		return ""
	}
	if id := strings.TrimSpace(u.ID); id != "" {
		return canonicalUserID(id)
	}
	return canonicalUserID(u.Username)
}

func sameUserID(a, b string) bool {
	ba, bb := bareUserID(a), bareUserID(b)
	return ba != "" && ba == bb
}

func idAliases(raw string) []string {
	b := bareUserID(raw)
	if b == "" {
		return nil
	}
	return []string{"user:" + b, b}
}

func userAliases(u *shared.AuthUser) []string {
	if u == nil {
		return nil
	}
	seen := make(map[string]struct{}, 4)
	out := make([]string, 0, 4)
	add := func(v string) {
		v = strings.TrimSpace(v)
		if v == "" {
			return
		}
		if _, ok := seen[v]; !ok {
			seen[v] = struct{}{}
			out = append(out, v)
		}
	}
	for _, src := range []string{u.ID, u.Username} {
		for _, a := range idAliases(src) {
			add(a)
		}
	}
	return out
}

func (s *Service) start(ctx context.Context, u *shared.AuthUser, r StartRequest) (*Instance, error) {
	i, err := StartInTx(s.deps.DB.WithContext(ctx), s.deps, u, r)
	if err == nil {
		s.publish(i.ID)
	}
	return i, err
}

// StartInTx joins the caller's transaction so a business document cannot be
// committed without its initial task and approval history.
func StartInTx(db *gorm.DB, deps *shared.Deps, u *shared.AuthUser, r StartRequest) (*Instance, error) {
	if len(r.FormData) == 0 {
		r.FormData = []byte("{}")
	}
	var input routeInput
	if err := json.Unmarshal(r.FormData, &input); err != nil {
		return nil, errInvalid
	}
	if r.Amount == "" {
		r.Amount = input.Amount
		if r.Amount == "" {
			r.Amount = "0"
		}
	}
	input.Amount = r.Amount
	if len(r.IdempotencyKey) > 256 || !amountPattern.MatchString(r.Amount.String()) || strings.TrimSpace(r.Title) == "" || r.FormData[0] != '{' {
		return nil, errInvalid
	}
	uid := authCanonicalID(u)
	var i Instance
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := checkLinkedProject(tx, deps, u, &r); err != nil {
			return err
		}
		if r.IdempotencyKey != "" {
			// Serialize retries before looking up the immutable start log.
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "zhonganoa:wf:start:"+uid+":"+r.IdempotencyKey).Error; err != nil {
				return err
			}
			var previous string
			if err := tx.Model(&ApprovalLog{}).Select("instance_id").Where("actor_id=? AND action='start' AND idempotency_key=?", uid, r.IdempotencyKey).Limit(1).Scan(&previous).Error; err != nil {
				return err
			}
			if previous != "" {
				err := tx.Where("id=? AND template_code=? AND title=? AND amount=? AND related_biz_type=? AND related_biz_id=? AND form_data=?::jsonb", previous, r.TemplateCode, r.Title, r.Amount, r.RelatedBizType, r.RelatedBizID, string(r.FormData)).Take(&i).Error
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errConflict
				}
				return err
			}
		}
		var t Template
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Take(&t, "code = ?", r.TemplateCode).Error; err != nil {
			return err
		}
		if (t.Version > 0 && !t.Enabled) || t.Hidden || (t.FeatureKey != "" && deps.Features != nil && !deps.Features.IsEnabled(tx.Statement.Context, t.FeatureKey)) {
			return errForbidden
		}
		if err := bindDocument(tx, u, &r); err != nil {
			return err
		}
		// 已绑定的销售合同以锁定后的记录为准，不能由发起表单自行跳过风控。
		if r.RelatedBizType == "salesContract" && tx.Migrator().HasColumn("com_sales_contracts", "overall_discount_pct") {
			var pct string
			var abnormal bool
			if err := tx.Table("com_sales_contracts").Select("round(overall_discount_pct,2)::text,is_abnormal").Where("id=?", r.RelatedBizID).Row().Scan(&pct, &abnormal); err != nil {
				return err
			}
			input.DiscountBelowPct = json.Number(pct)
			input.IsAbnormal, _ = json.Marshal(abnormal)
		}
		nodes, err := prepareRoute(t, Person{uid, u.Name}, input)
		if err != nil {
			return err
		}
		hours, err := templateHours(tx, t.SLAHours)
		if err != nil {
			return err
		}
		// 只有配置节点时限的流程按节点重新计时，存量模板保持原整单时限。
		if slices.ContainsFunc(nodes, func(n Node) bool { return n.Type == "APPROVE" && n.SLAHours > 0 }) {
			for j, n := range nodes {
				if n.Type == "APPROVE" && n.SLAHours <= 0 {
					nodes[j].SLAHours = hours
				}
			}
		}
		now := time.Now()
		i = Instance{OrgMode: shared.ContextOrgMode(tx.Statement.Context), ID: uuid.NewString(), InstanceNo: "WF-" + now.Format("20060102") + "-" + uuid.NewString()[:12],
			TemplateCode: t.Code, TemplateName: t.Name, Title: r.Title, InitiatorID: uid, InitiatorName: u.Name, DeptName: u.Department,
			Status: "RUNNING", CurrentNodeIndex: 2, Nodes: nodes, FormData: r.FormData, Amount: r.Amount, RelatedBizType: r.RelatedBizType,
			RelatedBizID: r.RelatedBizID, SLADeadline: now.Add(time.Duration(hours) * time.Hour), Version: 1}
		if err := tx.Create(&i).Error; err != nil {
			return err
		}
		if i.RelatedBizType == "projectLoan" {
			// 即使管理员配置的条件全部跳过，终审回写也必须匹配当前实例。
			linked := tx.Table("com_project_loans").Where("id=? AND workflow_id='' AND approval_status='审批中'", i.RelatedBizID).Update("workflow_id", i.ID)
			if linked.Error != nil {
				return linked.Error
			}
			if linked.RowsAffected != 1 {
				return errConflict
			}
		}
		if i.RelatedBizType == "delivery" {
			if err := startDeliveryApproval(tx, deps, u, &i); err != nil {
				return err
			}
		}
		if err := tx.Create(&ApprovalLog{InstanceID: i.ID, NodeIndex: 1, ActorID: uid, ActorName: u.Name, Action: "start", IdempotencyKey: r.IdempotencyKey}).Error; err != nil {
			return err
		}
		if t.AllowSelfSelectCC && len(input.CCUserIDs) > 0 {
			people, err := peopleByID(tx, input.CCUserIDs)
			if err != nil {
				return err
			}
			for _, p := range people {
				cc := Task{ID: uuid.NewString(), InstanceID: i.ID, NodeIndex: 1, NodeName: "发起抄送", AssigneeID: p.ID, AssigneeName: p.Name, TaskType: "CC", State: "PENDING", Result: "待处理", Version: 1}
				if err := tx.Create(&cc).Error; err != nil {
					return err
				}
			}
		}
		deadline := i.SLADeadline
		if err := dispatch(tx, &i); err != nil {
			return err
		}
		if i.CurrentNodeIndex != 2 || !deadline.Equal(i.SLADeadline) {
			if err := tx.Model(&i).Updates(map[string]any{"current_node_index": i.CurrentNodeIndex, "status": i.Status, "sla_deadline": i.SLADeadline}).Error; err != nil {
				return err
			}
		}
		if i.Status == "APPROVED" {
			s := Service{deps: deps}
			if err := s.finishDocument(tx, &i); err != nil {
				return err
			}
			return s.record(tx, &i)
		}
		return nil
	})
	return &i, err
}

const activeRule = `active AND CURRENT_DATE BETWEEN start_date AND end_date AND
 (scope_templates='[]'::jsonb OR jsonb_exists(scope_templates, ?))`

// 自动派发仅改变收件人。原处理人保留办理权，受托人每次访问时重新核验日期和范围。
// 兼容历史裸用户名（如 admin）与规范用户 ID（如 user:admin）。
const ownerSQL = `COALESCE(NULLIF(t.delegated_from,''), t.assignee_id)`
const ownerBareSQL = `regexp_replace(` + ownerSQL + `, '^user:', '')`
const canHandle = `(` + ownerSQL + ` IN ? OR (t.task_type='APPROVE' AND EXISTS (
 SELECT 1 FROM wf_delegations d WHERE regexp_replace(d.delegator_id, '^user:', '')=` + ownerBareSQL + ` AND d.delegatee_id IN ?
 AND d.active AND CURRENT_DATE BETWEEN d.start_date AND d.end_date
 AND (d.scope_templates='[]'::jsonb OR jsonb_exists(d.scope_templates,i.template_code)))))`

func delegatedPerson(tx *gorm.DB, code string, p Person) (Person, string, error) {
	var d Delegation
	q := tx.Where("delegator_id IN ?", idAliases(p.ID)).Where(activeRule, code).Order("created_at DESC,id").Limit(1).Find(&d)
	if q.Error != nil {
		return Person{}, "", q.Error
	}
	if q.RowsAffected == 0 {
		return p, "", nil
	}
	return Person{canonicalUserID(d.DelegateeID), d.DelegateeName}, canonicalUserID(p.ID), nil
}

func assignTo(tx *gorm.DB, i *Instance, p Person, source *Task, actor string) error {
	n := i.Nodes[i.CurrentNodeIndex]
	assigneeID := canonicalUserID(p.ID)
	t := Task{ID: uuid.NewString(), InstanceID: i.ID, NodeIndex: i.CurrentNodeIndex, NodeName: n.Label,
		AssigneeID: assigneeID, AssigneeName: p.Name, TaskType: n.Type, State: "PENDING", Result: "待处理", Version: 1}
	if n.Type == "APPROVE" {
		actual, from, err := delegatedPerson(tx, i.TemplateCode, Person{assigneeID, p.Name})
		if err != nil {
			return err
		}
		t.AssigneeID, t.AssigneeName, t.DelegatedFrom = actual.ID, actual.Name, from
	}
	if source != nil {
		aliases := idAliases(assigneeID)
		if t.DelegatedFrom != "" {
			aliases = append(aliases, idAliases(t.AssigneeID)...)
		}
		for _, id := range []string{source.AssigneeID, source.DelegatedFrom, actor} {
			if slices.Contains(aliases, id) {
				return errInvalid
			}
		}
		var pending int64
		if err := tx.Model(&Task{}).Where("instance_id=? AND node_index=? AND state='PENDING' AND task_type='APPROVE' AND (assignee_id IN ? OR delegated_from IN ?)", i.ID, t.NodeIndex, aliases, aliases).Count(&pending).Error; err != nil {
			return err
		}
		if pending > 0 {
			return errConflict
		}
	}
	return tx.Create(&t).Error
}

// 会签节点同时派发，传阅不阻塞下一审批节点。
func dispatch(tx *gorm.DB, i *Instance) error {
	for ; i.CurrentNodeIndex < len(i.Nodes); i.CurrentNodeIndex++ {
		n := i.Nodes[i.CurrentNodeIndex]
		if n.Status == "skipped" {
			continue
		}
		if n.Type == "APPROVE" && n.SLAHours > 0 {
			i.SLADeadline = time.Now().Add(time.Duration(n.SLAHours) * time.Hour)
		}
		if n.Type == "END" {
			next, err := TransitionInstance(i.Status, "approve")
			if err != nil {
				return errConflict
			}
			i.Status = next
			return nil
		}
		input := routeInput{InitiatorID: i.InitiatorID, OrgMode: i.OrgMode}
		if n.AssigneeType == "INITIATOR_SELECT" {
			var form struct {
				SelectedApprovers json.RawMessage `json:"selectedApprovers"`
			}
			if err := json.Unmarshal(i.FormData, &form); err != nil {
				return err
			}
			input.SelectedApprovers = form.SelectedApprovers
		}
		people, err := resolvePeople(tx, n, i.CurrentNodeIndex, input)
		if err != nil {
			return err
		}
		i.Nodes[i.CurrentNodeIndex].Assignees = people
		for _, p := range people {
			if err := assignTo(tx, i, p, nil, ""); err != nil {
				return err
			}
		}
		if n.Type == "APPROVE" {
			return nil
		}
	}
	return errInvalid
}

var releaseLock = redis.NewScript(`if redis.call('get', KEYS[1]) == ARGV[1] then
 return redis.call('del', KEYS[1]) end return 0`)

func (s *Service) lock(ctx context.Context, id string) (func(), error) {
	d := s.deps
	noop := func() {}
	if d.Redis == nil || d.Cfg == nil {
		return noop, nil
	}
	key, token := d.RedisKey("wf_lock:"+id), uuid.NewString()
	ok, err := d.Redis.SetNX(ctx, key, token, 15*time.Second).Result()
	// PostgreSQL 实例行锁和任务版本检查始终执行。
	if err != nil {
		return noop, nil
	}
	if !ok {
		return noop, errConflict
	}
	return func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		releaseLock.Run(ctx, d.Redis, []string{key}, token)
	}, nil
}

func (s *Service) act(ctx context.Context, u *shared.AuthUser, ids []string, r ActionRequest, key string) error {
	if len(ids) == 0 || len(ids) > 100 || len(key) > 256 {
		return errInvalid
	}
	switch r.Action {
	case "approve", "reject", "withdraw", "urge", "read", "force_complete":
		if r.TargetID != "" || r.TargetName != "" {
			return errInvalid
		}
	case "transfer", "add_sign", "forward_read":
		p, err := recipient(s.deps.DB.WithContext(ctx), r.TargetID, r.TargetName)
		if err != nil {
			return err
		}
		r.TargetID, r.TargetName = p.ID, p.Name
	default:
		return errInvalid
	}
	if r.RejectNodeName != "" {
		if r.Action != "reject" || strings.TrimSpace(r.RejectNodeName) == "" {
			return errInvalid
		}
		// Store the destination in the existing log and include it in replay checks.
		r.TargetName = strings.TrimSpace(r.RejectNodeName)
	}
	// 按实例顺序加行锁，两个交叉批次不会以相反次序等待。
	db := s.deps.DB.WithContext(ctx)
	aliases := userAliases(u)
	if r.Action == "forward_read" {
		return s.forwardRead(ctx, u, ids[0], r, key)
	}
	var tasks []struct {
		ID, InstanceID string
		Allowed        bool
	}
	allowExpr := canHandle
	allowArgs := []any{aliases, aliases}
	if r.Action == "urge" || r.Action == "withdraw" {
		allowExpr = "(" + canHandle + " OR i.initiator_id IN ?)"
		allowArgs = append(allowArgs, aliases)
	}
	// 锁前过滤无权请求，事务内再核验委托是否仍生效。
	q := db.Table(inboxJoin).Where("t.id IN ?", ids).Order("t.instance_id,t.id")
	if u.IsAdmin {
		q = q.Select("t.id,t.instance_id,true AS allowed")
	} else {
		q = q.Select("t.id,t.instance_id,"+allowExpr+" AS allowed", allowArgs...)
	}
	if err := q.Scan(&tasks).Error; err != nil {
		return err
	}
	// 兼容从“我的流程/实例查询”传入 instanceId 执行催办、撤回或终审放行。
	if len(tasks) == 0 && len(ids) == 1 && (r.Action == "urge" || r.Action == "withdraw" || r.Action == "force_complete") {
		return s.actOnInstance(db, u, ids[0], r, key)
	}
	if len(tasks) != len(ids) {
		return gorm.ErrRecordNotFound
	}
	for _, t := range tasks {
		if !t.Allowed {
			return errForbidden
		}
	}
	for _, t := range tasks {
		unlock, err := s.lock(ctx, t.ID)
		if err != nil && key == "" {
			return err
		}
		// 带幂等键的竞争请求进入数据库等待首笔提交，再核对原始动作。
		if err == nil {
			defer unlock()
		}
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		for _, t := range tasks {
			if err := s.apply(tx, u, t.InstanceID, t.ID, r, key); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil {
		var last string
		for _, t := range tasks {
			if t.InstanceID != last {
				s.publish(t.InstanceID)
				last = t.InstanceID
			}
		}
	}
	return err
}

// 先锁住实例再选待办。同键重试找回原任务，避免撤回后返回不存在或把催办发到下一节点。
func (s *Service) actOnInstance(db *gorm.DB, u *shared.AuthUser, id string, r ActionRequest, key string) error {
	err := db.Transaction(func(tx *gorm.DB) error {
		var i Instance
		if err := visible(tx.Table("wf_instances AS i"), u).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&i, "i.id=?", id).Error; err != nil {
			return err
		}
		var taskID string
		if key != "" {
			if err := tx.Model(&ApprovalLog{}).Select("task_id").Where("instance_id=? AND actor_id=? AND idempotency_key=? AND action IN ('urge','withdraw','force_complete')", id, authCanonicalID(u), key).Order("id").Limit(1).Scan(&taskID).Error; err != nil {
				return err
			}
		}
		if taskID == "" {
			if r.Version != 0 && r.Version != i.Version {
				return errConflict
			}
			var t Task
			if err := tx.Where("instance_id=? AND state='PENDING' AND task_type='APPROVE'", id).Order("created_at,id").Take(&t).Error; err != nil {
				return err
			}
			taskID = t.ID
		}
		r.Version = 0 // 实例版本已经检查，待办版本由 apply 在锁内读取。
		return s.apply(tx, u, id, taskID, r, key)
	})
	if err == nil {
		s.publish(id)
	}
	return err
}

func (s *Service) forwardRead(ctx context.Context, u *shared.AuthUser, targetRef string, r ActionRequest, key string) error {
	db := s.deps.DB.WithContext(ctx)
	var i Instance
	q := visible(db.Table("wf_instances AS i"), u)
	if err := q.Where("i.id=? OR i.id=(SELECT t.instance_id FROM wf_tasks t WHERE t.id=? LIMIT 1)", targetRef, targetRef).Take(&i).Error; err != nil {
		return err
	}
	uid := authCanonicalID(u)
	err := db.Transaction(func(tx *gorm.DB) error {
		if key != "" {
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&i, "id=?", i.ID).Error; err != nil {
				return err
			}
			var previous ApprovalLog
			q := tx.Where("instance_id=? AND actor_id=? AND action='forward_read' AND idempotency_key=?", i.ID, uid, key).Limit(1).Find(&previous)
			if q.Error != nil {
				return q.Error
			}
			if q.RowsAffected > 0 {
				if previous.TargetID != r.TargetID || previous.Comment != r.Comment {
					return errConflict
				}
				return nil
			}
		}
		nodeName := "二次传阅"
		if i.CurrentNodeIndex >= 0 && i.CurrentNodeIndex < len(i.Nodes) {
			nodeName = i.Nodes[i.CurrentNodeIndex].Label
		}
		cc := Task{
			ID:           uuid.NewString(),
			InstanceID:   i.ID,
			NodeIndex:    i.CurrentNodeIndex,
			NodeName:     nodeName,
			AssigneeID:   canonicalUserID(r.TargetID),
			AssigneeName: r.TargetName,
			TaskType:     "CC",
			State:        "PENDING",
			Result:       "待处理",
			Version:      1,
		}
		if err := tx.Create(&cc).Error; err != nil {
			return err
		}
		return tx.Create(&ApprovalLog{
			InstanceID:     i.ID,
			TaskID:         &cc.ID,
			NodeIndex:      i.CurrentNodeIndex,
			ActorID:        uid,
			ActorName:      u.Name,
			Action:         "forward_read",
			Comment:        r.Comment,
			TargetID:       cc.AssigneeID,
			TargetName:     cc.AssigneeName,
			IdempotencyKey: key,
		}).Error
	})
	if err == nil {
		s.publish(i.ID)
	}
	return err
}

func (s *Service) apply(tx *gorm.DB, u *shared.AuthUser, instanceID, id string, r ActionRequest, key string) error {
	var i Instance
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&i, "id=?", instanceID).Error; err != nil {
		return err
	}
	var t Task
	if err := tx.Take(&t, "id=? AND instance_id=?", id, i.ID).Error; err != nil {
		return err
	}
	aliases := userAliases(u)
	uid := authCanonicalID(u)
	if !u.IsAdmin {
		if r.Action == "force_complete" || (r.Action == "withdraw" && !slices.Contains(aliases, i.InitiatorID)) {
			return errForbidden
		}
		var allowed bool
		var err error
		if r.Action == "urge" || r.Action == "withdraw" {
			err = tx.Raw("SELECT ("+canHandle+" OR i.initiator_id IN ?) FROM wf_tasks t JOIN wf_instances i ON i.id=t.instance_id WHERE t.id=?", aliases, aliases, aliases, id).Scan(&allowed).Error
		} else {
			err = tx.Raw("SELECT "+canHandle+" FROM wf_tasks t JOIN wf_instances i ON i.id=t.instance_id WHERE t.id=?", aliases, aliases, id).Scan(&allowed).Error
		}
		if err != nil {
			return err
		}
		if !allowed {
			return errForbidden
		}
	}
	if key != "" {
		var prev ApprovalLog
		q := tx.Where("task_id=? AND idempotency_key=?", id, key).Limit(1).Find(&prev)
		if q.Error != nil {
			return q.Error
		}
		if q.RowsAffected > 0 {
			sameTarget := (prev.TargetID == "" && r.TargetID == "") || sameUserID(prev.TargetID, r.TargetID)
			if !sameUserID(prev.ActorID, uid) || prev.Action != r.Action || prev.Comment != r.Comment || !sameTarget || prev.TargetName != r.TargetName {
				return errConflict
			}
			return nil
		}
	}
	if t.State != "PENDING" || (r.Version != 0 && r.Version != t.Version) {
		return errConflict
	}
	if (t.TaskType == "CC") != (r.Action == "read") {
		return errInvalid
	}
	if r.Action != "read" && (i.Status != "RUNNING" || t.NodeIndex != i.CurrentNodeIndex) {
		return errConflict
	}

	var backTo int
	if r.RejectNodeName != "" {
		var err error
		backTo, err = previousApproval(tx, &i, r.TargetName)
		if err != nil {
			return err
		}
	}

	changes := map[string]any{"version": t.Version + 1}
	switch r.Action {
	case "urge", "add_sign":
	default:
		event := r.Action
		if event == "withdraw" {
			event = "cancel"
		}
		if event == "force_complete" {
			event = "approve"
		}
		next, err := TransitionTask(t.State, event)
		if err != nil {
			return errConflict
		}
		changes["state"] = "DONE"
		if next == "CANCELLED" {
			changes["state"] = "CANCELLED"
		}
		changes["result"] = taskResults[next]
		changes["comment"] = r.Comment
		changes["acted_at"] = time.Now()
		changes["is_read"] = next == "READ"
		changes["idempotency_key"] = key
	}
	q := tx.Model(&Task{}).Where("id=? AND version=? AND state='PENDING'", id, t.Version).Updates(changes)
	if q.Error != nil {
		return q.Error
	}
	if q.RowsAffected != 1 {
		return errConflict
	}
	log := ApprovalLog{InstanceID: i.ID, TaskID: &id, NodeIndex: t.NodeIndex, ActorID: uid, ActorName: u.Name, Action: r.Action,
		Comment: r.Comment, TargetID: r.TargetID, TargetName: r.TargetName, IdempotencyKey: key}
	if err := tx.Create(&log).Error; err != nil {
		return err
	}

	switch r.Action {
	case "transfer", "add_sign":
		// 受托人也可能是当前办理人或另一名会签人，按实际路由结果查重。
		return assignTo(tx, &i, Person{canonicalUserID(r.TargetID), r.TargetName}, &t, uid)
	case "read":
		return nil
	case "urge":
		return nil
	case "reject", "withdraw":
		cancelled, err := TransitionTask("PENDING", "cancel")
		if err != nil {
			return err
		}
		// Rewind only the affected portion. Earlier CC receipts stay valid.
		if err := tx.Model(&Task{}).Where("instance_id=? AND state='PENDING' AND node_index>=?", i.ID, backTo).Updates(map[string]any{
			"state": cancelled, "version": gorm.Expr("version+1"), "acted_at": time.Now()}).Error; err != nil {
			return err
		}
		if backTo != 0 {
			i.CurrentNodeIndex = backTo
			if err := dispatch(tx, &i); err != nil {
				return err
			}
		} else {
			next, err := TransitionInstance(i.Status, r.Action)
			if err != nil {
				return errConflict
			}
			i.Status = next
		}
	case "force_complete":
		next, err := TransitionInstance(i.Status, "approve")
		if err != nil {
			return errConflict
		}
		if err := tx.Model(&Task{}).Where("instance_id=? AND state='PENDING' AND task_type='APPROVE'", i.ID).Updates(map[string]any{
			"state": "DONE", "result": "同意", "version": gorm.Expr("version+1"), "acted_at": time.Now()}).Error; err != nil {
			return err
		}
		i.Status = next
		i.CurrentNodeIndex = len(i.Nodes) - 1
	case "approve":
		peers := tx.Model(&Task{}).Where("instance_id=? AND node_index=? AND task_type='APPROVE' AND state='PENDING'", i.ID, t.NodeIndex)
		if i.Nodes[t.NodeIndex].SignMode == "OR" {
			if err := peers.Updates(map[string]any{"state": "CANCELLED", "version": gorm.Expr("version+1"), "acted_at": time.Now()}).Error; err != nil {
				return err
			}
		} else {
			var pending int64
			if err := peers.Count(&pending).Error; err != nil {
				return err
			}
			if pending != 0 {
				return nil
			}
		}
		i.CurrentNodeIndex++
		if err := dispatch(tx, &i); err != nil {
			return err
		}
	}
	q = tx.Model(&Instance{}).Where("id=? AND version=? AND status='RUNNING'", i.ID, i.Version).Updates(map[string]any{
		"current_node_index": i.CurrentNodeIndex, "status": i.Status, "sla_deadline": i.SLADeadline, "version": i.Version + 1})
	if q.Error != nil {
		return q.Error
	}
	if q.RowsAffected != 1 {
		return errConflict
	}
	if backTo != 0 {
		return nil
	}
	if err := s.finishDocument(tx, &i); err != nil {
		return err
	}
	if i.Status == "APPROVED" {
		return s.record(tx, &i)
	}
	return nil
}

// 递归时收窄有效日期与模板交集，互不重叠的委托不会形成环。
func createsCycle(edges []Delegation, d Delegation) bool {
	graph := map[string][]Delegation{}
	for _, e := range edges {
		if e.Active {
			from := bareUserID(e.DelegatorID)
			graph[from] = append(graph[from], e)
		}
	}
	targetDelegator := bareUserID(d.DelegatorID)
	path := map[string]bool{}
	var visit func(string, time.Time, time.Time, []string) bool
	visit = func(id string, from, to time.Time, scope []string) bool {
		id = bareUserID(id)
		if id == targetDelegator {
			return true
		}
		if path[id] {
			return false
		}
		path[id] = true
		defer delete(path, id)
		for _, edge := range graph[id] {
			start, end := from, to
			if edge.StartDate.After(start) {
				start = edge.StartDate
			}
			if edge.EndDate.Before(end) {
				end = edge.EndDate
			}
			if start.After(end) {
				continue
			}
			common := scope
			if len(scope) == 0 {
				common = edge.ScopeTemplates
			} else if len(edge.ScopeTemplates) > 0 {
				common = nil
				for _, code := range scope {
					if slices.Contains(edge.ScopeTemplates, code) {
						common = append(common, code)
					}
				}
				if len(common) == 0 {
					continue
				}
			}
			if visit(edge.DelegateeID, start, end, common) {
				return true
			}
		}
		return false
	}
	return visit(d.DelegateeID, d.StartDate, d.EndDate, d.ScopeTemplates)
}

// Resolve against active accounts. The caller cannot forge a recipient's name.
func recipient(db *gorm.DB, id, name string) (Person, error) {
	q := db.Table("sys_users").Select("id,name").Where("status='active'")
	if bareUserID(id) != "" {
		q = q.Where("id IN ? OR username=?", idAliases(id), bareUserID(id))
	} else if strings.TrimSpace(name) != "" {
		q = q.Where("name=?", strings.TrimSpace(name))
	} else {
		return Person{}, errInvalid
	}
	var rows []Person
	if err := q.Limit(2).Find(&rows).Error; err != nil {
		return Person{}, err
	}
	if len(rows) != 1 {
		return Person{}, errInvalid
	}
	rows[0].ID = canonicalUserID(rows[0].ID)
	return rows[0], nil
}

func saveDelegation(db *gorm.DB, d *Delegation, key string) error {
	if len(key) > 256 {
		return errInvalid
	}
	d.DelegatorID = canonicalUserID(d.DelegatorID)
	p, err := recipient(db, d.DelegateeID, d.DelegateeName)
	if err != nil {
		return err
	}
	d.DelegateeID, d.DelegateeName = p.ID, p.Name
	if d.StartDate.After(d.EndDate) || d.DelegatorID == "" {
		return errInvalid
	}
	if d.ScopeTemplates == nil {
		d.ScopeTemplates = []string{}
	}
	request, err := json.Marshal(d)
	if err != nil {
		return err
	}
	creating := d.ID == ""
	if creating {
		d.ID = uuid.NewString()
	}
	d.Active = true
	return db.Transaction(func(tx *gorm.DB) error {
		// 串行校验并插入，避免 A→B 与 B→A 同时通过各自的快照。
		if err := tx.Exec("LOCK TABLE wf_delegations IN SHARE ROW EXCLUSIVE MODE").Error; err != nil {
			return err
		}
		if key != "" {
			var previous struct {
				Matches  bool
				Response string
			}
			q := tx.Raw(`SELECT request=?::jsonb AS matches,response::text FROM wf_delegation_requests WHERE actor_id=? AND request_key=?`, string(request), d.DelegatorID, key).Scan(&previous)
			if q.Error != nil {
				return q.Error
			}
			if q.RowsAffected != 0 {
				if !previous.Matches {
					return errConflict
				}
				return json.Unmarshal([]byte(previous.Response), d)
			}
		}
		if !creating {
			var current Delegation
			if err := tx.Where("id=? AND active AND delegator_id IN ?", d.ID, idAliases(d.DelegatorID)).Take(&current).Error; err != nil {
				return err
			}
			d.CreatedAt = current.CreatedAt
		}
		if len(d.ScopeTemplates) > 0 {
			var matched []Template
			if err := tx.Select("code, name").Where("code IN ? OR name IN ?", d.ScopeTemplates, d.ScopeTemplates).Find(&matched).Error; err != nil {
				return err
			}
			byKey := make(map[string]string, len(matched)*2)
			for _, tpl := range matched {
				byKey[tpl.Code] = tpl.Code
				byKey[tpl.Name] = tpl.Code
			}
			resolved := make([]string, 0, len(d.ScopeTemplates))
			seen := make(map[string]struct{}, len(d.ScopeTemplates))
			for _, raw := range d.ScopeTemplates {
				code, ok := byKey[raw]
				if !ok {
					return errInvalid
				}
				if _, dup := seen[code]; !dup {
					seen[code] = struct{}{}
					resolved = append(resolved, code)
				}
			}
			d.ScopeTemplates = resolved
		}
		var edges []Delegation
		if err := tx.Where("id<>? AND active AND start_date <= ? AND end_date >= ?", d.ID, d.EndDate, d.StartDate).Find(&edges).Error; err != nil {
			return err
		}
		if createsCycle(edges, *d) {
			return errCycle
		}
		if creating {
			err = tx.Create(d).Error
		} else {
			err = tx.Model(d).Select("delegatee_id", "delegatee_name", "start_date", "end_date", "delegation_type", "scope_templates").Updates(d).Error
		}
		if err != nil || key == "" {
			return err
		}
		response, err := json.Marshal(d)
		if err != nil {
			return err
		}
		return tx.Exec("INSERT INTO wf_delegation_requests(actor_id,request_key,request,response) VALUES(?,?,?::jsonb,?::jsonb)", d.DelegatorID, key, string(request), string(response)).Error
	})
}

// 退回发起人沿用终止驳回；只有明确选中的已办审批节点才重新派发。
func previousApproval(tx *gorm.DB, i *Instance, label string) (int, error) {
	if len(i.Nodes) > 1 && i.Nodes[1].Type == "SUBMIT" && (label == i.Nodes[1].Label || label == "提交申请") {
		return 0, nil
	}
	index := -1
	for j, n := range i.Nodes {
		if n.Label != label {
			continue
		}
		if index >= 0 || j < 2 || j >= i.CurrentNodeIndex || n.Type != "APPROVE" || n.Status == "skipped" {
			return 0, errInvalid
		}
		index = j
	}
	if index < 0 {
		return 0, errInvalid
	}
	var approved bool
	if err := tx.Raw(`SELECT EXISTS(SELECT 1 FROM wf_tasks WHERE instance_id=? AND node_index=? AND task_type='APPROVE' AND state='DONE' AND result='同意')`, i.ID, index).Scan(&approved).Error; err != nil {
		return 0, err
	}
	if !approved {
		return 0, errInvalid
	}
	return index, nil
}
