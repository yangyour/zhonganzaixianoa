package commerce

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type finding struct {
	RuleCode        string `json:"ruleCode"`
	RuleName        string `json:"ruleName"`
	Severity        string `json:"severity"`
	Locator         string `json:"locator"`
	MatchedExcerpt  string `json:"matchedExcerpt"`
	RiskExplain     string `json:"riskExplain"`
	SuggestedClause string `json:"suggestedClause"`
}
type review struct {
	ID               string          `json:"id"`
	TenantID         string          `json:"-"`
	ContractID       string          `json:"contractId"`
	DraftFileName    string          `json:"draftFileName"`
	DraftFileKey     string          `json:"-"`
	OverallRiskLevel string          `json:"overallRiskLevel"`
	HighRiskCount    int             `json:"highRiskCount"`
	MediumRiskCount  int             `json:"mediumRiskCount"`
	Findings         []finding       `json:"findings" gorm:"column:findings_json;serializer:json"`
	AutoChecklist    map[string]bool `json:"autoChecklist" gorm:"serializer:json"`
	HumanAckNote     string          `json:"humanAckNote"`
	AcknowledgedBy   string          `json:"acknowledgedBy"`
	AcknowledgedAt   *time.Time      `json:"acknowledgedAt"`
	CreatedBy        string          `json:"createdBy"`
	CreatedAt        time.Time       `json:"createdAt"`
}

func (review) TableName() string { return "com_contract_redline_reviews" }

func (m module) reviewContract(db *gorm.DB, u *shared.AuthUser, id string, lock bool) error {
	q := m.scoped(db, u).Select("c.id,c.sealed").Where("c.id=? AND coalesce(to_jsonb(c)->>'tenant_id','default')=?", id, TenantID(u))
	if lock {
		q = q.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	var sale contract
	if err := q.Take(&sale).Error; err != nil {
		return err
	}
	if lock && sale.Sealed {
		return badRequest("合同已签章归档")
	}
	return nil
}
func latestRedline(db *gorm.DB, tenant, id string) (review, error) {
	var r review
	err := db.Where("tenant_id=? AND contract_id=?", tenant, id).Order("created_at DESC,id DESC").Take(&r).Error
	return r, err
}

func requireAcknowledgment(tx *gorm.DB, u *shared.AuthUser, id string) error {
	tenant := TenantID(u)
	cfg, err := loadRedlines(tx, tenant)
	if err != nil {
		return err
	}
	if len(cfg.Rules) == 0 && !cfg.RequireReviewBeforeCustomSeal {
		return nil
	}
	latest, err := latestRedline(tx, tenant, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		if cfg.RequireReviewBeforeCustomSeal {
			return badRequest("请先完成法务审阅")
		}
		return nil
	}
	if err != nil {
		return err
	}
	if !cfg.RequireReviewBeforeCustomSeal && latest.HighRiskCount == 0 {
		return nil
	}
	var n int64
	if err = tx.Table("com_sales_contracts c").Where("c.id=? AND c.draft_file_key=? AND coalesce(to_jsonb(c)->>'tenant_id','default')=?", id, latest.DraftFileKey, tenant).Count(&n).Error; err != nil {
		return err
	}
	if latest.AcknowledgedAt == nil || n != 1 {
		return badRequest("请先确认当前初稿的审阅结果")
	}
	return nil
}

var sensitiveNumbers = regexp.MustCompile(`[0-9０-９][0-9０-９ .,，-]*|[零壹贰叁肆伍陆柒捌玖拾佰仟万亿圆整]+元?`)
var phoneNumber = regexp.MustCompile(`1[3-9][0-9]{9}`)

func (m module) sendReview(c *gin.Context, r review, err error) {
	if err != nil {
		reply(c, nil, err)
		return
	}
	amounts := m.unmasked(c)
	phones := m.deps.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), "field", "unmaskPhone")
	mask := func(s string) string {
		if !amounts {
			return sensitiveNumbers.ReplaceAllString(s, "***")
		}
		if !phones {
			return phoneNumber.ReplaceAllString(s, "***")
		}
		return s
	}
	r.HumanAckNote = mask(r.HumanAckNote)
	r.DraftFileName = mask(r.DraftFileName)
	for i := range r.Findings {
		r.Findings[i].MatchedExcerpt = mask(r.Findings[i].MatchedExcerpt)
	}
	response.OK(c, r)
}
func (m module) latestReview(c *gin.Context) {
	db, u, id := m.db(c), shared.CurrentUser(c), c.Param("id")
	if err := m.reviewContract(db, u, id, false); err != nil {
		reply(c, nil, err)
		return
	}
	r, err := latestRedline(db, TenantID(u), id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.OK(c, nil)
		return
	}
	m.sendReview(c, r, err)
}
func (m module) ackReview(c *gin.Context) {
	var in struct {
		AckNote       string `json:"ackNote"`
		SyncChecklist bool   `json:"syncChecklist"`
	}
	u, id := shared.CurrentUser(c), c.Param("id")
	var r review
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		if e := m.reviewContract(tx, u, id, true); e != nil {
			return e
		}
		if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.AckNote) == "" || len(in.AckNote) > 12000 {
			return badRequest("请填写复核意见")
		}
		var e error
		r, e = latestRedline(tx, TenantID(u), id)
		if e != nil {
			return e
		}
		if r.ID != c.Param("reviewId") {
			return badRequest("请核对最新审阅报告")
		}
		if r.AcknowledgedAt != nil {
			return badRequest("该报告已确认")
		}
		now := time.Now()
		r.HumanAckNote, r.AcknowledgedBy, r.AcknowledgedAt = strings.TrimSpace(in.AckNote), u.ID, &now
		if e = tx.Model(&r).Where("tenant_id=? AND contract_id=?", r.TenantID, id).Select("HumanAckNote", "AcknowledgedBy", "AcknowledgedAt").Updates(&r).Error; e != nil {
			return e
		}
		if in.SyncChecklist {
			raw, _ := json.Marshal(r.AutoChecklist)
			return Changed(tx.Table("com_sales_contracts").Where("id=? AND draft_file_key=?", id, r.DraftFileKey).Update("legal_checklist_json", string(raw)))
		}
		return nil
	})
	m.sendReview(c, r, err)
}

func draftInput(c *gin.Context) (string, []byte, string, error) {
	if c.ContentType() == "multipart/form-data" {
		name, data, err := uploadedFile(c)
		if err != nil {
			return "", nil, "", err
		}
		text, err := draftText(strings.ToLower(filepath.Ext(name)), data)
		return name, data, text, err
	}
	var in struct {
		RawText  string `json:"rawText"`
		FileName string `json:"fileName"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxUpload+(1<<20))
	if c.ShouldBindJSON(&in) != nil || len(in.RawText) > maxUpload {
		return "", nil, "", badRequest("请提交不超过 25 MiB 的合同正文")
	}
	if in.FileName == "" {
		in.FileName = "合同初稿.txt"
	}
	return in.FileName, []byte(in.RawText), in.RawText, nil
}

func (m module) redlineReview(c *gin.Context) {
	db, u, id := m.db(c), shared.CurrentUser(c), c.Param("id")
	if err := m.reviewContract(db, u, id, false); err != nil {
		reply(c, nil, err)
		return
	}
	tenant := TenantID(u)
	cfg, err := loadRedlines(db, tenant)
	if err != nil || !cfg.valid() {
		response.ServerError(c, "请先检查法务红线配置")
		return
	}
	name, data, text, err := draftInput(c)
	if err != nil {
		reply(c, nil, err)
		return
	}
	if strings.TrimSpace(text) == "" || strings.ContainsRune(text, 0) {
		response.BadRequest(c, "未提取到有效正文，请粘贴合同文字")
		return
	}
	if utf8.RuneCountInString(text) > 120000 {
		response.BadRequest(c, "正文超过 12 万字，请分段审阅")
		return
	}
	r := scanRedlines(text, cfg)
	r.ID, r.TenantID, r.CreatedBy, r.ContractID, r.DraftFileName = uuid.NewString(), tenant, u.ID, id, name
	ext := ".txt"
	if c.ContentType() == "multipart/form-data" {
		ext = strings.ToLower(filepath.Ext(name))
	}
	key := "commerce/drafts/" + id + "/" + r.ID + ext
	if tenant != "default" {
		key = "tenants/" + tenant + "/" + key
	}
	r.DraftFileKey = key
	if m.deps.MinIO == nil {
		response.ServerError(c, "文件服务不可用")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()
	if _, err = m.deps.MinIO.PutObject(ctx, archiveBucket, key, bytes.NewReader(data), int64(len(data)), minio.PutObjectOptions{ContentType: "application/octet-stream"}); err != nil {
		reply(c, nil, err)
		return
	}
	err = db.Transaction(func(tx *gorm.DB) error {
		if e := m.reviewContract(tx, u, id, true); e != nil {
			return e
		}
		if e := tx.Create(&r).Error; e != nil {
			return e
		}
		return Changed(tx.Table("com_sales_contracts").Where("id=?", id).Updates(map[string]any{"draft_file_key": key, "legal_checklist_json": nil}))
	})
	if err != nil {
		cleanup, stop := context.WithTimeout(context.Background(), 10*time.Second)
		defer stop()
		var n int64
		if e := m.deps.DB.WithContext(cleanup).Model(&review{}).Where("id=? AND tenant_id=?", r.ID, tenant).Count(&n).Error; e == nil && n == 0 {
			_ = m.deps.MinIO.RemoveObject(cleanup, archiveBucket, key, minio.RemoveObjectOptions{})
		}
	}
	m.sendReview(c, r, err)
}
