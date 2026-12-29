package workflow

import (
	"errors"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

var ErrReviewForbidden = errors.New("无权处理该审批任务")
var ErrReviewClosed = errors.New("审批任务已变更，请刷新后重试")

// ReviewCommerceTask 只办理当前用户的一条待办。复用审批引擎的委托、会签、版本校验和终审回写。
func ReviewCommerceTask(tx *gorm.DB, deps *shared.Deps, u *shared.AuthUser, kind, bizID, decision, comment string) (string, error) {
	if (kind != "salesContract" && kind != "projectLoan") || (decision != "approve" && decision != "reject") {
		return "", errInvalid
	}
	if rbac.MenuDenied(deps.Perm, u, "workflow-center", "wf-core", "wf-todo") {
		return "", ErrReviewForbidden
	}
	q := tx.Table("wf_tasks t").Joins("JOIN wf_instances i ON i.id=t.instance_id").
		Where("i.related_biz_type=? AND i.related_biz_id=? AND i.status='RUNNING' AND t.task_type='APPROVE' AND t.state='PENDING' AND t.node_index=i.current_node_index", kind, bizID)
	if !u.IsAdmin {
		aliases := userAliases(u)
		q = q.Where(canHandle, aliases, aliases)
	}
	var t Task
	err := q.Select("t.*").Order("t.created_at,t.id").Take(&t).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		if !u.IsAdmin {
			return "", ErrReviewForbidden
		}
		return "", ErrReviewClosed
	}
	if err != nil {
		return "", err
	}
	s := Service{deps}
	err = s.apply(tx, u, t.InstanceID, t.ID, ActionRequest{Action: decision, Comment: comment, Version: t.Version}, "")
	if errors.Is(err, errForbidden) {
		return "", ErrReviewForbidden
	}
	if errors.Is(err, errConflict) {
		return "", ErrReviewClosed
	}
	return t.InstanceID, err
}

// PublishReview 在业务事务提交后投递已落库的审批事件。
func PublishReview(deps *shared.Deps, id string) {
	if id != "" {
		(&Service{deps}).publish(id)
	}
}
