package delivery

import (
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"math"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func validDays(v *float64) bool {
	return v != nil && *v >= 0 && *v < 1000000 && math.Round(*v*100)/100 == *v
}
func (h handler) manDays(c *gin.Context) {
	var in struct {
		Budget *float64 `json:"budgetManDays"`
		Actual *float64 `json:"actualManDays"`
	}
	if !bind(c, &in) {
		return
	}
	if !validDays(in.Budget) || !validDays(in.Actual) {
		response.BadRequest(c, "人天须为非负数，最多两位小数")
		return
	}
	u := shared.CurrentUser(c)
	var updated order
	err := h.change(c, "manDays", func(tx *gorm.DB, o *order) error {
		if !u.IsAdmin && o.TechLeadID != u.ID && !u.IsDeptLead {
			return errDenied
		}
		previouslyOver := o.BudgetManDays > 0 && o.ActualManDays > o.BudgetManDays
		o.BudgetManDays, o.ActualManDays = *in.Budget, *in.Actual
		res := tx.Model(o).
			Updates(map[string]any{"budget_man_days": *in.Budget, "actual_man_days": *in.Actual})
		if err := commerce.Changed(res); err != nil {
			return err
		}
		updated = *o
		if !previouslyOver && *in.Budget > 0 && *in.Actual > *in.Budget {
			return h.riskNotice(tx, o, risk{ID: uuid.NewString(), RiskLevel: "人天超支"}, u)
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, h.view(u, updated))
}
