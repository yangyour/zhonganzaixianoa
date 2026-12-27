package hrai

import (
	"context"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const knowledgeBackfillLimit = 16

var knowledgeBackfillOnce sync.Once

func (m module) backfillLocalKnowledge() {
	ctx, cancel := context.WithTimeout(context.Background(), 75*time.Second)
	defer cancel()
	// 历史知识只能发往宿主机固定地址。禁用代理和跳转，也不读取自定义模型地址。
	client := localVectorClient()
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
	return m.fillBatch(ctx, client, db, nil)
}

func localVectorClient() *http.Client {
	return &http.Client{Transport: &http.Transport{Proxy: nil}, Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func (m module) fillBatch(ctx context.Context, client *http.Client, db *gorm.DB, after *string) (int, int, error) {
	const table = "ai_knowledge_entries"
	var entries []struct{ ID, Title, Content string }
	q := db.Table(table).Select("id,title,content").Where("embedding IS NULL AND trim(title)<>'' AND trim(content)<>''")
	if after == nil {
		q = q.Order("created_at,id")
	} else {
		if *after != "" {
			q = q.Where("id>?", *after)
		}
		q = q.Order("id")
	}
	if err := q.Limit(knowledgeBackfillLimit).Find(&entries).Error; err != nil {
		return 0, 0, err
	}
	if after != nil && len(entries) > 0 {
		*after = entries[len(entries)-1].ID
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

type reindexResult struct {
	Processed int   `json:"processed"`
	Failed    int   `json:"failed"`
	Remaining int64 `json:"remaining"`
}

func (m module) reindexKnowledge(c *gin.Context) {
	client := localVectorClient()
	defer client.CloseIdleConnections()
	stats, err := m.reindex(c.Request.Context(), client)
	result(c, stats, err)
}

func (m module) reindex(ctx context.Context, client *http.Client) (reindexResult, error) {
	db := m.DB.WithContext(ctx).Session(&gorm.Session{Logger: logger.Discard})
	var stats reindexResult
	q := db.Table("ai_knowledge_entries")
	if !db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		err := q.Count(&stats.Remaining).Error
		stats.Failed = int(stats.Remaining)
		return stats, err
	}
	// 按主键翻页，向量服务失败或内容已变更的记录不会卡住后续批次。
	after := ""
	for {
		n, updated, err := m.fillBatch(ctx, client, db, &after)
		if err != nil {
			return stats, err
		}
		stats.Processed += updated
		stats.Failed += n - updated
		if n < knowledgeBackfillLimit {
			break
		}
	}
	err := q.Where("embedding IS NULL").Count(&stats.Remaining).Error
	return stats, err
}
