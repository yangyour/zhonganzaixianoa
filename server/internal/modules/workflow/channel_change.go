package workflow

import (
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

// 仅接受项目模块同一事务内写入的完整申请，防止通用流程入口改写目标渠道。
func bindChannelChange(tx *gorm.DB, u *shared.AuthUser, r *StartRequest) error {
	if r.TemplateCode != "wf_channel_change" || r.RelatedBizID == "" {
		return errInvalid
	}
	var project struct{ ID string }
	err := tx.Table("sal_projects").Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").
		Where("channel_change->>'id'=? AND channel_change->>'applicantId'=? AND channel_change=?::jsonb", r.RelatedBizID, u.ID, string(r.FormData)).Take(&project).Error
	if err != nil {
		return err
	}
	var count int64
	if err := tx.Model(&Instance{}).Where("related_biz_type='channelChange' AND related_biz_id=?", r.RelatedBizID).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return errConflict
	}
	return nil
}

func finishChannelChange(tx *gorm.DB, i *Instance) error {
	if i.Status == "RUNNING" {
		return nil
	}
	if i.TemplateCode != "wf_channel_change" || i.RelatedBizType != "channelChange" {
		return errInvalid
	}
	var row struct{ ID, ChannelID, ToID, FromID string }
	err := tx.Table("sal_projects").Clauses(clause.Locking{Strength: "UPDATE"}).
		Select("id,channel_id,channel_change->>'toChannelId' AS to_id,channel_change->>'fromChannelId' AS from_id").
		Where("channel_change->>'id'=?", i.RelatedBizID).Take(&row).Error
	if err != nil {
		return err
	}
	changes := map[string]any{"channel_change": nil}
	if i.Status == "APPROVED" {
		if row.FromID != row.ChannelID {
			return errConflict
		}
		var p struct{ Name, Level string }
		if row.ToID != "" {
			if err := tx.Table("chn_partners").Clauses(clause.Locking{Strength: "SHARE"}).Select("name,level").Where("id=? AND status<>'已冻结' AND coop_stage<>'公海渠道'", row.ToID).Take(&p).Error; err != nil {
				return err
			}
		}
		changes["channel_id"], changes["channel_name"], changes["channel_level"] = row.ToID, p.Name, p.Level
	}
	return tx.Table("sal_projects").Where("id=?", row.ID).Updates(changes).Error
}

// 每次仅处理当前登录人名下的一个待办。会签、转交和终审均通过原流程引擎。
func ReviewChannelChange(db *gorm.DB, deps *shared.Deps, u *shared.AuthUser, id, action string) (string, error) {
	var i Instance
	svc := &Service{deps: deps}
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("related_biz_type='channelChange' AND related_biz_id=? AND status='RUNNING'", id).Take(&i).Error; err != nil {
			return err
		}
		var task Task
		if err := tx.Where("instance_id=? AND assignee_id IN ? AND state='PENDING' AND task_type='APPROVE'", i.ID, userAliases(u)).Take(&task).Error; err != nil {
			return err
		}
		if err := svc.apply(tx, u, i.ID, task.ID, ActionRequest{Action: action, Comment: "渠道变更审批"}, ""); err != nil {
			return err
		}
		return tx.Take(&i, "id=?", i.ID).Error
	})
	if err == nil {
		svc.publish(i.ID)
	}
	return i.Status, err
}
