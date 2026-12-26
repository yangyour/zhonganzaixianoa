package customer

import (
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/text/unicode/norm"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// NormalizeName 供销售立项按客户总库的查重口径匹配企业名称。
func NormalizeName(s string) string { return normalize(s) }

func normalize(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.Is(unicode.Cf, r) || strings.ContainsRune("()·・-—", r) {
			return -1
		}
		return unicode.ToLower(r)
	}, norm.NFKC.String(s))
}

type customerInput struct {
	ShortName         *string    `json:"shortName" gorm:"column:short_name"`
	Industry2         *string    `json:"industry2" gorm:"column:industry2"`
	Address           *string    `json:"address" gorm:"column:address"`
	Source            *string    `json:"source" gorm:"column:source"`
	Scale             *string    `json:"scale" gorm:"column:scale"`
	IsListed          *string    `json:"isListed" gorm:"column:is_listed"`
	WorkPlanSummary   *string    `json:"workPlanSummary" gorm:"column:work_plan_summary"`
	RelationshipLevel *string    `json:"relationshipLevel" gorm:"column:relationship_level"`
	LifecycleStatus   *string    `json:"lifecycleStatus" gorm:"column:lifecycle_status"`
	LastVisitAt       *string    `json:"lastVisitAt"`
	ActiveStatus      *string    `json:"activeStatus"`
	Name              string     `json:"name"`
	CreditCode        *string    `json:"creditCode"`
	Industry1         *string    `json:"industry1"`
	Industry          *string    `json:"industry"`
	Tier              *string    `json:"tier"`
	IsIronTriangle    *bool      `json:"isIronTriangle"`
	AnnualTarget      *jsonMoney `json:"annualTarget"`
	OutputY1          *jsonMoney `json:"outputY1"`
	OutputY2          *jsonMoney `json:"outputY2"`
	OutputY3          *jsonMoney `json:"outputY3"`
	FollowStatus      *string    `json:"followStatus"`
	LastFollowAt      *time.Time `json:"lastFollowAt"`
}

type jsonMoney string

var moneyPattern = regexp.MustCompile(`^-?(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$`)

func (m *jsonMoney) UnmarshalJSON(raw []byte) error {
	if !moneyPattern.Match(raw) {
		return invalid
	}
	*m = jsonMoney(raw)
	return nil
}

func (in customerInput) changes() (map[string]any, error) {
	fields := map[string]any{"updated_at": time.Now()}
	if in.Name != "" {
		name := normalize(in.Name)
		if name == "" {
			return nil, invalid
		}
		fields["name"] = strings.TrimSpace(in.Name)
		fields["normalized_name"] = name
	}
	if in.CreditCode != nil {
		code := strings.ToUpper(normalize(*in.CreditCode))
		if code == "" {
			fields["credit_code"] = nil
		} else {
			fields["credit_code"] = code
		}
	}
	for col, value := range map[string]*string{"short_name": in.ShortName, "industry2": in.Industry2, "address": in.Address, "source": in.Source, "scale": in.Scale, "is_listed": in.IsListed, "work_plan_summary": in.WorkPlanSummary, "relationship_level": in.RelationshipLevel, "lifecycle_status": in.LifecycleStatus} {
		if value != nil {
			fields[col] = strings.TrimSpace(*value)
		}
	}
	if in.FollowStatus == nil {
		in.FollowStatus = in.ActiveStatus
	}
	if in.LastVisitAt != nil && in.LastFollowAt == nil && *in.LastVisitAt != "" && *in.LastVisitAt != "待跟进" && *in.LastVisitAt != "—" {
		date, err := time.ParseInLocation(time.DateOnly, *in.LastVisitAt, time.FixedZone("CST", 8*3600))
		if err != nil {
			return nil, invalid
		}
		in.LastFollowAt = &date
	}
	if in.Industry == nil {
		in.Industry = in.Industry1
	}
	if in.Tier != nil && !slices.Contains(tiers, *in.Tier) {
		return nil, invalid
	}
	for col, v := range map[string]*string{"industry": in.Industry, "tier": in.Tier, "follow_status": in.FollowStatus} {
		if v != nil {
			fields[col] = strings.TrimSpace(*v)
		}
	}
	if in.AnnualTarget != nil && strings.HasPrefix(string(*in.AnnualTarget), "-") {
		return nil, invalid
	}
	for col, v := range map[string]*jsonMoney{"annual_target": in.AnnualTarget, "output_y1": in.OutputY1, "output_y2": in.OutputY2, "output_y3": in.OutputY3} {
		if v != nil {
			fields[col] = string(*v)
		}
	}
	if in.LastFollowAt != nil {
		fields["last_follow_at"] = *in.LastFollowAt
	}
	if in.IsIronTriangle != nil {
		if *in.IsIronTriangle {
			return nil, invalid
		}
		fields["is_iron_triangle"] = false
		fields["iron_triangle_admission_note"] = ""
	}
	if len(fields) == 1 {
		return nil, invalid
	}
	return fields, nil
}

func uniqueError(err error) bool {
	var pg *pgconn.PgError
	return errors.Is(err, gorm.ErrDuplicatedKey) || (errors.As(err, &pg) && pg.Code == "23505")
}

// Read the owner only after the unique indexes have decided the conflict.
func (h handler) conflict(c *gin.Context, id string, fields map[string]any) {
	var row struct{ OwnerName string }
	err := h.db(c).Table("crm_customers").Select("owner_name").Where("id <> ? AND (normalized_name = ? OR credit_code = ?)", id, fields["normalized_name"], fields["credit_code"]).Take(&row).Error
	msg := "客户名称或信用代码已存在"
	if err == nil && row.OwnerName != "" {
		msg += "，当前负责人为" + row.OwnerName + "，请申请划转"
	}
	response.Fail(c, 409, 40901, msg)
}

func (h handler) save(c *gin.Context) {
	var in customerInput
	create := c.Request.Method == http.MethodPost
	if c.ShouldBindJSON(&in) != nil || (create && in.Name == "") {
		response.BadRequest(c, "请检查客户名称和金额")
		return
	}
	fields, err := in.changes()
	if err != nil {
		fail(c, err)
		return
	}
	u := shared.CurrentUser(c)
	id := c.Param("id")
	action := "update"
	var saved customer
	if create {
		action = "create"
		id = uuid.NewString()
		fields["id"], fields["code"] = id, "KH-"+strings.ToUpper(id)
		fields["owner_id"], fields["owner_name"] = u.ID, u.Name
		fields["dept_id"], fields["dept_name"] = u.DeptID, u.Department
		err = h.db(c).Transaction(func(tx *gorm.DB) error {
			result := tx.Table("crm_customers").Clauses(clause.OnConflict{DoNothing: true}).Create(fields)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected == 0 {
				return gorm.ErrDuplicatedKey
			}
			return tx.Table("crm_customers").Where("id=?", id).Take(&saved).Error
		})
	} else {
		err = h.db(c).Transaction(func(tx *gorm.DB) error {
			row, err := h.locked(c, tx, id)
			if err != nil {
				return err
			}
			if !h.canEdit(c, row) {
				return denied
			}
			if err := tx.Table("crm_customers").Where("id=?", id).Updates(fields).Error; err != nil {
				return err
			}
			return tx.Table("crm_customers").Where("id=?", id).Take(&saved).Error
		})
	}
	if uniqueError(err) {
		h.conflict(c, id, fields)
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	h.audit(c, action, id, nil)
	if !h.allowed(c, "field", "unmaskAmount") {
		saved.hideAmounts()
	}
	response.OK(c, saved)
}

type contact struct {
	Gender       string  `json:"gender"`
	Dept         string  `json:"dept"`
	Email        string  `json:"email"`
	Status       string  `json:"status"`
	ID           string  `json:"id"`
	CustomerID   string  `json:"customerId"`
	ParentID     *string `json:"parentId"`
	Name         string  `json:"name"`
	Title        string  `json:"title"`
	Phone        string  `json:"phone"`
	DecisionRole string  `json:"decisionRole"`
	Stance       string  `json:"stance"`
	IsPrimary    bool    `json:"isPrimary"`
}

var hasChildren = errors.New("请先调整下级联系人")

func (h handler) contact(c *gin.Context) {
	var node contact
	remove := c.Request.Method == http.MethodDelete
	if remove {
		node.ID = c.Param("cid")
	} else if c.ShouldBindJSON(&node) != nil || strings.TrimSpace(node.Name) == "" {
		response.BadRequest(c, "请填写联系人姓名")
		return
	}
	node.CustomerID = c.Param("id")
	if node.ParentID != nil && *node.ParentID == "" {
		node.ParentID = nil
	}
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		row, err := h.locked(c, tx, node.CustomerID)
		if err != nil {
			return err
		}
		if !h.canEdit(c, row) {
			return denied
		}
		// The customer lock serializes changes to this tree, including reparenting.
		var nodes []contact
		if err := tx.Table("crm_customer_contacts").Where("customer_id=?", row.ID).Find(&nodes).Error; err != nil {
			return err
		}
		parents := make(map[string]*string, len(nodes))
		for _, old := range nodes {
			parents[old.ID] = old.ParentID
			if remove && old.ParentID != nil && *old.ParentID == node.ID {
				return hasChildren
			}
			if old.ID == node.ID && strings.Contains(node.Phone, "*") {
				node.Phone = old.Phone
			}
		}
		_, exists := parents[node.ID]
		if !exists && node.ID != "" && (remove || !strings.HasPrefix(node.ID, "ct-")) {
			return gorm.ErrRecordNotFound
		}
		q := tx.Table("crm_customer_contacts").Where("customer_id=? AND id=?", row.ID, node.ID)
		if remove {
			return q.Delete(&contact{}).Error
		}
		for p := node.ParentID; p != nil; {
			next, ok := parents[*p]
			if !ok || *p == node.ID {
				return invalid
			}
			p = next
		}
		if node.IsPrimary {
			if err := tx.Table("crm_customer_contacts").Where("customer_id=? AND is_primary", row.ID).Update("is_primary", false).Error; err != nil {
				return err
			}
		}
		if !exists {
			if node.ID == "" {
				node.ID = uuid.NewString()
			}
			return tx.Table("crm_customer_contacts").Create(&node).Error
		}
		return q.Select("*").Omit("id", "customer_id").Updates(&node).Error
	})
	if uniqueError(err) {
		response.Fail(c, 409, 40901, "联系人编号已存在")
		return
	}
	if errors.Is(err, hasChildren) {
		response.Fail(c, 409, 40901, err.Error())
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	h.audit(c, "contact", node.CustomerID, gin.H{"contactId": node.ID, "deleted": remove})
	if remove {
		response.OK(c, gin.H{"id": node.ID})
		return
	}
	node.Phone = maskPhone(node.Phone, h.allowed(c, "field", "unmaskPhone"))
	response.OK(c, node)
}

type employee struct {
	ID, Name, DeptID, DeptName string
}

// The archive form may send a display name. Never guess between namesakes.
func activeEmployee(tx *gorm.DB, id, name string) (employee, error) {
	var rows []employee
	q := tx.Table("sys_users").Select("id,name,dept_id,dept_name").Clauses(clause.Locking{Strength: "SHARE"}).Where("status='active'")
	if id != "" {
		q = q.Where("id=?", id)
	} else if strings.TrimSpace(name) != "" {
		q = q.Where("name=?", strings.TrimSpace(name))
	} else {
		return employee{}, invalid
	}
	if err := q.Limit(2).Find(&rows).Error; err != nil {
		return employee{}, err
	}
	if len(rows) != 1 {
		return employee{}, invalid
	}
	return rows[0], nil
}

func (h handler) team(c *gin.Context) {
	if !h.enabled(c, "sales.ironTriangle") {
		response.Forbidden(c, "未开通铁三角")
		return
	}
	var in struct {
		AnnualTargetWan *jsonMoney `json:"annualTargetWan"`
		AdmissionNote   string     `json:"admissionNote"`
		PreSalesOwner   string     `json:"preSalesOwner"`
		AfterSalesOwner string     `json:"afterSalesOwner"`
		PreSalesOwnerID string     `json:"preSalesOwnerId"`
		DeliveryOwnerID string     `json:"deliveryOwnerId"`
	}
	if c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请选择不同的售前和交付负责人")
		return
	}
	id := c.Param("id")
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		row, err := h.locked(c, tx, id)
		if err != nil {
			return err
		}
		if !h.canEdit(c, row) {
			return denied
		}
		pre, err := activeEmployee(tx, in.PreSalesOwnerID, in.PreSalesOwner)
		if err != nil {
			return err
		}
		delivery, err := activeEmployee(tx, in.DeliveryOwnerID, in.AfterSalesOwner)
		if err != nil {
			return err
		}
		if pre.ID == delivery.ID || pre.ID == row.OwnerID || delivery.ID == row.OwnerID || row.OwnerID == "" {
			return invalid
		}
		in.PreSalesOwnerID, in.DeliveryOwnerID = pre.ID, delivery.ID
		fields := map[string]any{"is_iron_triangle": true, "pre_sales_owner_id": pre.ID, "delivery_owner_id": delivery.ID, "updated_at": time.Now(), "iron_triangle_admission_note": strings.TrimSpace(in.AdmissionNote)}
		if in.AnnualTargetWan != nil {
			value := string(*in.AnnualTargetWan)
			if strings.HasPrefix(value, "-") || len(strings.Split(value, ".")[0]) > 12 {
				return invalid
			}
			fields["annual_target"] = gorm.Expr("?::numeric * 10000", value)
		}
		return tx.Table("crm_customers").Where("id=?", id).Updates(fields).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	h.audit(c, "iron-triangle", id, gin.H{"preSalesOwnerId": in.PreSalesOwnerID, "deliveryOwnerId": in.DeliveryOwnerID})
	response.OK(c, gin.H{"id": id, "customerId": id, "promotedAt": time.Now()})
}

// Only public fields used to select the recipient and team members.
func (h handler) staff(c *gin.Context) {
	var rows []struct {
		ID    string `json:"id"`
		Name  string `json:"name"`
		Dept  string `json:"dept"`
		Title string `json:"title"`
		Sales bool   `json:"sales"`
	}
	if err := h.db(c).Table("sys_users").Select(`id,name,dept_name AS dept,title,
 role_ids @> '["role:sales"]' OR role_ids @> '["role:director"]' OR dept_name LIKE '%销售%' AS sales`).Where("status='active'").Order("name,id").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

func (h handler) follow(c *gin.Context) {
	var input struct {
		Followed *bool `json:"followed"`
	}
	if c.ShouldBindJSON(&input) != nil || input.Followed == nil {
		fail(c, invalid)
		return
	}
	id := c.Param("id")
	user := shared.CurrentUser(c)
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		if _, err := h.locked(c, tx, id); err != nil {
			return err
		}
		if *input.Followed {
			return tx.Exec("INSERT INTO crm_customer_follows(user_id,customer_id) VALUES (?,?) ON CONFLICT DO NOTHING", user.ID, id).Error
		}
		return tx.Exec("DELETE FROM crm_customer_follows WHERE user_id=? AND customer_id=?", user.ID, id).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{"id": id, "followed": *input.Followed})
}
