package commerce

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"strings"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type laborRate struct {
	ID             string `json:"id"`
	RoleTrack      string `json:"roleTrack"`
	GradeLevel     string `json:"gradeLevel"`
	DailyCostYuan  *money `json:"dailyCostYuan"`
	HourlyCostYuan money  `json:"hourlyCostYuan"`
	Remark         string `json:"remark"`
}

func (m module) laborRates(c *gin.Context) {
	u := shared.CurrentUser(c)
	if !u.IsAdmin && !m.deps.Perm.HasAction(c.Request.Context(), u, "commerce.payment", "verify") {
		response.Forbidden(c, "仅管理员和财务可维护人天成本")
		return
	}
	tenant := TenantID(u)
	db := m.db(c)
	if c.Request.Method == "PUT" {
		var raw json.RawMessage
		if !bind(c, &raw) {
			return
		}
		var in struct {
			Items []laborRate `json:"items"`
		}
		if raw[0] == '[' {
			if json.Unmarshal(raw, &in.Items) != nil {
				response.BadRequest(c, "请检查成本表")
				return
			}
		} else if json.Unmarshal(raw, &in) != nil {
			response.BadRequest(c, "请检查成本表")
			return
		}
		if len(in.Items) == 0 || len(in.Items) > 200 {
			response.BadRequest(c, "请检查成本条数")
			return
		}
		err := db.Transaction(func(tx *gorm.DB) error {
			seen := map[[2]string]bool{}
			for _, r := range in.Items {
				r.RoleTrack, r.GradeLevel = strings.TrimSpace(r.RoleTrack), strings.TrimSpace(r.GradeLevel)
				k := [2]string{r.RoleTrack, r.GradeLevel}
				if r.DailyCostYuan == nil || r.RoleTrack == "" || r.GradeLevel == "" || seen[k] {
					return badRequest("请核对岗位、职级和日成本")
				}
				seen[k] = true
				if err := tx.Exec(`INSERT INTO sys_labor_cost_rates(id,tenant_id,role_track,grade_level,daily_cost_yuan,remark)
     VALUES (?,?,?,?,?,?) ON CONFLICT(tenant_id,role_track,grade_level) DO UPDATE SET daily_cost_yuan=excluded.daily_cost_yuan,
     remark=excluded.remark,updated_at=now()`, uuid.NewString(), tenant, r.RoleTrack, r.GradeLevel, *r.DailyCostYuan, r.Remark).Error; err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			reply(c, nil, err)
			return
		}
	}
	rows := []laborRate{}
	err := db.Table("sys_labor_cost_rates").Where("tenant_id=?", tenant).Order("role_track,grade_level").Find(&rows).Error
	reply(c, rows, err)
}
