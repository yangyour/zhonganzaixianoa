package methodology

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/synergy"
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
	a, err := s.latest(tx, u, p.ID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, invalid("暂无可同步的报价单")
	}
	if err != nil {
		return nil, err
	}
	if a == nil || a.ID != in.QuotationID {
		return nil, invalid("报价单已变化，请刷新")
	}
	if err := copyQuotationEquipment(tx, p.ID, a); err != nil {
		return nil, err
	}
	amount := a.SalesTotal
	if err := tx.Table("sal_projects").Where("id=?", p.ID).Updates(map[string]any{"expected_amount": amount, "updated_at": time.Now()}).Error; err != nil {
		return nil, err
	}
	if err := logChange(tx, p.ID, u.ID, "sync_quotation", amount.String()); err != nil {
		return nil, err
	}
	wan := new(big.Rat).Quo(decimal(amount), big.NewRat(10000, 1))
	return gin.H{"projectId": p.ID, "matched": true, "quotationId": a.ID, "syncedAmountYuan": amount, "syncedAmountWan": json.Number(wan.FloatString(2))}, nil
}

// The caller holds the project row lock. Copy only sales-facing values.
func copyQuotationEquipment(tx *gorm.DB, projectID string, a *Approval) error {
	if len(a.Items) == 0 {
		return invalid("报价单缺少设备明细")
	}
	if err := tx.Exec("DELETE FROM sal_project_products WHERE project_id=?", projectID).Error; err != nil {
		return err
	}
	result := tx.Exec(`INSERT INTO sal_project_products
        (id,project_id,line_no,vendor_brand,product_model,product_name,quantity,unit_price,subtotal,
        is_strategic,is_gift,list_price,tax_rate,service_years)
        SELECT 'quote-item:'||id,?,row_number() OVER (ORDER BY id),vendor_brand,product_model,
            coalesce(nullif(product_line,''),product_model),quantity,sales_unit_price,
            CASE WHEN is_gift THEN 0 ELSE sales_unit_price*quantity END,
            is_strategic,is_gift,list_price,tax_rate*100,service_years
        FROM sal_price_approval_items WHERE approval_id=?`, projectID, a.ID)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != int64(len(a.Items)) {
		return invalid("报价单明细已变化，请刷新")
	}
	// Preserve first appearance order for the primary vendor. Fail the entire
	// transaction if the stored total does not agree with the copied lines.
	result = tx.Exec(`UPDATE sal_projects SET vendor_brands_json=(
        SELECT coalesce(jsonb_agg(vendor_brand ORDER BY first_line),'[]'::jsonb) FROM (
            SELECT vendor_brand,min(line_no) first_line FROM sal_project_products
            WHERE project_id=? AND vendor_brand<>'' GROUP BY vendor_brand
        ) b
    ) WHERE id=? AND (SELECT sum(subtotal) FROM sal_project_products WHERE project_id=?)=?::numeric`, projectID, projectID, projectID, a.SalesTotal)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return invalid("报价总额与设备明细不一致")
	}
	return nil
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

func (s service) attachments(_ *gin.Context, tx *gorm.DB, _ *shared.AuthUser, p project) (any, error) {
	var rows []struct {
		ID         string    `json:"id"`
		Name       string    `json:"name"`
		SizeBytes  int64     `json:"sizeBytes"`
		UploadedAt time.Time `json:"uploadedAt"`
	}
	err := tx.Table("sal_project_attachments").Select("id,file_name AS name,size_bytes,uploaded_at").Where("project_id=?", p.ID).Order("uploaded_at DESC,id").Find(&rows).Error
	return rows, err
}

func (s service) downloadAttachment(c *gin.Context) {
	ctx := c.Request.Context()
	var row struct {
		ObjectKey, FileName string
		SizeBytes           int64
	}
	db := s.deps.DB.WithContext(ctx)
	allowed := s.projects(db, shared.CurrentUser(c)).Select("p.id").Where("p.id=?", c.Param("id"))
	err := db.Table("sal_project_attachments").Select("object_key,file_name,size_bytes").Where("id=? AND project_id IN (?)", c.Param("file"), allowed).Take(&row).Error
	if err != nil {
		reply(c, nil, err)
		return
	}
	if s.deps.MinIO == nil || s.deps.Cfg == nil || s.deps.Cfg.MinioBucket != "zhonganoa-files" || row.ObjectKey != "sales/attachments/"+c.Param("file") {
		response.ServerError(c, "附件存储不可用")
		return
	}
	obj, err := s.deps.MinIO.GetObject(ctx, s.deps.Cfg.MinioBucket, row.ObjectKey, minio.GetObjectOptions{})
	if err != nil {
		reply(c, nil, err)
		return
	}
	defer obj.Close()
	stat, err := obj.Stat()
	if err != nil || stat.Size != row.SizeBytes {
		response.ServerError(c, "附件读取失败")
		return
	}
	c.DataFromReader(http.StatusOK, row.SizeBytes, "application/octet-stream", obj, map[string]string{
		"Content-Disposition": mime.FormatMediaType("attachment", map[string]string{"filename": row.FileName}),
		"Cache-Control":       "private, no-store", "X-Content-Type-Options": "nosniff",
	})
}

// 日报按当前账号和项目精确匹配，避免同一客户的其他项目或他人的日报混入。
func (s service) reports(_ *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var rows []struct {
		ID       string `json:"id"`
		Date     string `json:"date"`
		Owner    string `json:"owner"`
		WorkType string `json:"workType"`
		Plan     string `json:"plan"`
		Result   string `json:"result"`
	}
	err := tx.Table("syn_daily_reports").Select("id,to_char(report_date,'YYYY-MM-DD') AS date,owner_name AS owner,work_type,plan_content AS plan,result_content AS result").Where("source_project_id=? AND owner_id=?", p.ID, u.ID).Order("report_date DESC").Find(&rows).Error
	return rows, err
}

type followLog struct {
	ID              string `json:"id"`
	Stage           string `json:"stage"`
	Date            string `json:"date"`
	Operator        string `json:"operator"`
	Strategy        string `json:"strategy"`
	Plan            string `json:"plan"`
	Content         string `json:"content"`
	SyncDailyReport bool   `json:"syncDailyReport"`
}

// withProject 已锁定项目。日报、当前策略和跟进记录共同提交，重试按请求编号回读。
func (s service) follow(c *gin.Context, tx *gorm.DB, u *shared.AuthUser, p project) (any, error) {
	var in followLog
	if c.ShouldBindJSON(&in) != nil || in.ID == "" || len(in.ID) > 96 {
		return nil, invalid("请检查跟踪记录")
	}
	in.Plan, in.Strategy, in.Content = strings.TrimSpace(in.Plan), strings.TrimSpace(in.Strategy), strings.TrimSpace(in.Content)
	if in.Plan == "" && in.Content == "" && in.Strategy == "" {
		return nil, invalid("请填写跟踪内容")
	}
	ctx := c.Request.Context()
	if in.SyncDailyReport && !s.deps.Features.IsEnabled(ctx, "synergy.dailyReport") {
		return nil, denied
	}
	var prior string
	if err := tx.Table("sal_project_follow_logs").Select("content").Where("project_id=? AND actor_id=? AND request_id=?", p.ID, u.ID, in.ID).Scan(&prior).Error; err != nil {
		return nil, err
	}
	if prior != "" {
		var log followLog
		if err := json.Unmarshal([]byte(prior), &log); err != nil {
			return nil, err
		}
		if log.Plan != in.Plan || log.Content != in.Content || log.Strategy != in.Strategy || log.SyncDailyReport != in.SyncDailyReport {
			return nil, invalid("跟踪记录已提交，请刷新")
		}
		return log, nil
	}
	idx, err := activeIndex(p)
	if err != nil {
		return nil, err
	}
	now := time.Now().In(time.FixedZone("CST", 8*3600))
	in.Date, in.Stage, in.Operator = now.Format(time.DateOnly), stageKeys[idx], u.Name
	if in.SyncDailyReport {
		plan := in.Plan
		if plan == "" {
			plan = in.Content
		}
		if plan == "" {
			return nil, invalid("请填写日报计划")
		}
		deps := *s.deps
		deps.DB = tx
		if _, err := synergy.NewModule(&deps).UpsertFromProjectPlan(ctx, u, p.ID, synergy.ReportInput{Date: in.Date, Plan: plan, CustomerShort: p.CustomerName}); err != nil {
			return nil, err
		}
	}
	patch := map[string]any{"updated_at": now}
	if in.Strategy != "" {
		patch["strategy_plan"] = in.Strategy
	}
	if in.Plan != "" {
		patch["next_plan"] = in.Plan
	}
	if err := tx.Table("sal_projects").Where("id=?", p.ID).Updates(patch).Error; err != nil {
		return nil, err
	}
	raw, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	err = tx.Exec("INSERT INTO sal_project_follow_logs(project_id,actor_id,action,content,request_id) VALUES(?,?,'follow',?,?)", p.ID, u.ID, string(raw), in.ID).Error
	return in, err
}
