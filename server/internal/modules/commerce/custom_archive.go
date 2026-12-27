package commerce

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const archiveBucket = "zhonganoa-files"
const maxUpload = 25 << 20

func uploadedFile(c *gin.Context) (string, []byte, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxUpload+(1<<20))
	file, err := c.FormFile("file")
	if err != nil || file.Size <= 0 || file.Size > maxUpload {
		return "", nil, badRequest("请上传不超过 25 MB 的文件")
	}
	src, err := file.Open()
	if err != nil {
		return "", nil, err
	}
	defer src.Close()
	data, err := io.ReadAll(io.LimitReader(src, maxUpload+1))
	if err != nil || len(data) > maxUpload {
		return "", nil, badRequest("文件读取失败或过大")
	}
	return file.Filename, data, nil
}
func validPDF(data []byte) bool {
	return bytes.HasPrefix(data, []byte("%PDF-")) && bytes.Contains(data[max(0, len(data)-1024):], []byte("%%EOF"))
}
func (m module) customArchive(c *gin.Context) {
	name, pdf, err := uploadedFile(c)
	if err != nil {
		reply(c, nil, err)
		return
	}
	if !strings.EqualFold(filepath.Ext(name), ".pdf") || !validPDF(pdf) {
		response.BadRequest(c, "请上传双章 PDF")
		return
	}
	var checks map[string]bool
	if json.Unmarshal([]byte(c.PostForm("legalChecklist")), &checks) != nil || !checks["liabilityCap"] || !checks["ipOwnership"] || !checks["paymentTerms"] || !checks["disputeJurisdiction"] {
		response.BadRequest(c, "请完成法务核验")
		return
	}
	if m.deps.MinIO == nil {
		response.ServerError(c, "文件服务不可用")
		return
	}
	raw, _ := json.Marshal(checks)
	id, u := c.Param("id"), shared.CurrentUser(c)
	f := m.flags(c.Request.Context())
	key := "commerce/seals/custom/" + uuid.NewString() + ".pdf"
	uploaded := false
	now := time.Now()
	err = m.db(c).Transaction(func(tx *gorm.DB) error {
		s, err := m.lock(tx, u, id, "")
		if err != nil {
			return err
		}
		if err = checkSaleApproval(tx, s); err != nil {
			return err
		}
		if s.Sealed {
			return badRequest("合同已签章归档")
		}
		var template string
		if err = tx.Table("com_sales_contracts").Where("id=?", id).Select("contract_template_mode").Row().Scan(&template); err != nil {
			return err
		}
		if template != "party_a_custom" {
			return badRequest("请选择甲方非标合同")
		}
		if err = requireAcknowledgment(tx, u, id); err != nil {
			return err
		}
		if err = verifyPrice(tx, s, f); err != nil {
			return err
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
		defer cancel()
		if _, err = m.deps.MinIO.PutObject(ctx, archiveBucket, key, bytes.NewReader(pdf), int64(len(pdf)), minio.PutObjectOptions{ContentType: "application/pdf"}); err != nil {
			return err
		}
		uploaded = true
		if err = tx.Table("com_sales_contracts").Where("id=?", id).Updates(map[string]any{"countersigned_pdf_key": key, "legal_checklist_json": string(raw), "sealed": true, "sealed_at": now, "sealed_by": u.ID, "signer_name": u.Name, "sealed_pdf_key": key, "seal_template": "party_a_custom", "perforation_seal": false}).Error; err != nil {
			return err
		}
		if err = UnlockMilestonesByEvent(tx, id, "on_sign"); err != nil {
			return err
		}
		return m.progress(tx, u, id, f)
	})
	if err != nil && uploaded {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var n int64
		if e := m.deps.DB.WithContext(ctx).Table("com_sales_contracts").Where("countersigned_pdf_key=?", key).Count(&n).Error; e == nil && n == 0 {
			err = errors.Join(err, m.deps.MinIO.RemoveObject(ctx, archiveBucket, key, minio.RemoveObjectOptions{}))
		}
	}
	reply(c, gin.H{"contractId": id, "fileKey": key, "fileName": name, "uploadedAt": now, "legalChecklist": checks}, err)
}

func (m module) archiveDownload(c *gin.Context) {
	var s contract
	if err := m.scoped(m.db(c), shared.CurrentUser(c)).Select("c.id").Where("c.id=? AND c.countersigned_pdf_key=c.sealed_pdf_key AND c.sealed_pdf_key LIKE 'commerce/seals/custom/%'", c.Param("id")).Take(&s).Error; err != nil {
		reply(c, nil, err)
		return
	}
	m.pdf(c)
}
