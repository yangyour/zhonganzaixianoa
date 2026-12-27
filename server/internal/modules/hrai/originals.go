package hrai

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const (
	originalBucket = "zhonganoa-files"
	originalLimit  = 10 << 20
)

type originalFile struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Vendor        string    `json:"vendor,omitempty"`
	CertificateID string    `json:"certificateId,omitempty"`
	SizeBytes     int64     `json:"sizeBytes"`
	Digest        string    `json:"-"`
	UploadedAt    time.Time `json:"uploadedAt"`
}

func (f originalFile) key() string { return "hr/originals/" + f.ID }

func (m module) registerOriginals(core *gin.RouterGroup) {
	for _, kind := range []string{"candidates", "employees"} {
		group := core.Group("/"+kind+"/:id/originals", func(c *gin.Context) {
			c.Header("Cache-Control", "private, no-store")
			u := shared.CurrentUser(c)
			if !isHR(u) && (kind == "candidates" || c.Param("id") != u.ID || c.Request.Method != http.MethodGet) {
				c.Abort()
				response.Forbidden(c, "无权访问该档案原件")
				return
			}
			if !isHR(u) {
				var active int64
				err := m.db(c).Table("hr_employee_archives").Where("id=? AND status='active'", u.ID).Count(&active).Error
				if err != nil || active != 1 {
					c.Abort()
					response.Forbidden(c, "无权访问该档案原件")
					return
				}
			}
			c.Next()
		})
		files := func(c *gin.Context) *gorm.DB {
			col := "employee_id"
			if kind == "candidates" {
				col = "candidate_id"
			}
			return m.db(c).Table("hr_original_files").Where(col+"=?", c.Param("id"))
		}
		group.GET("", func(c *gin.Context) {
			rows := []originalFile{}
			err := files(c).Order("uploaded_at DESC,id").Find(&rows).Error
			result(c, rows, err)
		})
		group.GET("/:file", func(c *gin.Context) {
			var f originalFile
			if err := files(c).Where("id=?", c.Param("file")).Take(&f).Error; err != nil {
				result(c, nil, err)
				return
			}
			m.downloadOriginal(c, f)
		})
		group.POST("", func(c *gin.Context) { m.uploadOriginal(c, kind == "candidates") })
	}
}

// 只按原件下载，不在 OA 域中打开用户上传的内容。
func validOriginal(name string, data []byte) bool {
	if name == "" || len(name) > 255 || strings.ContainsAny(name, "/\\\r\n\x00") || len(data) == 0 {
		return false
	}
	kind := http.DetectContentType(data)
	switch strings.ToLower(path.Ext(name)) {
	case ".pdf":
		return kind == "application/pdf"
	case ".jpg", ".jpeg":
		return kind == "image/jpeg"
	case ".png":
		return kind == "image/png"
	case ".doc":
		return bytes.HasPrefix(data, []byte{0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1})
	case ".docx":
		z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if err != nil {
			return false
		}
		for _, entry := range z.File {
			if entry.Name == "word/document.xml" {
				return true
			}
		}
	}
	return false
}

// 上传前检查目标，写入后在录用或离职使用的同一把行锁下再次检查。
func originalTarget(db *gorm.DB, candidate bool, id string, f originalFile, lock bool) error {
	if lock {
		db = db.Clauses(clause.Locking{Strength: "UPDATE"}).Session(&gorm.Session{})
	}
	if candidate {
		if f.CertificateID != "" {
			return errInvalid
		}
		var item struct{ Status, VendorCerts string }
		if err := db.Table("hr_candidates").Select("status,vendor_certs::text").Where("id=?", id).Take(&item).Error; err != nil {
			return err
		}
		if item.Status == "onboarded" || item.Status == "rejected" {
			return errConflict
		}
		if f.Vendor != "" && !slices.Contains(parseStringSlice(item.VendorCerts), f.Vendor) {
			return errInvalid
		}
		return nil
	}
	if f.Vendor != "" {
		return errInvalid
	}
	var row struct{ ID string }
	if err := db.Table("hr_employee_archives").Select("id").Where("id=? AND status='active'", id).Take(&row).Error; err != nil {
		return err
	}
	if f.CertificateID != "" {
		var cert struct{ ID string }
		return db.Table("hr_employee_certificates").Select("id").Where("id=? AND employee_id=?", f.CertificateID, id).Take(&cert).Error
	}
	return nil
}

func (m module) originalStorage(c *gin.Context) bool {
	if m.MinIO == nil || m.Cfg == nil || m.Cfg.MinioBucket != originalBucket {
		response.ServerError(c, "原件存储暂不可用")
		return false
	}
	return true
}

func (m module) uploadOriginal(c *gin.Context, candidate bool) {
	if !m.originalStorage(c) {
		return
	}
	id := c.Param("id")
	ctx := c.Request.Context()
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, originalLimit+(64<<10))
	header, err := c.FormFile("file")
	if err != nil || header.Size <= 0 || header.Size > originalLimit || len(c.Request.MultipartForm.File["file"]) != 1 {
		response.BadRequest(c, "请选择一个 10 MB 以内的非空文件")
		return
	}
	f := originalFile{ID: uuid.NewString(), Name: strings.TrimSpace(header.Filename), SizeBytes: header.Size, Vendor: strings.TrimSpace(c.PostForm("vendor")), CertificateID: c.PostForm("certificateId")}
	db := m.db(c)
	if e := originalTarget(db, candidate, id, f, false); e != nil {
		result(c, nil, e)
		return
	}
	src, err := header.Open()
	if err != nil {
		result(c, nil, err)
		return
	}
	defer src.Close()
	data, err := io.ReadAll(src)
	if err != nil || int64(len(data)) != f.SizeBytes || !validOriginal(f.Name, data) {
		response.BadRequest(c, "请检查文件内容与格式")
		return
	}
	f.Digest = fmt.Sprintf("%x", sha256.Sum256(data))
	key := shared.TenantObjectKey(shared.TenantOf(c), f.key())
	info, err := m.MinIO.PutObject(ctx, originalBucket, key, bytes.NewReader(data), f.SizeBytes, minio.PutObjectOptions{ContentType: "application/octet-stream"})
	if err != nil {
		response.ServerError(c, "原件上传失败")
		return
	}
	duplicate := false
	err = db.Transaction(func(tx *gorm.DB) error {
		if info.Size != f.SizeBytes {
			return io.ErrShortWrite
		}
		if e := originalTarget(tx, candidate, id, f, true); e != nil {
			return e
		}
		var cand, emp any
		q := tx.Table("hr_original_files").Where("digest=?", f.Digest)
		if candidate {
			cand = id
			q = q.Where("candidate_id=? AND vendor=?", id, f.Vendor)
		} else {
			emp = id
			q = q.Where("employee_id=? AND coalesce(certificate_id,'')=?", id, f.CertificateID)
		}
		var existing originalFile
		r := q.Limit(1).Find(&existing)
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected > 0 {
			duplicate = true
			f = existing
			return nil
		}
		return tx.Raw(`INSERT INTO hr_original_files(id,candidate_id,employee_id,certificate_id,vendor,name,size_bytes,digest,uploaded_by)
            VALUES(?,?,?,nullif(?,''),?,?,?,?,?) RETURNING uploaded_at`, f.ID, cand, emp, f.CertificateID, f.Vendor, f.Name, f.SizeBytes, f.Digest, shared.CurrentUser(c).ID).Row().Scan(&f.UploadedAt)
	})
	if err != nil || duplicate {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if e := m.MinIO.RemoveObject(cleanup, originalBucket, key, minio.RemoveObjectOptions{}); e != nil {
			_ = c.Error(e)
		}
	}
	if err == nil && duplicate {
		// 去重命中只说明存在数据库记录，旧对象缺失时不能提示已归档。
		if _, e := m.readOriginal(ctx, f); e != nil {
			response.ServerError(c, "原件校验失败")
			return
		}
	}
	result(c, f, err)
}

func (m module) downloadOriginal(c *gin.Context, f originalFile) {
	if !m.originalStorage(c) {
		return
	}
	data, err := m.readOriginal(c.Request.Context(), f)
	if err != nil {
		response.ServerError(c, "原件读取失败")
		return
	}
	c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": f.Name}))
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, "application/octet-stream", data)
}

func (m module) readOriginal(ctx context.Context, f originalFile) ([]byte, error) {
	obj, err := m.MinIO.GetObject(ctx, originalBucket, shared.TenantObjectKey(database.ContextTenant(ctx), f.key()), minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	defer obj.Close()
	data, err := io.ReadAll(io.LimitReader(obj, originalLimit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) != f.SizeBytes || fmt.Sprintf("%x", sha256.Sum256(data)) != f.Digest {
		return nil, errConflict
	}
	return data, nil
}
