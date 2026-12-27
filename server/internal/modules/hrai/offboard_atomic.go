package hrai

import (
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const unpaidOwner = `coalesce(nullif(collection_owner_id,''),owner_id)=? AND received_amount<total_amount AND status IN ('已签约','已生效','履约中','已完成')`
const ongoingRenewal = `owner_id=? AND merged_into_id='' AND lost_reason='' AND progress<100 AND stage NOT IN ('已签约','已合并','已弃续')`

type handoverTotals struct {
	CustomerCount        int64   `json:"customerCount"`
	ProjectCount         int64   `json:"projectCount"`
	UnpaidContractCount  int64   `json:"unpaidContractCount"`
	UnpaidContractAmount float64 `json:"unpaidContractAmount"`
	RenewalCount         int64   `json:"renewalCount"`
	PendingTaskCount     int64   `json:"pendingTaskCount"`
	ChannelCount         int64   `json:"channelCount"`
	WecomGroupCount      int64   `json:"wecomGroupCount"`
}

func workflowIDs(id string) []string {
	bare := strings.TrimPrefix(id, "user:")
	return []string{bare, "user:" + bare}
}
func handoverCounts(db *gorm.DB, id string) (handoverTotals, error) {
	var totals handoverTotals
	q := db.Raw(`SELECT
 (SELECT count(*) FROM crm_customers WHERE owner_id=?) AS customer_count,
 (SELECT count(*) FROM sal_projects WHERE owner_id=? AND `+activeProjects+`) AS project_count,
 count(*) AS unpaid_contract_count,coalesce(sum(total_amount-received_amount),0) AS unpaid_contract_amount,
 (SELECT count(*) FROM op_renewal_projects WHERE `+ongoingRenewal+`) AS renewal_count,
 (SELECT count(*) FROM wf_tasks WHERE (assignee_id IN ? OR delegated_from IN ?) AND state='PENDING') AS pending_task_count,
 (SELECT count(*) FROM chn_partners WHERE owner_id=?) AS channel_count,
 (SELECT count(*) FROM srv_wecom_group_bindings WHERE default_assignee_id=?) AS wecom_group_count
 FROM com_sales_contracts WHERE `+unpaidOwner, id, id, id, workflowIDs(id), workflowIDs(id), id, id, id).Scan(&totals)
	return totals, q.Error
}
func (t handoverTotals) covered(scopes []string) bool {
	counts := map[string]int64{"customers": t.CustomerCount, "projects": t.ProjectCount, "contracts": t.UnpaidContractCount, "renewals": t.RenewalCount, "tasks": t.PendingTaskCount, "channels": t.ChannelCount, "wecom_groups": t.WecomGroupCount}
	for _, key := range scopes {
		if _, ok := counts[key]; !ok {
			return false
		}
	}
	for k, n := range counts {
		if n > 0 && !slices.Contains(scopes, k) {
			return false
		}
	}
	return true
}
func (m module) handoverPreview(c *gin.Context) {
	db, id := m.db(c), c.Param("id")
	var emp struct{ ID string }
	if e := db.Table("hr_employee_archives").Select("id").Where("id=? AND status='active'", id).Take(&emp).Error; e != nil {
		result(c, nil, e)
		return
	}
	totals, e := handoverCounts(db, id)
	result(c, totals, e)
}

var errIncomplete = errors.New("请勾选全部仍有待交接记录的项目")

func (m module) offboardAtomic(c *gin.Context) {
	var in struct {
		SuccessorID, TaskSuccessorID, Reason string
		SyncScopes                           []string
	}
	id, actor := c.Param("id"), shared.CurrentUser(c)
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Reason) == "" || actor.ID == id || in.SuccessorID == id || in.TaskSuccessorID == id {
		result(c, nil, errInvalid)
		return
	}
	if in.TaskSuccessorID == "" {
		in.TaskSuccessorID = in.SuccessorID
	}
	batch := uuid.NewString()
	data := gin.H{"employeeId": id, "successorId": in.SuccessorID, "taskSuccessorId": in.TaskSuccessorID, "syncScopes": in.SyncScopes, "handoverId": batch, "transferredAt": time.Now().UTC(), "summary": "已完成离职交接"}
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if e := lockActiveArchive(tx, id); e != nil {
			return e
		}
		var staff []successor
		if e := tx.Table("sys_users").Select("id,name,dept_id,dept_name").Where("id IN ? AND status='active'", []string{id, in.SuccessorID, in.TaskSuccessorID}).Order("id").Clauses(clause.Locking{Strength: "UPDATE"}).Find(&staff).Error; e != nil {
			return e
		}
		people := map[string]successor{}
		for _, s := range staff {
			people[s.ID] = s
		}
		next, task := people[in.SuccessorID], people[in.TaskSuccessorID]
		if next.ID != in.SuccessorID || task.ID != in.TaskSuccessorID || people[id].ID == "" {
			return errInvalid
		}
		totals, e := handoverCounts(tx, id)
		if e != nil {
			return e
		}
		if !totals.covered(in.SyncScopes) || next.ID == "" && !totals.covered(nil) {
			return errIncomplete
		}
		data["counts"] = totals
		if e = tx.Exec(`INSERT INTO crm_customer_transfer_logs(customer_id,from_owner_id,to_owner_id,operator_id,reason,batch_id,synced_project_count,synced_contract_count,synced_renewal_count,synced_wecom_count)
 SELECT c.id,c.owner_id,?,?,?,?,
 (SELECT count(*) FROM sal_projects WHERE customer_id=c.id AND owner_id=? AND `+activeProjects+`),
 (SELECT count(*) FROM com_sales_contracts WHERE customer_id=c.id AND `+unpaidOwner+`),
 (SELECT count(*) FROM op_renewal_projects WHERE customer_id=c.id AND `+ongoingRenewal+`),
 (SELECT count(*) FROM srv_wecom_group_bindings WHERE customer_id=c.id AND default_assignee_id=?)
 FROM crm_customers c WHERE c.owner_id=? ORDER BY c.id FOR UPDATE OF c`, next.ID, actor.ID, in.Reason, batch, id, id, id, id, id).Error; e != nil {
			return e
		}
		if e = tx.Exec("UPDATE crm_customer_claim_requests SET status='superseded' WHERE status='pending' AND customer_id IN (SELECT customer_id FROM crm_customer_transfer_logs WHERE batch_id=?)", batch).Error; e != nil {
			return e
		}

		// 预览数量和实际移交行数必须一致。保留签约人，只把催收责任和可见范围交给接棒人。
		moves := []struct {
			query string
			args  []any
			want  int64
		}{
			{`UPDATE crm_customers SET owner_id=?,owner_name=?,dept_id=?,dept_name=?,updated_at=now(),pre_sales_owner_id=coalesce(nullif(pre_sales_owner_id,?),''),delivery_owner_id=coalesce(nullif(delivery_owner_id,?),'') WHERE owner_id=?`, []any{next.ID, next.Name, next.DeptID, next.DeptName, next.ID, next.ID, id}, totals.CustomerCount},
			{`UPDATE sal_projects SET owner_id=?,owner_name=?,dept_id=?,dept_name=?,updated_at=now() WHERE owner_id=? AND ` + activeProjects, []any{next.ID, next.Name, next.DeptID, next.DeptName, id}, totals.ProjectCount},
			{`UPDATE com_sales_contracts SET collection_owner_id=? WHERE ` + unpaidOwner, []any{next.ID, id}, totals.UnpaidContractCount},
			{`UPDATE op_renewal_projects SET owner_id=?,owner_name=?,dept_id=?,updated_at=now() WHERE ` + ongoingRenewal, []any{next.ID, next.Name, next.DeptID, id}, totals.RenewalCount},
			{`WITH moved AS (UPDATE wf_tasks SET assignee_id=?,assignee_name=?,delegated_from='',version=version+1 WHERE (assignee_id IN ? OR delegated_from IN ?) AND state='PENDING' RETURNING id,instance_id,node_index)
 INSERT INTO wf_approval_logs(instance_id,task_id,node_index,actor_id,actor_name,action,comment,target_id,target_name)
 SELECT instance_id,id,node_index,?,?,'transfer','离职交接',?,? FROM moved`, []any{workflowIDs(task.ID)[1], task.Name, workflowIDs(id), workflowIDs(id), actor.ID, actor.Name, task.ID, task.Name}, totals.PendingTaskCount},
			{"UPDATE chn_partners SET owner_id=?,dept_id=? WHERE owner_id=?", []any{next.ID, next.DeptID, id}, totals.ChannelCount},
			{"UPDATE srv_wecom_group_bindings SET default_assignee_id=? WHERE default_assignee_id=?", []any{next.ID, id}, totals.WecomGroupCount},
		}
		for _, move := range moves {
			r := tx.Exec(move.query, move.args...)
			if r.Error != nil {
				return r.Error
			}
			if r.RowsAffected != move.want {
				return errConflict
			}
		}
		if e = changed(tx.Exec("UPDATE sys_users SET status='resigned',updated_at=now() WHERE id=? AND status='active'", id)); e != nil {
			return e
		}
		if e = changed(tx.Exec("UPDATE hr_employee_archives SET status='resigned',offboard_date=current_date,successor_id=nullif(?,''),leave_reason=? WHERE id=? AND status='active'", next.ID, in.Reason, id)); e != nil {
			return e
		}
		if e = tx.Exec("INSERT INTO hr_lifecycle_milestones(id,employee_id,event,detail) VALUES(?,?,'离职归档',?)", uuid.NewString(), id, in.Reason).Error; e != nil {
			return e
		}
		var sessions []string
		if e = tx.Raw("UPDATE sys_auth_sessions SET revoked=true WHERE user_id=? AND NOT revoked RETURNING id", id).Scan(&sessions).Error; e != nil {
			return e
		}
		if e = org.AppendAudit(tx, actor, "hr", "offboard-atomic", id, data, c.ClientIP()); e != nil {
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
		return m.Redis.Del(c.Request.Context(), sessions...).Err()
	}, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if errors.Is(err, errIncomplete) {
		response.BadRequest(c, err.Error())
		return
	}
	result(c, data, err)
}
