package workflow

import (
	"errors"
	"regexp"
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

var (
	templateCodePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{3,48}$`)
	errDuplicateCode    = errors.New("流程编码已存在")
	errDisableInstead   = errors.New("内置模板或有运行中实例的模板不能删除，请改为停用")
)

type WorkflowTemplateAdminDTO struct {
	Template
	InstanceCount int64 `json:"instanceCount"`
	RunningCount  int64 `json:"runningCount"`
}

func (m *Module) adminTemplates(c *gin.Context) {
	var rows []WorkflowTemplateAdminDTO
	err := visibleTemplates(m.db(c), c).Table("wf_templates AS w").Select(`w.*,coalesce(s.total,0) AS instance_count,coalesce(s.running,0) AS running_count`).
		Joins(`LEFT JOIN (SELECT template_code,count(*) AS total,count(*) FILTER (WHERE status='RUNNING') AS running
 FROM wf_instances GROUP BY template_code) s ON s.template_code=w.code`).Order("w.sort_order,w.code").Find(&rows).Error
	finish(c, rows, err)
}

func validateTemplate(t Template) error {
	if !templateCodePattern.MatchString(t.Code) || strings.TrimSpace(t.Name) == "" || !validHours(t.SLAHours) {
		return errInvalid
	}
	switch t.TimeoutAction {
	case "none", "remind", "auto_escalate":
	default:
		return errInvalid
	}
	keys := map[string]bool{}
	for _, f := range t.FormSchema {
		if strings.TrimSpace(f.Key) == "" || keys[f.Key] || strings.TrimSpace(f.Label) == "" {
			return errInvalid
		}
		keys[f.Key] = true
		switch f.Type {
		case "text", "textarea", "number", "select", "date", "switch":
		default:
			return errInvalid
		}
	}
	_, err := snapshot(t, Person{})
	return err
}

// 只接收可编辑字段。局部更新保留未提交的设置，节点和表单按数组整体替换。
func bindTemplate(c *gin.Context, t *Template) error {
	input := struct {
		*Template
		Nodes      *[]Node      `json:"nodes"`
		FormSchema *[]FormField `json:"formSchema"`
	}{Template: t}
	code, builtin, version, feature := t.Code, t.IsBuiltin, t.Version, t.FeatureKey
	if c.ShouldBindJSON(&input) != nil {
		return errInvalid
	}
	if input.Nodes != nil {
		t.Nodes = *input.Nodes
	}
	if input.FormSchema != nil {
		t.FormSchema = *input.FormSchema
	}
	t.Name = strings.TrimSpace(t.Name)
	if code != "" {
		t.Code, t.FeatureKey = code, feature
	}
	for j := range t.Nodes {
		t.Nodes[j].Status = ""
	}
	t.IsBuiltin, t.Version = builtin, version+1
	return validateTemplate(*t)
}

func (m *Module) saveTemplate(action string) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := shared.CurrentUser(c)
		t := Template{Enabled: true, AllowSelfSelectCC: true, TimeoutAction: "remind", FormSchema: []FormField{}}
		code := c.Param("code")
		err := m.db(c).Transaction(func(tx *gorm.DB) error {
			if action != "create" {
				if err := visibleTemplates(tx, c).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&t, "code=?", code).Error; err != nil {
					return err
				}
			}
			switch action {
			case "delete":
				var running bool
				if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM wf_instances WHERE template_code=? AND status='RUNNING')", code).Scan(&running).Error; err != nil {
					return err
				}
				if t.IsBuiltin || running {
					return errDisableInstead
				}
				if err := tx.Delete(&t).Error; err != nil {
					return err
				}
			case "clone":
				var overrides struct{ Code, Name string }
				if c.Request.ContentLength != 0 && c.ShouldBindJSON(&overrides) != nil {
					return errInvalid
				}
				t.Code = strings.TrimSpace(overrides.Code)
				if t.Code == "" {
					t.Code = "wf_" + strings.ReplaceAll(uuid.NewString(), "-", "")
				}
				if !templateCodePattern.MatchString(t.Code) {
					return errInvalid
				}
				t.Name += "（副本）"
				if name := strings.TrimSpace(overrides.Name); name != "" {
					t.Name = name
				}
				t.IsBuiltin = false
				t.Version = 1
			default:
				if err := bindTemplate(c, &t); err != nil {
					return err
				}
			}
			if action != "delete" {
				t.UpdatedBy, t.UpdatedAt = u.ID, time.Now().UTC()
				if action == "update" {
					if err := tx.Model(&t).Select("*").Updates(&t).Error; err != nil {
						return err
					}
				} else {
					q := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&t)
					if q.Error != nil {
						return q.Error
					}
					if q.RowsAffected == 0 {
						return errDuplicateCode
					}
				}
			}
			detail := map[string]any{"name": t.Name, "version": t.Version, "enabled": t.Enabled, "hidden": t.Hidden}
			if action == "clone" {
				detail["sourceCode"] = code
			}
			return org.AppendAudit(tx, u, "workflow", "template."+action, t.Code, detail, c.ClientIP())
		})
		if errors.Is(err, errDuplicateCode) || errors.Is(err, errDisableInstead) {
			response.BadRequest(c, err.Error())
			return
		}
		if action == "delete" && err == nil {
			response.OK(c, gin.H{"deleted": true, "code": code})
			return
		}
		finish(c, t, err)
	}
}
