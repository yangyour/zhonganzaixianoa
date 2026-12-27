package customer

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type seaPolicy struct {
	Tier              string `json:"tier" gorm:"primaryKey"`
	Enabled           bool   `json:"enabled"`
	MaxUnfollowedDays int    `json:"maxUnfollowedDays"`
	WarnBeforeDays    int    `json:"warnBeforeDays"`
	CooldownDays      int    `json:"cooldownDays"`
}

func validatePolicies(rows []seaPolicy) bool {
	seen := map[string]bool{}
	for _, p := range rows {
		if !slices.Contains(tiers, p.Tier) || seen[p.Tier] || p.MaxUnfollowedDays < 1 || p.MaxUnfollowedDays > 2147483647 ||
			p.WarnBeforeDays < 0 || p.WarnBeforeDays >= p.MaxUnfollowedDays || p.CooldownDays < 0 || p.CooldownDays > 2147483647 {
			return false
		}
		seen[p.Tier] = true
	}
	return len(rows) > 0
}
func (h handler) seaPolicies(c *gin.Context) {
	db := h.db(c)
	if c.Request.Method == http.MethodPut {
		var body json.RawMessage
		if c.ShouldBindJSON(&body) != nil || len(body) == 0 {
			fail(c, invalid)
			return
		}
		var input struct {
			Items []seaPolicy `json:"items"`
		}
		if body[0] == '[' {
			if json.Unmarshal(body, &input.Items) != nil {
				fail(c, invalid)
				return
			}
		} else if json.Unmarshal(body, &input) != nil {
			fail(c, invalid)
			return
		}
		if !validatePolicies(input.Items) {
			fail(c, invalid)
			return
		}
		if err := db.Table("crm_public_sea_policies").Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "tier"}}, DoUpdates: clause.AssignmentColumns([]string{"enabled", "max_unfollowed_days", "warn_before_days", "cooldown_days"})}).Create(&input.Items).Error; err != nil {
			fail(c, err)
			return
		}
		h.audit(c, "public-sea-policies", "crm", gin.H{"items": input.Items})
	}
	rows := []seaPolicy{}
	if err := db.Table("crm_public_sea_policies").Order("tier").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}

// 与公共名录一样，公海只展示最小字段。已分配的记录仍须通过个人数据范围。
func (h handler) pool(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	visible := h.scoped(db, u).Select("id")
	return db.Table("crm_customers").Where("is_public_sea AND (owner_id='' OR id IN (?))", visible).
		Where(`EXISTS (SELECT 1 FROM crm_public_sea_policies p WHERE p.tier=crm_customers.tier AND p.enabled AND NOT EXISTS (
 SELECT 1 FROM crm_customer_transfer_logs l WHERE l.customer_id=crm_customers.id AND l.from_owner_id=?
 AND l.created_at>now()-p.cooldown_days*interval '1 day'))`, u.ID)
}
func (h handler) publicSea(c *gin.Context) {
	var rows []struct {
		ID             string `json:"id"`
		Code           string `json:"code"`
		Name           string `json:"name"`
		Tier           string `json:"tier"`
		Industry       string `json:"industry"`
		UnfollowedDays int    `json:"unfollowedDays"`
	}
	q := search(h.pool(h.db(c), shared.CurrentUser(c)), c, "")
	if tier := c.Query("tier"); tier != "" {
		q = q.Where("tier=?", tier)
	}
	if err := q.Select("id,code,name,tier,industry," + silenceDaysSQL + " AS unfollowed_days").Order("code").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	response.OK(c, rows)
}
func (h handler) claimSea(c *gin.Context) {
	u, id := shared.CurrentUser(c), c.Param("id")
	var to employee
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		var row customer
		err := h.pool(tx, u).Where("id=?", id).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return stale
		}
		if err != nil {
			return err
		}
		to, err = activeEmployee(tx, u.ID, "")
		if err != nil {
			return err
		}
		if err := h.handover(c, false, tx, row, to, u.ID, "公海认领", uuid.NewString(), nil); err != nil {
			return err
		}
		return tx.Table("crm_customers").Where("id=?", id).Update("is_public_sea", false).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	h.audit(c, "public-sea-claim", id, gin.H{"ownerId": u.ID})
	response.OK(c, gin.H{"customerId": id, "ownerId": to.ID, "ownerName": to.Name})
}
