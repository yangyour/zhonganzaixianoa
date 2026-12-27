package hrai

import (
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
	"time"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

func (m module) probationConvert(c *gin.Context) {
	var in struct {
		Comment        string   `json:"comment" binding:"required,max=4000"`
		EffectiveDate  string   `json:"effectiveDate"`
		ReadinessScore *float64 `json:"readinessScore" binding:"omitempty,min=0,max=100"`
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Comment) == "" {
		result(c, nil, errInvalid)
		return
	}
	if in.EffectiveDate == "" {
		in.EffectiveDate = time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)
	}
	if _, e := time.Parse(time.DateOnly, in.EffectiveDate); e != nil {
		result(c, nil, errInvalid)
		return
	}
	id := c.Param("id")
	var data gin.H
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var emp struct{ Name string }
		if e := tx.Table("hr_employee_archives").Select("name").Where("id=? AND status='active' AND regular_date IS NULL AND hire_date<=?", id, in.EffectiveDate).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&emp).Error; e != nil {
			return e
		}
		var n int64
		if e := tx.Table("wf_instances").Where("template_code='wf_probation_convert' AND form_data->>'employeeId'=? AND status='RUNNING'", id).Count(&n).Error; e != nil {
			return e
		}
		if n > 0 {
			return errConflict
		}
		form := gin.H{"employeeId": id, "employeeName": emp.Name, "comment": in.Comment, "effectiveDate": in.EffectiveDate, "readinessScore": in.ReadinessScore}
		inst, e := workflow.StartInTx(tx, m.Deps, shared.CurrentUser(c), workflow.StartRequest{TemplateCode: "wf_probation_convert", Title: emp.Name + " 试用期转正", FormData: []byte(asJSON(form))})
		if e != nil {
			return e
		}
		data = gin.H{"employeeId": id, "regularDate": in.EffectiveDate, "status": "审批中", "workflowInstanceId": inst.ID}
		return tx.Exec("INSERT INTO hr_lifecycle_milestones(id,employee_id,event,detail) VALUES(?,?,'申请转正',?)", uuid.NewString(), id, inst.InstanceNo).Error
	})
	result(c, data, err)
}
