package delivery

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
	ruleservice "zhonganoa-server/internal/modules/analytics"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

const portalBucket = "zhonganoa-files"

var tailPattern = regexp.MustCompile(`^[0-9]{4}$`)
var errUsed = errors.New("链接已使用")
var errPhone = errors.New("手机尾号不匹配")
var errStorage = errors.New("回执暂时无法保存")

type portalToken struct {
	TokenHash, Scene, BizID, CustomerID, ContactPhoneTail, CreatedBy string
	ExpiresAt                                                        time.Time
	UsedAt                                                           *time.Time
}
type portalSource struct {
	CustomerID, CustomerName, BizNo, Title, Vendor, SNCode, Items string
}
type portalAction struct {
	PhoneTail, SignatureDataURL, Remark, FaultType, FaultDesc, Urgency, ContactPhone string
	SignerName                                                                       string `binding:"required,max=48"`
	Ratings                                                                          struct{ ResponseSpeed, TechSkill, ServiceAttitude, DeliveryQuality, OverallValue int }
}

func digest(b []byte) string { sum := sha256.Sum256(b); return hex.EncodeToString(sum[:]) }
func newToken() (string, string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", "", err
	}
	raw := base64.RawURLEncoding.EncodeToString(b[:])
	return raw, digest([]byte(raw)), nil
}
func needsSignature(scene string) bool { return scene == "outbound_sign" || scene == "pmp_accept" }
func portalFeature(scene string) (string, string) {
	switch scene {
	case "pmp_accept", "csat_review":
		return "consign.pmpDelivery", "accept"
	case "outbound_sign":
		return "commerce.purchase", "stockOut"
	case "asset_repair":
		return "consign.ticket400", "create"
	}
	return "", ""
}

// 只投影客户可见字段。内部发码按真实单据校验数据范围，外部访问再按绑定客户复核。
func (h handler) source(db *gorm.DB, t portalToken, u *shared.AuthUser) (portalSource, error) {
	var out portalSource
	var q *gorm.DB
	switch t.Scene {
	case "outbound_sign":
		q = db.Table("com_outbound_orders o").Joins("JOIN com_sales_contracts c ON c.id=o.contract_id").Where("o.id=? AND o.signed_at IS NULL", t.BizID).
			Select(`c.customer_id,c.customer_name,coalesce(nullif(o.logistics_no,''),o.id) AS biz_no,'设备到货签收' AS title,
 (SELECT jsonb_agg(jsonb_build_object('name',o.product_name,'snCode',sn,'qty',1)) FROM jsonb_array_elements_text(o.sn_codes_json) sn)::text AS items`)
		if u != nil {
			q = h.Perm.ApplyDataScope(q, u, shared.ScopeColumns{OwnerCol: "c.owner_id", SalesCol: "c.owner_id", PreSalesCol: "c.owner_id", AfterSalesCol: "c.owner_id", CollabArrayCol: "c.collaborators", DeptCol: "c.dept_id"})
		}
	case "asset_repair":
		q = db.Table("crm_customer_assets").Where("id=?", t.BizID).Select("customer_id,customer_name,id AS biz_no,'设备报修' AS title,vendor_brand AS vendor,sn_code")
		if u != nil {
			customers := h.Perm.ApplyDataScope(db.Table("crm_customers"), u, shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", DeptCol: "dept_id", CollabArrayCol: "collaborators"})
			q = q.Where("customer_id IN (?)", customers.Select("id"))
		}
	case "pmp_accept", "csat_review":
		q = db.Model(&order{})
		if u != nil {
			q = scoped(db, h.Perm, u)
		}
		q = q.Where("id=?", t.BizID)
		if t.Scene == "pmp_accept" {
			q = q.Where("pmp_stage='收尾' AND coalesce(checklist_json->>'acceptanceSigned','false')<>'true'").Select("customer_id,customer_name,order_no AS biz_no,'项目终验' AS title")
		} else {
			q = q.Where("pmp_stage IN ('评价','完成') AND NOT EXISTS (SELECT FROM del_customer_reviews WHERE order_id=del_pmp_orders.id)").Select("customer_id,customer_name,order_no AS biz_no,'服务评价' AS title")
		}
	default:
		return out, gorm.ErrRecordNotFound
	}
	if err := q.Take(&out).Error; err != nil {
		return out, err
	}
	if out.CustomerID == "" || t.CustomerID != "" && out.CustomerID != t.CustomerID {
		return out, gorm.ErrRecordNotFound
	}
	return out, nil
}
func (h handler) portalDB(c *gin.Context) *gorm.DB {
	return h.DB.WithContext(c.Request.Context()).Session(&gorm.Session{Logger: logger.Discard})
}

func (h handler) issuePortal(c *gin.Context) {
	u := shared.CurrentUser(c)
	if u == nil || u.ID == "" {
		response.Unauthorized(c, "请先登录")
		return
	}
	var in struct {
		Scene, BizID, CustomerID, ContactPhoneTail string
		ExpiresInHours                             int `binding:"min=0,max=720"`
	}
	if !bind(c, &in) {
		return
	}
	// 对外接受 PMP 评价场景名，存储沿用 060 的评价类型。
	if in.Scene == "pmp_review" {
		in.Scene = "csat_review"
	}
	feature, action := portalFeature(in.Scene)
	if feature == "" || in.BizID == "" {
		response.BadRequest(c, "请选择关联单据")
		return
	}
	if !h.allowed(c, feature, action) || in.Scene == "asset_repair" && !h.Features.IsEnabled(c.Request.Context(), "basics.asset") {
		response.Forbidden(c, "无权生成链接")
		return
	}
	if in.ExpiresInHours == 0 {
		in.ExpiresInHours = 72
	}
	raw, hash, e := newToken()
	if e != nil {
		fail(c, e)
		return
	}
	t := portalToken{TokenHash: hash, Scene: in.Scene, BizID: in.BizID, CustomerID: in.CustomerID, CreatedBy: u.ID, ExpiresAt: time.Now().UTC().Add(time.Duration(in.ExpiresInHours) * time.Hour)}
	db := h.portalDB(c)
	src, e := h.source(db, t, u)
	if e != nil {
		fail(c, e)
		return
	}
	t.CustomerID = src.CustomerID
	if needsSignature(t.Scene) {
		// 尾号只能用来选择已登记的联系人，不能由发码人任意指定。
		q := db.Table("crm_customer_contacts").Where("customer_id=? AND phone ~ '[0-9]{4}$' AND status NOT IN ('离职','停用','已离职')", t.CustomerID)
		if in.ContactPhoneTail != "" {
			q = q.Where("right(phone,4)=?", in.ContactPhoneTail)
		}
		var phone struct{ Tail string }
		e = q.Select("right(phone,4) AS tail").Order("is_primary DESC,id").Take(&phone).Error
		if errors.Is(e, gorm.ErrRecordNotFound) {
			response.BadRequest(c, "请核对客户联系人手机")
			return
		}
		if e != nil {
			fail(c, e)
			return
		}
		t.ContactPhoneTail = phone.Tail
	}
	if e = db.Table("pub_portal_tokens").Create(&t).Error; e != nil {
		fail(c, e)
		return
	}
	scheme := "http"
	if c.Request.TLS != nil || c.GetHeader("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	c.Header("Cache-Control", "no-store")
	response.OK(c, gin.H{"token": raw, "url": scheme + "://" + c.Request.Host + "/p/" + raw, "expiresAt": t.ExpiresAt, "scene": t.Scene})
}
func portalDetail(t portalToken, s portalSource) gin.H {
	out := gin.H{"scene": t.Scene, "bizId": t.BizID, "bizNo": s.BizNo, "title": s.Title, "customerName": s.CustomerName, "requirePhoneTail": needsSignature(t.Scene), "expiresAt": t.ExpiresAt, "status": "pending"}
	if s.Items != "" {
		out["items"] = json.RawMessage(s.Items)
	}
	if t.Scene == "asset_repair" {
		out["snCode"] = s.SNCode
		out["vendor"] = s.Vendor
	}
	return out
}

func (h handler) portal(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Header("Referrer-Policy", "no-referrer")
	raw := c.Param("token")
	if len(raw) != 43 {
		response.NotFound(c, "链接无效")
		return
	}
	hash := digest([]byte(raw))
	post := c.Request.Method == http.MethodPost
	var in portalAction
	if post && h.Redis != nil && h.Cfg != nil && h.Cfg.RedisKeyPrefix == "zhonganoa:" {
		ctx := c.Request.Context()
		key := h.RedisKey("portal:" + hash + ":" + digest([]byte(c.ClientIP())))
		pipe := h.Redis.TxPipeline()
		count := pipe.Incr(ctx, key)
		pipe.Expire(ctx, key, 10*time.Minute)
		if _, e := pipe.Exec(ctx); e != nil || count.Val() > 10 {
			response.Fail(c, 429, 42901, "请稍后再试")
			return
		}
	}
	if post {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
		if !bind(c, &in) {
			return
		}
		in.SignerName = strings.TrimSpace(in.SignerName)
		if in.SignerName == "" {
			response.BadRequest(c, "请填写姓名")
			return
		}
	}
	var out gin.H
	var uploaded string
	ctx := c.Request.Context()
	err := h.portalDB(c).Transaction(func(tx *gorm.DB) error {
		q := tx.Table("pub_portal_tokens").Where("token_hash=? AND expires_at>clock_timestamp()", hash)
		if post {
			q = q.Clauses(clause.Locking{Strength: "UPDATE"})
		}
		var t portalToken
		if err := q.Take(&t).Error; err != nil {
			return err
		}
		if t.UsedAt != nil {
			return errUsed
		}
		feature, _ := portalFeature(t.Scene)
		if h.Features == nil || !h.Features.IsEnabled(ctx, feature) {
			return gorm.ErrRecordNotFound
		}
		src, err := h.source(tx, t, nil)
		if err != nil {
			return err
		}
		if !post {
			out = portalDetail(t, src)
			return nil
		}
		if needsSignature(t.Scene) {
			if !tailPattern.MatchString(in.PhoneTail) || subtle.ConstantTimeCompare([]byte(in.PhoneTail), []byte(t.ContactPhoneTail)) != 1 {
				return errPhone
			}
		}
		now := time.Now().UTC()
		no := "RCP-" + uuid.NewString()
		evidence, _ := json.Marshal([]any{no, t.Scene, t.BizID, t.CustomerID, src.BizNo, src.Items, in, now})
		fingerprint := digest(evidence)
		out = gin.H{"receiptNo": no, "scene": t.Scene, "bizNo": src.BizNo, "customerName": src.CustomerName, "signerName": in.SignerName, "signedAt": now, "verifyHash": fingerprint, "summary": src.Title + "已提交"}
		if needsSignature(t.Scene) {
			pdf, err := receiptPDF(in.SignatureDataURL, []string{src.Title + "回执", src.CustomerName, src.BizNo, "签署人 " + in.SignerName, now.Format(time.RFC3339), no, "SHA-256", fingerprint[:32], fingerprint[32:]})
			if err != nil {
				return err
			}
			if h.MinIO == nil {
				return errStorage
			}
			key := "portal/" + no + ".pdf"
			if _, err = h.MinIO.PutObject(ctx, portalBucket, key, bytes.NewReader(pdf), int64(len(pdf)), minio.PutObjectOptions{ContentType: "application/pdf"}); err != nil {
				return errStorage
			}
			uploaded = key
		}
		if err = h.commitPortal(tx, t, in, out); err != nil {
			return err
		}
		r := tx.Exec("UPDATE pub_portal_tokens SET used_at=?,signer_name=?,signature_pdf_key=? WHERE token_hash=? AND used_at IS NULL AND expires_at>clock_timestamp()", now, in.SignerName, uploaded, hash)
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected != 1 {
			return errUsed
		}
		return nil
	})
	if err != nil && uploaded != "" {
		cleanup, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = h.MinIO.RemoveObject(cleanup, portalBucket, uploaded, minio.RemoveObjectOptions{})
	}
	switch {
	case err == nil:
		response.OK(c, out)
	case errors.Is(err, errUsed):
		response.Fail(c, 409, 40901, err.Error())
	case errors.Is(err, errPhone):
		response.Forbidden(c, err.Error())
	case errors.Is(err, errStorage):
		response.Fail(c, 503, 50301, err.Error())
	default:
		fail(c, err)
	}
}

func (h handler) commitPortal(tx *gorm.DB, t portalToken, in portalAction, out gin.H) error {
	var r *gorm.DB
	switch t.Scene {
	case "outbound_sign":
		r = tx.Exec("UPDATE com_outbound_orders SET signed_at=now() WHERE id=? AND signed_at IS NULL AND contract_id IN (SELECT id FROM com_sales_contracts WHERE customer_id=?)", t.BizID, t.CustomerID)
	case "pmp_accept":
		// 签字只完成客户终验，后续复核和结单继续走原有 PMP 流程。
		var accepted struct{ ContractID string }
		r = tx.Raw(`UPDATE del_pmp_orders SET checklist_json=jsonb_set(checklist_json,'{acceptanceSigned}','true'),updated_at=now()
 WHERE id=? AND customer_id=? AND pmp_stage='收尾' AND coalesce(checklist_json->>'acceptanceSigned','false')<>'true'
 RETURNING CASE WHEN order_type='DELIVERY' THEN contract_id ELSE '' END AS contract_id`, t.BizID, t.CustomerID).Scan(&accepted)
		if r.Error == nil && r.RowsAffected == 1 && accepted.ContractID != "" {
			var linked struct{ ID string }
			if e := tx.Table("com_sales_contracts").Select("id").Where("id=? AND customer_id=?", accepted.ContractID, t.CustomerID).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&linked).Error; e != nil {
				return e
			}
			return commerce.UnlockMilestonesByEvent(tx, linked.ID, "on_pmp_final")
		}
	case "csat_review":
		v := in.Ratings
		scores := Ratings{Timeliness: v.ResponseSpeed, Recommendation: v.OverallValue, ProblemSolving: v.DeliveryQuality, Expertise: v.TechSkill, Attitude: v.ServiceAttitude, Comment: in.Remark}
		for _, n := range []int{v.ResponseSpeed, v.TechSkill, v.ServiceAttitude, v.DeliveryQuality, v.OverallValue} {
			if n < 1 || n > 5 {
				return inputError("请完成五项评分")
			}
		}
		var o order
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id=? AND customer_id=? AND pmp_stage IN ('评价','完成')", t.BizID, t.CustomerID).Take(&o).Error; err != nil {
			return err
		}
		r = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&review{ID: uuid.NewString(), OrderID: t.BizID, Ratings: scores, AvgScore: scores.average()})
		out["avgScore"] = scores.average()
	case "asset_repair":
		if strings.TrimSpace(in.FaultDesc) == "" {
			return inputError("请填写故障现象")
		}
		severity := "常规"
		if in.Urgency == "紧急" {
			severity = "高优"
		} else if in.Urgency == "特急" {
			severity = "紧急"
		}
		id := uuid.NewString()
		no, e := ruleservice.NextBusinessNumber(tx, "ticket_400", "400-"+strings.ToUpper(strings.ReplaceAll(id, "-", "")), time.Now())
		if e != nil {
			return e
		}
		var rules struct {
			SLAByPriority []struct {
				Priority        string
				ResponseMinutes int
				ResolveHours    float64
			}
		}
		if e = ruleservice.LoadBusinessRule(tx, "serviceticket", &rules); e != nil {
			return e
		}
		minutes, hours := 120, 24.0
		if severity == "紧急" {
			minutes, hours = 15, 4
		} else if severity == "高优" {
			minutes, hours = 30, 8
		}
		for _, v := range rules.SLAByPriority {
			if v.Priority == severity && v.ResponseMinutes > 0 && v.ResolveHours > 0 {
				minutes, hours = v.ResponseMinutes, v.ResolveHours
				break
			}
		}
		r = tx.Exec(`INSERT INTO srv_tickets_400(id,ticket_no,customer_id,customer_name,vendor_brand,sn_code,service_end,warranty_status,source,severity,title,description,response_deadline_at,resolve_deadline_at)
 SELECT ?,?,customer_id,customer_name,vendor_brand,sn_code,service_end,CASE WHEN service_end<current_date THEN '已过保' WHEN service_start>current_date THEN '未生效' ELSE '在保' END,'SN反查',?,?,?,now()+?*interval '1 minute',now()+?*interval '1 hour'
 FROM crm_customer_assets WHERE id=? AND customer_id=?`, id, no, severity, "扫码报修 "+in.FaultType, in.FaultDesc+"\n"+in.SignerName+" "+in.ContactPhone, minutes, hours, t.BizID, t.CustomerID)
		out["ticketNo"] = no
	default:
		return gorm.ErrRecordNotFound
	}
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return errUsed
	}
	return nil
}

func receiptPDF(data string, lines []string) ([]byte, error) {
	const bad = inputError("请重新手写签名")
	encoded, ok := strings.CutPrefix(data, "data:image/png;base64,")
	if !ok {
		return nil, bad
	}
	b, e := base64.StdEncoding.DecodeString(encoded)
	if e != nil {
		return nil, bad
	}
	cfg, e := png.DecodeConfig(bytes.NewReader(b))
	if e != nil || cfg.Width > 4096 || cfg.Height > 2048 || cfg.Width*cfg.Height > 4000000 {
		return nil, bad
	}
	img, e := png.Decode(bytes.NewReader(b))
	if e != nil {
		return nil, bad
	}
	canvas := image.NewGray(img.Bounds())
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(canvas, canvas.Bounds(), img, image.Point{}, draw.Over)
	ink := 0
	for _, v := range canvas.Pix {
		if v < 225 {
			ink++
		}
	}
	if ink < 8 {
		return nil, bad
	}
	var pixels, content, doc bytes.Buffer
	w := zlib.NewWriter(&pixels)
	w.Write(canvas.Pix)
	w.Close()
	for i, line := range lines {
		fmt.Fprintf(&content, "BT /F 12 Tf 55 %d Td <", 780-i*36)
		for _, unit := range utf16.Encode([]rune(line)) {
			fmt.Fprintf(&content, "%04X", unit)
		}
		content.WriteString("> Tj ET\n")
	}
	scale := min(460/float64(cfg.Width), 190/float64(cfg.Height))
	fmt.Fprintf(&content, "q %.2f 0 0 %.2f 55 160 cm /Sig Do Q\n", scale*float64(cfg.Width), scale*float64(cfg.Height))
	doc.WriteString("%PDF-1.4\n")
	objs := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 4 0 R >> /XObject << /Sig 6 0 R >> >> /Contents 7 0 R >>",
		"<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [5 0 R] >>",
		"<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> >>",
		fmt.Sprintf("<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length %d >>\nstream\n%s\nendstream", cfg.Width, cfg.Height, pixels.Len(), pixels.Bytes()),
		fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", content.Len(), content.Bytes()),
	}
	var offsets []int
	for i, obj := range objs {
		offsets = append(offsets, doc.Len())
		fmt.Fprintf(&doc, "%d 0 obj\n%s\nendobj\n", i+1, obj)
	}
	start := doc.Len()
	fmt.Fprintf(&doc, "xref\n0 %d\n0000000000 65535 f \n", len(objs)+1)
	for _, off := range offsets {
		fmt.Fprintf(&doc, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&doc, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objs)+1, start)
	return doc.Bytes(), nil
}
