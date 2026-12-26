package hrai

import (
	"context"
	"log"
	"net/http"
	"sync"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const knowledgeBackfillLimit = 16

var knowledgeBackfillOnce sync.Once

func (m module) backfillLocalKnowledge() {
	ctx, cancel := context.WithTimeout(context.Background(), 75*time.Second)
	defer cancel()
	// 历史知识只能发往宿主机固定地址。禁用代理和跳转，也不读取自定义模型地址。
	client := &http.Client{Transport: &http.Transport{Proxy: nil}, Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	defer client.CloseIdleConnections()
	selected, updated, err := m.fillMissingEmbeddings(ctx, client)
	if err != nil || selected > 0 {
		log.Printf("hrai: knowledge backfill selected=%d updated=%d error=%t", selected, updated, err != nil)
	}
}

// 每次启动只读一个有界批次，逐条推理，不在网络调用期间持有事务或行锁。
func (m module) fillMissingEmbeddings(ctx context.Context, client *http.Client) (int, int, error) {
	db := m.DB.WithContext(ctx).Session(&gorm.Session{Logger: logger.Discard})
	const table = "ai_knowledge_entries"
	if !db.Migrator().HasColumn(table, "embedding") {
		return 0, 0, nil
	}
	var entries []struct{ ID, Title, Content string }
	if err := db.Table(table).Select("id,title,content").
		Where("embedding IS NULL AND trim(title)<>'' AND trim(content)<>''").
		Order("created_at,id").Limit(knowledgeBackfillLimit).Find(&entries).Error; err != nil {
		return 0, 0, err
	}
	updated := 0
	for _, kb := range entries {
		if err := ctx.Err(); err != nil {
			return len(entries), updated, err
		}
		vector := m.requestEmbedding(ctx, kb.Title+" "+kb.Content, localEmbeddingURL, localEmbeddingModel, client)
		if vector == "" {
			continue
		}
		// 编辑、删除或其他进程已写入时，丢弃旧推理结果。
		var value any = vector
		if db.Dialector.Name() == "postgres" {
			value = gorm.Expr("?::text::vector", vector)
		}
		res := db.Table(table).Where("id=? AND title=? AND content=? AND embedding IS NULL", kb.ID, kb.Title, kb.Content).
			UpdateColumn("embedding", value)
		if res.Error != nil {
			return len(entries), updated, res.Error
		}
		updated += int(res.RowsAffected)
	}
	return len(entries), updated, ctx.Err()
}
