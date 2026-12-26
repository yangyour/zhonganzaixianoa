package methodology

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"path/filepath"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

// The browser sends a quotation ID, never the authoritative total.
func (s service) syncQuotation(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var in struct {
		QuotationID string `json:"quotationId"`
	}
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid("请检查报价单")
	}
	if _, err := activeIndex(p); err != nil {
		return nil, err
	}
	var amount json.Number
	var matched bool
	a, err := s.latest(tx, u, p.ID)
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	if in.QuotationID != "" && (a == nil || a.ID != in.QuotationID) {
		return nil, invalid("报价单已变化，请刷新")
	}
	if a != nil {
		amount, matched = a.SalesTotal, true
	} else {
		err = tx.Raw(`SELECT coalesce(sum(i.subtotal),p.expected_amount),count(i.id)>0 FROM sal_projects p
            LEFT JOIN sal_project_products i ON i.project_id=p.id WHERE p.id=? GROUP BY p.id`, p.ID).Row().Scan(&amount, &matched)
		if err != nil {
			return nil, err
		}
	}
	if matched {
		if err := tx.Table("sal_projects").Where("id=?", p.ID).Updates(map[string]any{"expected_amount": amount, "updated_at": time.Now()}).Error; err != nil {
			return nil, err
		}
		if err := logChange(tx, p.ID, u.ID, "sync_quotation", amount.String()); err != nil {
			return nil, err
		}
	}
	wan := new(big.Rat).Quo(decimal(amount), big.NewRat(10000, 1))
	return gin.H{"projectId": p.ID, "matched": matched, "syncedAmountYuan": amount, "syncedAmountWan": json.Number(wan.FloatString(2))}, nil
}

func (s service) uploadAttachment(c *gin.Context) {
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	db := s.deps.DB.WithContext(ctx)
	projectID := c.Param("id")
	var visible project
	if err := s.projects(db, u).Select("p.id").Where("p.id=?", projectID).Take(&visible).Error; err != nil {
		reply(c, nil, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 33<<20)
	header, err := c.FormFile("file")
	if err != nil || header.Size <= 0 || header.Size > 32<<20 {
		response.BadRequest(c, "请选择 32 MB 以内的非空附件")
		return
	}
	file, err := header.Open()
	if err != nil {
		reply(c, nil, err)
		return
	}
	defer file.Close()
	if s.deps.MinIO == nil || s.deps.Cfg == nil || s.deps.Cfg.MinioBucket != "zhonganoa-files" {
		response.ServerError(c, "附件存储不可用")
		return
	}
	bucket := s.deps.Cfg.MinioBucket
	id := uuid.NewString()
	key := "sales/attachments/" + id
	name := filepath.Base(header.Filename)
	if _, err = s.deps.MinIO.PutObject(ctx, bucket, key, file, header.Size, minio.PutObjectOptions{ContentType: "application/octet-stream"}); err != nil {
		reply(c, nil, err)
		return
	}
	var at time.Time
	// Re-check ownership under lock after the upload, without holding the lock during I/O.
	err = db.Transaction(func(tx *gorm.DB) error {
		if _, err := s.lockProject(tx, u, projectID); err != nil {
			return err
		}
		return tx.Raw(`INSERT INTO sal_project_attachments (id,project_id,object_key,file_name,size_bytes,uploaded_by)
            VALUES (?,?,?,?,?,?) RETURNING uploaded_at`, id, projectID, key, name, header.Size, u.ID).Row().Scan(&at)
	})
	if err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if e := s.deps.MinIO.RemoveObject(cleanup, bucket, key, minio.RemoveObjectOptions{}); e != nil {
			_ = c.Error(e)
		}
		reply(c, nil, err)
		return
	}
	size := fmt.Sprintf("%d KB", max(1, (header.Size+512)/1024))
	if header.Size > 1<<20 {
		size = fmt.Sprintf("%.1f MB", float64(header.Size)/(1<<20))
	}
	response.OK(c, gin.H{"id": id, "name": name, "size": size, "uploadedAt": at, "uploader": u.Name})
}
