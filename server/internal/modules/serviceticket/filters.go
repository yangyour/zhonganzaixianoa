package serviceticket

import (
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

// The front end groups several stored states under the same workbench filter.
func filterList[T any](q *gorm.DB, c *gin.Context) *gorm.DB {
	if name := strings.TrimSpace(c.DefaultQuery("customerName", c.Query("customer"))); name != "" && name != "全部" {
		q = q.Where("customer_name = ?", name)
	}
	status := c.Query("status")
	if status == "全部" {
		status = ""
	}
	columns := []string{"customer_name"}
	var item T
	switch any(item).(type) {
	case Ticket:
		q = q.Where("tenant_id=?", ServiceTenant(shared.CurrentUser(c)))
		columns = append(columns, "ticket_no", "sn_code", "vendor_brand", "title", "description", "assignee_name", "COALESCE((SELECT group_name FROM srv_wecom_group_bindings b WHERE b.chat_id=srv_tickets_400.wecom_chat_id AND b.customer_id=srv_tickets_400.customer_id),'')")
		switch status {
		case "处理中":
			q = q.Where("status <> ?", "已关闭")
			status = ""
		case "启动":
			status = "待受理"
		case "执行":
			status = "处理中"
		case "复核":
			status = "待客户确认"
		case "完成":
			status = "已关闭"
		}
		switch source := c.Query("ticketSource"); source {
		case "", "全部":
		case "企业微信群截图":
			q = q.Where("source=?", "企微群截图")
		case "400热线":
			q = q.Where("source IN ?", []string{"400热线", "人工建单", "SN反查"})
		default:
			q = q.Where("source=?", source)
		}
		if brand := c.Query("brand"); brand != "" && brand != "全部" {
			q = q.Where("vendor_brand=?", brand)
		}
	case inspection:
		columns = append(columns, "id", "title", "engineer_name", "report", "brand", "sn_code")
		switch status {
		case "进行中":
			q = q.Where("status <> ?", "已完成")
			status = ""
		case "启动":
			status = "待巡检"
		case "执行":
			status = "巡检中"
		case "完成":
			status = "已完成"
		}
	case binding:
		columns = append(columns, "group_name", "channel_name")
		status = ""
	case mspTicket:
		columns = append(columns, "id", "external_ticket_id", "customer_id", "engineer_name", "title", "event_type", "contract_no", "asset_sn", "product_line")
		if mode := c.Query("serviceMode"); mode != "" && mode != "全部" {
			q = q.Where("service_mode=?", mode)
		}
		switch status {
		case "已闭环":
			q = q.Where("status IN ?", []string{"已闭环", "已完成", "已关闭"})
			status = ""
		case "待响应":
			q = q.Where("status IN ?", []string{"待响应", "待受理", "待派发"})
			status = ""
		case "处理中":
			q = q.Where("status NOT IN ?", []string{"已闭环", "已完成", "已关闭", "待响应", "待受理", "待派发"})
			status = ""
		}
	}
	if status != "" {
		q = q.Where("status=?", status)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		term := "%" + strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(strings.ToLower(kw)) + "%"
		parts := make([]string, 0, len(columns))
		args := make([]any, 0, len(columns))
		for _, col := range columns {
			parts = append(parts, "LOWER("+col+") LIKE ? ESCAPE '!'")
			args = append(args, term)
		}
		q = q.Where(strings.Join(parts, " OR "), args...)
	}
	return q
}
