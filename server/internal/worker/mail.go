package worker

import (
	"context"
	"strings"
	"time"

	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/org"
)

// 持久化待发记录与站内通知一起提交，邮件慢或服务重启不阻塞 AMQP 确认。
func mailLoop(ctx context.Context, db *gorm.DB) {
	for ctx.Err() == nil {
		work, stop := context.WithTimeout(ctx, 12*time.Second)
		found, err := sendNext(work, db.WithContext(work))
		stop()
		if found && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func sendNext(ctx context.Context, db *gorm.DB) (bool, error) {
	var job struct{ ID, Target, EventType, Detail string }
	err := db.Transaction(func(tx *gorm.DB) error {
		r := tx.Raw(`SELECT id,target,event_type,detail FROM sys_notification_deliveries WHERE status='pending' AND channel='email'
 ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&job)
		if r.Error != nil || r.RowsAffected == 0 {
			return r.Error
		}
		var settings org.Settings
		if err := tx.Select("general").First(&settings, 1).Error; err != nil {
			return err
		}
		notify, _ := settings.General["notify"].(map[string]any)
		status, detail := "skipped", "邮件通知已关闭"
		if notify["email"] == true {
			var addr string
			q := tx.Table("sys_users").Select("email").Where("id=? AND status='active'", job.Target)
			if id, ok := strings.CutPrefix(job.Target, "stakeholder:"); ok {
				q = tx.Table("del_pmp_stakeholders").Select("email").Where("id=?", id)
			}
			if job.EventType == "renewal.reminder" {
				addr = job.Target
			} else if err := q.Scan(&addr).Error; err != nil {
				return err
			}
			subject := map[string]string{"workflow.approved": "流程已通过", "workflow.urge": "审批催办", "workflow.cc": "有新的传阅", "commerce.urge": "合同催办", "wecom.ticket.reply": "工单有新回复", "delivery.kickoff": "项目启动会通知"}[job.EventType]
			if job.EventType == "renewal.reminder" {
				subject = job.Detail
			}
			status, detail = "failed", "请检查收件地址和邮件服务设置"
			// 在外层事务超时前结束网络请求，以便写回失败结果。
			sendCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
			defer cancel()
			if subject != "" && org.SendNotificationMail(sendCtx, settings, addr, subject) == nil {
				status, detail = "sent", ""
			}
		}
		return tx.Exec("UPDATE sys_notification_deliveries SET status=?,detail=? WHERE id=?", status, detail, job.ID).Error
	})
	return job.ID != "", err
}
