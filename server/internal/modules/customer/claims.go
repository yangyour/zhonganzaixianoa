package customer

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type claimItem struct {
	ID            string     `json:"id"`
	Code          string     `json:"code" gorm:"-"`
	CustomerID    string     `json:"customerId"`
	CustomerName  string     `json:"customerName"`
	CurrentOwner  string     `json:"currentOwner"`
	Applicant     string     `json:"applicant"`
	ApplicantDept string     `json:"applicantDept"`
	Approver      string     `json:"approver"`
	ReasonType    string     `json:"reasonType"`
	RelationDesc  string     `json:"relationDesc"`
	Status        string     `json:"status"`
	CreatedAt     time.Time  `json:"createdAt"`
	HandledAt     *time.Time `json:"handledAt,omitempty"`
	CanReview     bool       `json:"canReview"`
}

func claimCode(id string, created time.Time) string {
	return "KHGS-" + created.In(time.FixedZone("CST", 8*3600)).Format("200601") + "-" + strings.ToUpper(id[:min(8, len(id))])
}

func (h handler) listClaims(c *gin.Context) {
	u := shared.CurrentUser(c)
	review := h.canManage(c, "review")
	db := h.db(c)
	q := db.Table("crm_customer_claim_requests r").
		Joins("JOIN crm_customers cust ON cust.id=r.customer_id").
		Joins("LEFT JOIN sys_users applicant ON applicant.id=r.applicant_id").
		Joins("LEFT JOIN sys_users owner_user ON owner_user.id=r.current_owner_id").
		Joins("LEFT JOIN sys_users manager ON manager.id=owner_user.manager_id AND manager.status='active'").
		Joins("LEFT JOIN sys_users reviewer ON reviewer.id=r.reviewer_id")
	// The directory is shared. Reasons are private to the applicant, authorized
	// reviewers of currently actionable requests, and the actual reviewer.
	if !u.IsAdmin {
		if review {
			visible := h.scoped(db, u).Select("id")
			q = q.Where(`r.applicant_id=? OR r.reviewer_id=? OR
                (r.status='pending' AND r.current_owner_id=cust.owner_id AND r.customer_id IN (?))`, u.ID, u.ID, visible)
		} else {
			q = q.Where("r.applicant_id=?", u.ID)
		}
	}
	items := []claimItem{}
	err := q.Select(`r.id,r.customer_id,cust.name AS customer_name,owner_user.name AS current_owner,
        applicant.name AS applicant, applicant.dept_name AS applicant_dept,
        CASE WHEN r.status='pending' THEN manager.name ELSE reviewer.name END AS approver,
        r.reason_type,coalesce(nullif(r.relation_desc,''),r.reason) AS relation_desc,
        CASE r.status WHEN 'pending' THEN '待审批' WHEN 'approved' THEN '已同意'
            WHEN 'rejected' THEN '已驳回' ELSE '已失效' END AS status,
        r.created_at,r.reviewed_at AS handled_at,
        (? AND r.applicant_id<>? AND r.status='pending' AND r.current_owner_id=cust.owner_id) AS can_review`, review, u.ID).
		Order("r.created_at DESC,r.id DESC").Find(&items).Error
	if err != nil {
		fail(c, err)
		return
	}
	for i := range items {
		items[i].Code = claimCode(items[i].ID, items[i].CreatedAt)
	}
	c.Header("Cache-Control", "private, no-store")
	response.OK(c, items)
}
