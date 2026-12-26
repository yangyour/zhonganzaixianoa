package workflow

import (
	"encoding/json"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

// 合同建单会将 relatedBizId 换成合同 ID，项目仍保留在表单中。
func checkLinkedProject(tx *gorm.DB, deps *shared.Deps, u *shared.AuthUser, r *StartRequest) error {
	var form struct {
		LinkedProjectID string `json:"linkedProjectId"`
	}
	if json.Unmarshal(r.FormData, &form) != nil {
		return errInvalid
	}
	id := form.LinkedProjectID
	if r.RelatedBizType == "project" {
		if r.RelatedBizID == "" || id != "" && id != r.RelatedBizID {
			return errInvalid
		}
		id = r.RelatedBizID
	}
	if id == "" {
		return nil
	}
	if strings.TrimSpace(id) == "" {
		return errInvalid
	}
	if r.RelatedBizType == "" && r.RelatedBizID == "" {
		r.RelatedBizType, r.RelatedBizID = "project", id
	}
	ctx := tx.Statement.Context
	if deps.Perm == nil || deps.Features == nil || !deps.Features.IsEnabled(ctx, "sales.projects") || !deps.Perm.HasAction(ctx, u, "sales.projects", "view") {
		return errForbidden
	}
	// 与销售项目查询使用相同的数据范围。持有共享锁直至发起事务提交，避免同时交接。
	q := deps.Perm.ApplyDataScope(tx.Table("sal_projects"), u, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id",
		PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
	})
	var project struct{ ID string }
	return q.Clauses(clause.Locking{Strength: "SHARE"}).Select("id").Where("id=?", id).Take(&project).Error
}
