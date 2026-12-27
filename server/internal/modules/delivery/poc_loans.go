package delivery

import (
	"context"
	"encoding/json"
	"log"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type loanItem struct {
	SNCode     string `json:"snCode,omitempty"`
	LicenseKey string `json:"licenseKey,omitempty"`
	ExpiryDate string `json:"expiryDate"`
	Returned   bool   `json:"returned"`
}

func validLoan(i loanItem) bool {
	_, err := time.Parse(time.DateOnly, i.ExpiryDate)
	return err == nil && (strings.TrimSpace(i.SNCode) != "" || strings.TrimSpace(i.LicenseKey) != "")
}

func (h handler) loanAccess(c *gin.Context, action string) bool {
	if shared.CurrentUser(c) == nil {
		response.Unauthorized(c, "请先登录")
		return false
	}
	if !h.allowed(c, "consign.pmpDelivery", "view") || !h.Perm.HasAction(c.Request.Context(), shared.CurrentUser(c), "consign.poc", action) {
		response.Forbidden(c, "无权访问借测记录")
		return false
	}
	return true
}
func (h handler) readLoans(c *gin.Context) {
	if !h.loanAccess(c, "view") {
		return
	}
	var row struct{ Items string }
	err := scoped(h.DB.WithContext(c.Request.Context()), h.Perm, shared.CurrentUser(c)).Select("poc_loan_items::text AS items").Where("id=? AND order_type='POC_TEST'", c.Param("id")).Take(&row).Error
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, gin.H{"pocLoanItems": json.RawMessage(row.Items)})
}
func (h handler) saveLoans(c *gin.Context) {
	if !h.loanAccess(c, "edit") {
		return
	}
	var in struct {
		PocLoanItems []loanItem `json:"pocLoanItems" binding:"required,max=100"`
	}
	if !bind(c, &in) {
		return
	}
	for _, i := range in.PocLoanItems {
		if !validLoan(i) {
			response.BadRequest(c, "请填写序列号或授权码及到期日")
			return
		}
	}
	raw, _ := json.Marshal(in.PocLoanItems)
	err := h.change(c, "poc-loans", func(tx *gorm.DB, o *order) error {
		if o.OrderType != "POC_TEST" {
			return inputError("请选择测试单")
		}
		if err := tx.Model(o).Update("poc_loan_items", string(raw)).Error; err != nil {
			return err
		}
		return remindLoans(tx, o.ID)
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, in)
}

// 到期日按北京时间计算，提醒只含单号和日期，不在消息中心公开授权码。
func remindLoans(tx *gorm.DB, id string) error {
	return tx.Exec(`INSERT INTO sys_notifications(id,user_id,category,title,content,biz_type,biz_id,dedupe_key)
 SELECT gen_random_uuid()::text,o.tech_lead_id,'delivery','借测到期提醒',
 o.order_no||' 样机或临时授权到期日 '||(i->>'expiryDate'),'pocLoan',o.id,
 'poc:'||o.id||':'||(i->>'expiryDate')
 FROM del_pmp_orders o CROSS JOIN LATERAL jsonb_array_elements(o.poc_loan_items) i
 WHERE o.order_type='POC_TEST' AND o.tech_lead_id<>'' AND (?='' OR o.id=?)
 AND coalesce(i->>'returned','false')='false'
 AND i->>'expiryDate' <= to_char((now() AT TIME ZONE 'Asia/Shanghai')::date+3,'YYYY-MM-DD')
 ON CONFLICT DO NOTHING`, id, id).Error
}
func (h handler) loanReminders() {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		if h.Features != nil && h.Features.IsEnabled(ctx, "consign.pmpDelivery") {
			if err := remindLoans(h.DB.WithContext(ctx), ""); err != nil {
				log.Print("POC 借测到期提醒未完成")
			}
		}
		cancel()
		<-ticker.C
	}
}
