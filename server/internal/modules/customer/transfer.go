package customer

import (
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

type application struct {
	ReasonType     string    `json:"reasonType"`
	RelationDesc   string    `json:"relationDesc"`
	CreatedAt      time.Time `json:"createdAt"`
	ID             string    `json:"id"`
	CustomerID     string    `json:"customerId"`
	RequestType    string    `json:"requestType"`
	Reason         string    `json:"reason"`
	ApplicantID    string    `json:"-"`
	CurrentOwnerID string    `json:"-"`
	Status         string    `json:"-"`
}

func (h handler) claim(c *gin.Context) {
	var req application
	if c.ShouldBindJSON(&req) != nil {
		fail(c, invalid)
		return
	}
	req.CreatedAt = time.Now()
	if req.Reason == "" {
		req.Reason = strings.TrimSpace(req.ReasonType + " " + req.RelationDesc)
	}
	if req.RequestType == "" {
		req.RequestType = "claim"
	}
	if req.CustomerID == "" || strings.TrimSpace(req.Reason) == "" ||
		(req.RequestType != "claim" && req.RequestType != "transfer") {
		response.BadRequest(c, "请填写客户、申请类型和原因")
		return
	}
	req.ID, req.ApplicantID, req.Status = uuid.NewString(), shared.CurrentUser(c).ID, "pending"
	var row struct{ OwnerID, Name, OwnerName string }
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		// Directory access permits requesting a transfer, never reading the dossier.
		if err := tx.Table("crm_customers").Select("owner_id,name,owner_name").Where("id=?", req.CustomerID).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&row).Error; err != nil {
			return err
		}
		if row.OwnerID == req.ApplicantID {
			return stale
		}
		req.CurrentOwnerID = row.OwnerID
		return tx.Table("crm_customer_claim_requests").Create(&req).Error
	})
	if uniqueError(err) {
		response.Fail(c, 409, 40901, "已提交申请，请等待审批")
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	h.audit(c, "claim", req.CustomerID, gin.H{"requestId": req.ID})
	response.OK(c, gin.H{"id": req.ID, "code": claimCode(req.ID, req.CreatedAt), "customerId": req.CustomerID, "customerName": row.Name, "currentOwner": row.OwnerName, "reasonType": req.ReasonType, "relationDesc": req.RelationDesc, "status": "待审批", "createdAt": req.CreatedAt})
}

func (h handler) canManage(c *gin.Context, action string) bool {
	u := shared.CurrentUser(c)
	return u.IsAdmin || (u.IsDeptLead && u.DataScope == shared.ScopeDeptAndSub) || h.allowed(c, "customer", action)
}

// All callers lock the customer first, then update its applications in the same order.
func (h handler) handover(c *gin.Context, syncActiveProjects bool, tx *gorm.DB, row customer, to employee, operator, reason, batch string, requestID *string) error {
	if row.OwnerID == to.ID {
		return stale
	}
	changes := map[string]any{"owner_id": to.ID, "owner_name": to.Name, "dept_id": to.DeptID, "dept_name": to.DeptName, "updated_at": time.Now()}
	if row.PreSalesOwnerID == to.ID || row.DeliveryOwnerID == to.ID {
		changes["is_iron_triangle"] = false
		if row.PreSalesOwnerID == to.ID {
			changes["pre_sales_owner_id"] = ""
		}
		if row.DeliveryOwnerID == to.ID {
			changes["delivery_owner_id"] = ""
		}
	}
	result := tx.Table("crm_customers").Where("id=? AND owner_id=?", row.ID, row.OwnerID).Updates(changes)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return stale
	}
	if err := tx.Table("crm_customer_claim_requests").Where("customer_id=? AND status='pending'", row.ID).Update("status", "superseded").Error; err != nil {
		return err
	}
	var synced int64
	if syncActiveProjects {
		if h.Perm == nil || !h.enabled(c, "sales.projects") || !h.allowed(c, "sales.projects", "update") {
			return denied
		}
		projects := h.Perm.ApplyDataScope(tx.Table("sal_projects"), shared.CurrentUser(c), shared.ScopeColumns{
			OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
		})
		moved := projects.Where("customer_id=? AND owner_id=? AND stage_active AND stage NOT IN ('4-1','lost')", row.ID, row.OwnerID).Updates(map[string]any{
			"owner_id": to.ID, "owner_name": to.Name, "dept_id": to.DeptID, "dept_name": to.DeptName, "updated_at": time.Now(),
		})
		if moved.Error != nil {
			return moved.Error
		}
		synced = moved.RowsAffected
	}
	return tx.Table("crm_customer_transfer_logs").Create(map[string]any{
		"customer_id": row.ID, "from_owner_id": row.OwnerID, "to_owner_id": to.ID, "operator_id": operator,
		"reason": reason, "batch_id": batch, "request_id": requestID, "synced_project_count": synced,
	}).Error
}

func (h handler) review(c *gin.Context) {
	if !h.canManage(c, "review") {
		response.Forbidden(c, "无权审批客户申请")
		return
	}
	var in struct {
		SyncActiveProjects bool   `json:"syncActiveProjects"`
		Action             string `json:"action"`
		Comment            string `json:"comment"`
		Approved           *bool  `json:"approved"`
		ReviewComment      string `json:"reviewComment"`
	}
	if c.ShouldBindJSON(&in) != nil {
		fail(c, invalid)
		return
	}
	if in.Approved == nil && (in.Action == "approve" || in.Action == "reject") {
		approved := in.Action == "approve"
		in.Approved = &approved
	}
	if in.Approved == nil {
		response.BadRequest(c, "请选择审批结果")
		return
	}
	if in.ReviewComment == "" {
		in.ReviewComment = in.Comment
	}
	handledAt := time.Now()
	status := "rejected"
	if *in.Approved {
		status = "approved"
	}
	u := shared.CurrentUser(c)
	var req application
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		if err := tx.Table("crm_customer_claim_requests").Where("id=?", c.Param("id")).Take(&req).Error; err != nil {
			return err
		}
		if req.ApplicantID == u.ID {
			return denied
		}
		row, err := h.locked(c, tx, req.CustomerID)
		if err != nil {
			return err
		}
		if req.Status != "pending" || row.OwnerID != req.CurrentOwnerID {
			return stale
		}
		result := tx.Table("crm_customer_claim_requests").Where("id=? AND status='pending'", req.ID).Updates(map[string]any{
			"status": status, "reviewer_id": u.ID, "review_comment": in.ReviewComment, "reviewed_at": handledAt,
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return stale
		}
		if !*in.Approved {
			return nil
		}
		to, err := activeEmployee(tx, req.ApplicantID, "")
		if err != nil {
			return err
		}
		return h.handover(c, in.SyncActiveProjects, tx, row, to, u.ID, req.Reason, req.ID, &req.ID)
	})
	if err != nil {
		fail(c, err)
		return
	}
	h.audit(c, "review", req.CustomerID, gin.H{"requestId": req.ID, "status": status, "applicantId": req.ApplicantID, "syncActiveProjects": *in.Approved && in.SyncActiveProjects})
	action, label := "reject", "已驳回"
	if *in.Approved {
		action, label = "approve", "已同意"
	}
	response.OK(c, gin.H{"id": req.ID, "status": label, "action": action, "comment": in.ReviewComment, "handledAt": handledAt})
}

// Record has no error return. Bind the OA writer to the business transaction
// and verify the append before allowing the batch to commit.
func (h handler) auditTransfer(c *gin.Context, tx *gorm.DB, batch string, detail map[string]any) error {
	writer := h.Audit
	if writer == nil {
		return errors.New("customer transfer requires audit")
	}
	_, oa := writer.(*org.AuditService)
	if oa {
		writer = org.NewAuditService(tx)
	}
	u := shared.CurrentUser(c)
	writer.Record(c.Request.Context(), u, "customer", "transfer", batch, detail, c.ClientIP())
	if oa {
		var recorded bool
		if err := tx.Raw(`SELECT EXISTS (SELECT 1 FROM sys_audit_logs
   WHERE seq_no=currval(pg_get_serial_sequence('sys_audit_logs','seq_no'))
    AND user_id=? AND module='customer' AND action='transfer' AND target_id=?)`, u.ID, batch).Scan(&recorded).Error; err != nil {
			return err
		}
		if !recorded {
			return errors.New("customer transfer audit missing")
		}
	}
	return nil
}

func (h handler) transfer(c *gin.Context) {
	u := shared.CurrentUser(c)
	sales := slices.Contains(u.RoleIDs, "role:sales")
	manage := u.IsAdmin || (u.IsDeptLead && u.DataScope == shared.ScopeDeptAndSub) || (!sales && h.allowed(c, "customer", "transfer"))
	if !manage && !sales {
		response.Forbidden(c, "无权交接客户")
		return
	}
	var in struct {
		SyncActiveProjects bool     `json:"syncActiveProjects"`
		CustomerIDs        []string `json:"customerIds"`
		FromOwner          string   `json:"fromOwner"`
		ToOwner            string   `json:"toOwner"`
		ReasonType         string   `json:"reasonType"`
		FromOwnerID        string   `json:"fromOwnerId"`
		ToOwnerID          string   `json:"toOwnerId"`
		Reason             string   `json:"reason"`
	}
	if c.ShouldBindJSON(&in) != nil {
		fail(c, invalid)
		return
	}
	if in.Reason == "" {
		in.Reason = in.ReasonType
	}
	if len(in.CustomerIDs) == 0 || (in.ToOwnerID == "" && in.ToOwner == "") || strings.TrimSpace(in.Reason) == "" {
		response.BadRequest(c, "请选择客户、接收人并填写交接原因")
		return
	}
	slices.Sort(in.CustomerIDs)
	if in.CustomerIDs[0] == "" || len(slices.Compact(slices.Clone(in.CustomerIDs))) != len(in.CustomerIDs) {
		response.BadRequest(c, "客户编号为空或重复")
		return
	}
	batch := strings.TrimSpace(c.GetHeader("Idempotency-Key"))
	if batch == "" {
		batch = uuid.NewString()
	}
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		var rows []customer
		err := h.scoped(tx, u).Where("id IN ?", in.CustomerIDs).Order("id").Clauses(clause.Locking{Strength: "UPDATE"}).Find(&rows).Error
		if err != nil {
			return err
		}
		if len(rows) != len(in.CustomerIDs) {
			return denied
		}
		to, err := activeEmployee(tx, in.ToOwnerID, in.ToOwner)
		if err != nil {
			return err
		}
		in.ToOwner = to.Name
		for _, row := range rows {
			if !manage && row.OwnerID != u.ID {
				return denied
			}
			if in.FromOwner != "" && row.OwnerName != in.FromOwner {
				return stale
			}
			if in.FromOwnerID != "" && row.OwnerID != in.FromOwnerID {
				return stale
			}
			if err := h.handover(c, in.SyncActiveProjects, tx, row, to, u.ID, in.Reason, batch, nil); err != nil {
				return err
			}

		}
		return h.auditTransfer(c, tx, batch, gin.H{"customerIds": in.CustomerIDs, "toOwnerId": to.ID, "reason": in.Reason, "syncActiveProjects": in.SyncActiveProjects})
	})
	if uniqueError(err) {
		err = stale
	}
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{"batchId": batch, "transferredCount": len(in.CustomerIDs), "customerIds": in.CustomerIDs, "toOwner": in.ToOwner, "transferredAt": time.Now()})
}

// Former owners retain the receipt of their own handover, never the new owner's private dossier.
func (h handler) transfers(c *gin.Context) {
	db := h.db(c)
	u := shared.CurrentUser(c)
	var logs []struct {
		ID                 string `json:"id"`
		CustomerID         string `json:"customerId"`
		CustomerName       string `json:"customerName"`
		FromOwner          string `json:"fromOwner"`
		ToOwner            string `json:"toOwner"`
		Operator           string `json:"operator"`
		ReasonType         string `json:"reasonType"`
		SyncedProjectCount *int   `json:"syncedProjectCount"`
		TransferredAt      string `json:"transferredAt"`
	}
	q := db.Table("crm_customer_transfer_logs l").Joins("JOIN crm_customers c ON c.id=l.customer_id").
		Joins("LEFT JOIN sys_users f ON f.id=l.from_owner_id LEFT JOIN sys_users t ON t.id=l.to_owner_id LEFT JOIN sys_users o ON o.id=l.operator_id")
	q = q.Where("l.from_owner_id=? OR l.to_owner_id=? OR l.operator_id=? OR l.customer_id IN (?)", u.ID, u.ID, u.ID, h.scoped(db, u).Select("id"))
	if err := q.Select(`l.id::text,l.customer_id,c.name AS customer_name,coalesce(f.name,l.from_owner_id) AS from_owner,
 coalesce(t.name,l.to_owner_id) AS to_owner,coalesce(o.name,l.operator_id) AS operator,
 l.reason AS reason_type,l.synced_project_count,to_char(l.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI') AS transferred_at`).
		Order("l.created_at DESC,l.id DESC").Scan(&logs).Error; err != nil {
		fail(c, err)
		return
	}
	if logs == nil {
		response.OK(c, []any{})
		return
	}
	response.OK(c, logs)
}
