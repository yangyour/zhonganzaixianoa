package workflow

import (
	"context"
	"log"
	"strconv"
	"strings"
	"sync"
	"time"

	"gorm.io/gorm"
)

var slaOnce sync.Once

func validHours(hours int) bool { return hours <= int((1<<63-1)/time.Hour) }

func templateHours(db *gorm.DB, hours int) (int, error) {
	if hours > 0 {
		return hours, nil
	}
	var raw string
	if err := db.Table("sys_configs").Select("config_value").Where("config_key=?", "workflow.default_sla_hours").Limit(1).Scan(&raw).Error; err != nil {
		return 0, err
	}
	hours, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || hours <= 0 || !validHours(hours) {
		return 24, nil
	}
	return hours, nil
}

func watchSLA(db *gorm.DB) {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		func() {
			defer func() {
				if recover() != nil {
					log.Print("workflow SLA scan interrupted")
				}
			}()
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			if err := scanSLA(db.WithContext(ctx)); err != nil {
				log.Printf("workflow SLA scan failed: %v", err)
			}
		}()
	}
}

func scanSLA(db *gorm.DB) error {
	// 053 可能尚未执行，未建收件箱时不引用该表。
	var exists bool
	if err := db.Raw("SELECT to_regclass('sys_notifications') IS NOT NULL").Scan(&exists).Error; err != nil || !exists {
		return err
	}
	return db.Exec(`INSERT INTO sys_notifications(id,user_id,category,title,content,biz_type,biz_id,link_path)
 SELECT 'wf-sla-'||t.id,t.assignee_id,'urge','审批已超时',i.title||' · '||t.node_name,
 'workflow',i.id,'/workflow-center/my-unfinished-workitem'
 FROM wf_tasks t JOIN wf_instances i ON i.id=t.instance_id
 JOIN wf_templates w ON w.code=i.template_code
 WHERE t.state='PENDING' AND t.task_type='APPROVE' AND i.status='RUNNING'
 AND t.node_index=i.current_node_index AND i.sla_deadline<now() AND w.timeout_action<>'none'
 ON CONFLICT DO NOTHING`).Error
}
