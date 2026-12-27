package methodology

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const (
	voucherBucket = "zhonganoa-files"
	voucherPrefix = "sales/price-vouchers/"
	voucherLimit  = 32 << 20
)

var errVoucherStorage = errors.New("批文未上传，请检查存储设置")

type voucherInfo struct {
	ValidUntil  string `json:"validUntil,omitempty"`
	Name        string `json:"name"`
	Size        int64  `json:"size"`
	ContentType string `json:"contentType"`
}

func (s service) mayAttach(db *gorm.DB, u *shared.AuthUser, owner string) bool {
	return (u.IsAdmin || sameUserAlias(u, owner)) &&
		s.deps.Perm.HasAction(db.Statement.Context, u, "field", "unmaskAmount") &&
		s.deps.Perm.HasAction(db.Statement.Context, u, "sales.priceApproval", "submitPrice")
}

func (s service) showVouchers(db *gorm.DB, u *shared.AuthUser, a *Approval, owner string) {
	if len(a.Payments) == 0 {
		return
	}
	canRead := s.deps.Perm.HasAction(db.Statement.Context, u, "data", "download")
	canWrite := (a.Status == "pending" || a.Status == "draft") && s.mayAttach(db, u, owner)
	for i := range a.Payments {
		p := &a.Payments[i]
		p.CanUploadVoucher = canWrite && p.ObjectKey == ""
		if canRead && p.validVoucher() {
			p.Voucher = &voucherInfo{Name: p.VoucherName, Size: p.VoucherSize, ContentType: p.VoucherType}
		}
	}
}

func (p Payment) validVoucher() bool {
	id, err := uuid.Parse(strings.TrimPrefix(p.ObjectKey, voucherPrefix))
	return err == nil && p.ObjectKey == voucherPrefix+id.String() && p.VoucherSize > 0 && p.VoucherSize <= voucherLimit &&
		p.VoucherName != "" && (p.VoucherType == "image/png" || p.VoucherType == "image/jpeg" || p.VoucherType == "application/pdf")
}

// 保留无附件报价的 JSON 接口。随单上传只使用此次请求中的付款行序号，不接受对象路径。
func bindPriceQuote(c *gin.Context, in any) (map[string][]*multipart.FileHeader, error) {
	if c.ContentType() != "multipart/form-data" {
		return nil, c.ShouldBindJSON(in)
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, voucherLimit+(1<<20))
	if err := c.Request.ParseMultipartForm(4 << 20); err != nil {
		return nil, err
	}
	form := c.Request.MultipartForm
	if len(form.Value["quote"]) != 1 || len(form.File) == 0 {
		return nil, invalid("缺少报价或批文")
	}
	return form.File, json.Unmarshal([]byte(form.Value["quote"][0]), in)
}

func (s service) uploadQuoteFiles(c *gin.Context, db *gorm.DB, u *shared.AuthUser, projectID string, payments []Payment, files map[string][]*multipart.FileHeader) error {
	var p project
	if err := s.projects(db, u).Select("p.id,p.owner_id").Where("p.id=?", projectID).Take(&p).Error; err != nil {
		return err
	}
	if !s.mayAttach(db, u, p.OwnerID) {
		return denied
	}
	var dates struct{ Payments, PurchaseLines []struct{ ValidUntil string } }
	if err := json.Unmarshal([]byte(c.PostForm("quote")), &dates); err != nil {
		return invalid("请检查批文有效期")
	}
	if dates.Payments == nil {
		dates.Payments = dates.PurchaseLines
	}
	var total int64
	for key, parts := range files {
		index, err := strconv.Atoi(strings.TrimPrefix(key, "voucher-"))
		if err != nil || index < 0 || index >= len(payments) || key != "voucher-"+strconv.Itoa(index) || len(parts) != 1 {
			return invalid("请核对批文与付款明细")
		}
		total += parts[0].Size
		if total > voucherLimit {
			return invalid("批文合计不能超过 32 MB")
		}
		if index < len(dates.Payments) && dates.Payments[index].ValidUntil != "" {
			until := dates.Payments[index].ValidUntil
			if _, err := time.Parse(time.DateOnly, until); err != nil {
				return invalid("请检查批文有效期")
			}
			payments[index].Voucher = &voucherInfo{ValidUntil: until}
		}
		if err := s.storePriceFile(c, u, &payments[index], parts[0]); err != nil {
			return err
		}
	}
	return nil
}

func (s service) voucherStorageReady() bool {
	return s.deps.MinIO != nil && s.deps.Cfg != nil && s.deps.Cfg.MinioBucket == voucherBucket
}

func (s service) storePriceFile(c *gin.Context, u *shared.AuthUser, p *Payment, h *multipart.FileHeader) error {
	if h.Size <= 0 || h.Size > voucherLimit {
		return invalid("请选择 32 MB 以内的非空批文")
	}
	f, err := h.Open()
	if err != nil {
		return err
	}
	defer f.Close()
	var buf [512]byte
	n, err := io.ReadFull(f, buf[:])
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return err
	}
	typ := http.DetectContentType(buf[:n])
	name := filepath.Base(strings.ReplaceAll(h.Filename, "\\", "/"))
	ext := strings.ToLower(filepath.Ext(name))
	if !(typ == "image/png" && ext == ".png" || typ == "image/jpeg" && (ext == ".jpg" || ext == ".jpeg") || typ == "application/pdf" && ext == ".pdf") {
		return invalid("请选择 PNG、JPEG 或 PDF 批文")
	}
	if _, err = f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	if !s.voucherStorageReady() {
		return errVoucherStorage
	}
	key := voucherPrefix + uuid.NewString()
	info, err := s.deps.MinIO.PutObject(c.Request.Context(), voucherBucket, key, f, h.Size, minio.PutObjectOptions{ContentType: typ})
	if err != nil {
		_ = c.Error(err)
		return errVoucherStorage
	}
	now := time.Now()
	p.ObjectKey, p.VoucherName, p.VoucherType, p.VoucherSize = key, name, typ, h.Size
	p.VoucherUploadedAt, p.VoucherUploadedBy = &now, u.ID
	if info.Size != h.Size {
		return errors.New("批文保存不完整")
	}
	return nil
}

// 仅在本次新对象未能绑定付款行时清理，不能将历史付款行传入。
func (s service) removePriceUploads(c *gin.Context, uploads []Payment) {
	for _, p := range uploads {
		if !p.validVoucher() {
			continue
		}
		ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 5*time.Second)
		err := s.deps.MinIO.RemoveObject(ctx, voucherBucket, p.ObjectKey, minio.RemoveObjectOptions{})
		cancel()
		if err != nil {
			_ = c.Error(err)
		}
	}
}

func (s service) pricePayment(c *gin.Context, db *gorm.DB, write bool) (Approval, Payment, error) {
	var a Approval
	var p Payment
	u := shared.CurrentUser(c)
	id, err := strconv.ParseInt(c.Param("payment"), 10, 64)
	if err != nil || id <= 0 {
		return a, p, gorm.ErrRecordNotFound
	}
	if !s.deps.Perm.HasAction(db.Statement.Context, u, "field", "unmaskAmount") {
		return a, p, denied
	}
	if err := s.visibleApprovals(db, u).Where("a.id=?", c.Param("id")).Take(&a).Error; err != nil {
		return a, p, err
	}
	if !u.IsAdmin && !sameUserAlias(u, a.ProjectOwner) && !a.Reviewer {
		return a, p, denied
	}
	if write {
		if !s.mayAttach(db, u, a.ProjectOwner) {
			return a, p, denied
		}
		if a.Status != "pending" && a.Status != "draft" {
			return a, p, invalid("审批已结束")
		}
	}
	if err := db.Table("sal_price_purchase_payments").Where("approval_id=? AND id=?", a.ID, id).Take(&p).Error; err != nil {
		return a, p, err
	}
	if write && p.ObjectKey != "" {
		return a, p, invalid("本行已上传批文")
	}
	return a, p, nil
}

func (s service) uploadPriceVoucher(c *gin.Context) {
	u := shared.CurrentUser(c)
	db := s.deps.DB.WithContext(c.Request.Context())
	a, p, err := s.pricePayment(c, db, true)
	if err != nil {
		reply(c, nil, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, voucherLimit+(1<<20))
	if c.Request.ParseMultipartForm(4<<20) != nil || len(c.Request.MultipartForm.File) != 1 || len(c.Request.MultipartForm.File["file"]) != 1 {
		response.BadRequest(c, "请选择一份批文")
		return
	}
	until := strings.TrimSpace(c.PostForm("validUntil"))
	if _, err := time.Parse(time.DateOnly, until); until != "" && err != nil {
		response.BadRequest(c, "请检查批文有效期")
		return
	}
	var upload Payment
	err = s.storePriceFile(c, u, &upload, c.Request.MultipartForm.File["file"][0])
	if err == nil {
		// 与报价审批、签约使用同一项目锁。上传期间不持锁，写入前重新检查状态、权限与归属。
		err = db.Transaction(func(tx *gorm.DB) error {
			if _, err := s.lockProject(tx, u, a.ProjectID); err != nil {
				return err
			}
			current, _, err := s.pricePayment(c, tx, true)
			if err != nil {
				return err
			}
			if current.ProjectID != a.ProjectID {
				return denied
			}
			res := tx.Table("sal_price_purchase_payments").Where("approval_id=? AND id=? AND object_key=''", a.ID, p.ID).
				Updates(map[string]any{"object_key": upload.ObjectKey, "voucher_name": upload.VoucherName, "voucher_size": upload.VoucherSize, "voucher_type": upload.VoucherType, "voucher_uploaded_by": u.ID, "voucher_uploaded_at": upload.VoucherUploadedAt})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != 1 {
				return invalid("本行已上传批文")
			}
			return saveVoucherExpiry(tx, p.ID, until)
		})
	}
	if err != nil {
		s.removePriceUploads(c, []Payment{upload})
		reply(c, nil, err)
		return
	}
	out := gin.H{"approvalId": a.ID, "paymentId": c.Param("payment"), "uploaded": true}
	if s.deps.Perm.HasAction(c.Request.Context(), u, "data", "download") {
		out["voucher"] = voucherInfo{ValidUntil: until, Name: upload.VoucherName, Size: upload.VoucherSize, ContentType: upload.VoucherType}
	}
	response.OK(c, out)
}

func (s service) downloadPriceVoucher(c *gin.Context) {
	ctx := c.Request.Context()
	_, p, err := s.pricePayment(c, s.deps.DB.WithContext(ctx), false)
	if err != nil {
		reply(c, nil, err)
		return
	}
	if !p.validVoucher() {
		response.NotFound(c, "未找到批文")
		return
	}
	if !s.voucherStorageReady() {
		response.ServerError(c, "批文存储不可用")
		return
	}
	obj, err := s.deps.MinIO.GetObject(ctx, voucherBucket, p.ObjectKey, minio.GetObjectOptions{})
	if err != nil {
		reply(c, nil, err)
		return
	}
	defer obj.Close()
	stat, err := obj.Stat()
	if err != nil || stat.Size != p.VoucherSize || stat.ContentType != p.VoucherType {
		response.ServerError(c, "批文读取失败")
		return
	}
	c.DataFromReader(http.StatusOK, p.VoucherSize, p.VoucherType, obj, map[string]string{
		"Content-Disposition": mime.FormatMediaType("attachment", map[string]string{"filename": p.VoucherName}),
		"Cache-Control":       "private, no-store", "X-Content-Type-Options": "nosniff",
	})
}

// 随单上传要等付款行生成主键后，在同一事务内保存有效期。
func (p *Payment) AfterCreate(tx *gorm.DB) error {
	if p.Voucher == nil || !p.validVoucher() {
		return nil
	}
	until := p.Voucher.ValidUntil
	p.Voucher = nil
	return saveVoucherExpiry(tx, p.ID, until)
}

func saveVoucherExpiry(tx *gorm.DB, id int64, until string) error {
	if until == "" {
		return nil
	}
	return tx.Exec("INSERT INTO sal_price_vouchers(payment_id,valid_until) VALUES (?,?::date) ON CONFLICT(payment_id) DO UPDATE SET valid_until=excluded.valid_until", id, until).Error
}
