package serviceticket

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func (s service) db(c *gin.Context) *gorm.DB      { return s.deps.DB.WithContext(c.Request.Context()) }
func (s service) visible(c *gin.Context) *gorm.DB { return s.scoped(s.db(c), shared.CurrentUser(c)) }

func read(c *gin.Context, v any) bool {
	if c.ShouldBindJSON(v) != nil {
		response.BadRequest(c, "请核对请求内容")
		return false
	}
	return true
}

func fail(c *gin.Context, err error) {
	var bad inputError
	switch {
	case errors.As(err, &bad):
		response.BadRequest(c, bad.Error())
	case errors.Is(err, gorm.ErrRecordNotFound):
		response.NotFound(c, "记录不存在或无权访问")
	case errors.Is(err, errIntegration):
		response.Fail(c, 503, 50301, "外部服务未配置或暂不可用")
	default:
		response.ServerError(c, "处理失败，请稍后重试")
	}
}

func (s service) done(c *gin.Context, id string, data any, err error) {
	if err != nil {
		fail(c, err)
		return
	}
	if s.deps.Audit != nil {
		s.deps.Audit.Record(c.Request.Context(), shared.CurrentUser(c), "serviceticket", c.Request.Method+" "+c.FullPath(), id, nil, c.ClientIP())
	}
	response.OK(c, data)
}

func list[T any](s service, order string) gin.HandlerFunc {
	return func(c *gin.Context) {
		q := filterList[T](s.visible(c), c)
		if id := c.Param("id"); id != "" {
			q = q.Where("id = ?", id)
		}
		if id := c.Query("customerId"); id != "" {
			q = q.Where("customer_id = ?", id)
		}
		if id := c.Query("id"); id != "" {
			q = q.Where("id = ?", id)
		}
		var rows []T
		if err := q.Order(order).Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		if msp, ok := any(rows).([]mspTicket); ok && !shared.Distributor(c.Request.Context()) {
			for i := range msp {
				msp[i].ChannelID = ""
				msp[i].ChannelName = ""
			}
		}
		if tickets, ok := any(rows).([]Ticket); ok && len(tickets) > 0 {
			ids := make([]string, 0, len(tickets))
			chatSet := make(map[string]struct{})
			for i := range tickets {
				tickets[i].reminders()
				ids = append(ids, tickets[i].ID)
				if tickets[i].WecomChatID != "" {
					chatSet[tickets[i].WecomChatID] = struct{}{}
				}
			}
			var replies []reply
			if err := s.db(c).Where("ticket_id IN ?", ids).Order("created_at ASC, id ASC").Find(&replies).Error; err != nil {
				fail(c, err)
				return
			} else {
				byTicket := make(map[string][]reply, len(ids))
				for _, rep := range replies {
					byTicket[rep.TicketID] = append(byTicket[rep.TicketID], rep)
				}
				for i := range tickets {
					if list := byTicket[tickets[i].ID]; len(list) > 0 {
						tickets[i].WecomReplies = list
					}
				}
			}
			if len(chatSet) > 0 {
				chatIDs := make([]string, 0, len(chatSet))
				for cid := range chatSet {
					chatIDs = append(chatIDs, cid)
				}
				var bindings []binding
				if err := s.visible(c).Where("chat_id IN ?", chatIDs).Find(&bindings).Error; err != nil {
					fail(c, err)
					return
				} else {
					groupByChat := make(map[string]string, len(bindings))
					for _, b := range bindings {
						if b.GroupName != "" {
							groupByChat[b.ChatID+"\x00"+b.CustomerID] = b.GroupName
						}
					}
					for i := range tickets {
						if gn := groupByChat[tickets[i].WecomChatID+"\x00"+tickets[i].CustomerID]; gn != "" {
							tickets[i].WecomGroupName = gn
						}
					}
				}
			}
		}
		if c.Param("id") != "" {
			if len(rows) == 0 {
				fail(c, gorm.ErrRecordNotFound)
				return
			}
			response.OK(c, rows[0])
			return
		}
		response.OK(c, rows)
	}
}

func readScreenshot(c *gin.Context) (screenshot, bool) {
	var req struct {
		screenshot
		Priority    string `json:"priority"`
		Msg         string `json:"msg_id"`
		Chat        string `json:"chat_id"`
		SN          string `json:"sn_code"`
		WecomChatID string `json:"wecomChatId"`
		WecomMsgID  string `json:"wecomMsgId"`
	}
	if !read(c, &req) {
		return screenshot{}, false
	}
	if req.MsgID == "" {
		req.MsgID = req.Msg
	}
	if req.ChatID == "" {
		req.ChatID = req.Chat
	}
	if req.ChatID == "" {
		req.ChatID = req.WecomChatID
	}
	if req.MsgID == "" {
		req.MsgID = req.WecomMsgID
	}
	if req.SNCode == "" {
		req.SNCode = req.SN
	}
	if req.Severity == "" {
		req.Severity = req.Priority
	}
	return req.screenshot, true
}

func (s service) preview(c *gin.Context) {
	in, ok := readScreenshot(c)
	if !ok {
		return
	}
	t, err := s.draft(s.db(c), shared.CurrentUser(c), in)
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, t)
}

func (s service) webhook(c *gin.Context) {
	in, ok := readScreenshot(c)
	if !ok {
		return
	}
	t, err := s.receive(s.db(c), nil, in)
	s.done(c, t.ID, t, err)
}

func (s service) create(c *gin.Context) {
	in, ok := readScreenshot(c)
	if !ok {
		return
	}
	db, u := s.db(c), shared.CurrentUser(c)
	var t Ticket
	var err error
	if in.MSPTicketID != "" {
		if !s.deps.Features.IsEnabled(c.Request.Context(), "integration.msp") {
			response.Forbidden(c, "MSP 服务未启用")
			return
		}
		t, err = s.convertMSP(db, u, in.MSPTicketID, in.CustomerID)
		s.done(c, t.ID, t, err)
		return
	}
	if in.Source == "企微群截图" {
		if !s.deps.Features.IsEnabled(c.Request.Context(), "integration.wecomTicket") {
			response.Forbidden(c, "企微工单未启用")
			return
		}
		if strings.TrimSpace(in.MsgID) == "" {
			in.MsgID = strings.TrimSpace(c.GetHeader("Idempotency-Key"))
		}
		if in.MsgID != "" {
			t, err = s.receive(db, u, in)
			s.done(c, t.ID, t, err)
			return
		}
		t, err = s.draft(db, u, in)
	} else {
		if in.Source == "" {
			in.Source = "人工建单"
			if in.SNCode != "" {
				in.Source = "SN反查"
			}
		}
		if in.Source != "人工建单" && in.Source != "400热线" && in.Source != "SN反查" {
			response.BadRequest(c, "工单来源无效")
			return
		}
		if in.Source == "SN反查" && strings.TrimSpace(in.SNCode) == "" {
			response.BadRequest(c, "请输入设备序列号")
			return
		}
		t.TicketInput = in.TicketInput
		t.Title = strings.TrimSpace(t.Title)
		if t.Title == "" {
			response.BadRequest(c, "请填写工单标题")
			return
		}
		err = s.enrich(db, u, &t)
	}
	if err == nil {
		err = insertTicket(db, &t, uuid.NewString())
	}
	s.done(c, t.ID, t, err)
}

func (s service) advance(c *gin.Context) {
	var in struct {
		ID           string   `json:"id"`
		Status       string   `json:"status"`
		WorkHours    *float64 `json:"workHours"`
		AssigneeID   string   `json:"assigneeId"`
		AssigneeName string   `json:"assigneeName"`
	}
	if !read(c, &in) {
		return
	}
	if id := c.Param("id"); id != "" {
		in.ID = id
	}
	if in.ID == "" || !validHours(in.WorkHours) {
		response.BadRequest(c, "请核对工单编号和工时")
		return
	}
	var t Ticket
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		if err := s.scoped(tx, shared.CurrentUser(c)).Where("tenant_id=?", ServiceTenant(shared.CurrentUser(c))).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", in.ID).Take(&t).Error; err != nil {
			return err
		}
		next := map[string]string{"待受理": "处理中", "处理中": "待客户确认", "待客户确认": "已关闭"}[t.Status]
		if next == "" {
			return inputError("工单已关闭")
		}
		in.AssigneeID, in.AssigneeName = strings.TrimSpace(in.AssigneeID), strings.TrimSpace(in.AssigneeName)
		if in.Status != "" && in.Status != t.Status {
			if in.Status != next {
				return inputError("请按顺序推进工单")
			}
			if t.Status == "待受理" && t.FirstRespondedAt == nil {
				now := time.Now()
				t.FirstRespondedAt = &now
			}
			t.Status = next
		} else if in.WorkHours == nil && in.AssigneeID == "" && in.AssigneeName == "" {
			return inputError("请指定负责人、工时或下一阶段")
		}
		if in.WorkHours != nil {
			t.WorkHours = *in.WorkHours
		}
		if in.AssigneeID != "" {
			var employee struct{ Name string }
			if err := tx.Table("sys_users").Select("name").Where("id=? AND status='active'", in.AssigneeID).Take(&employee).Error; err != nil {
				return err
			}
			in.AssigneeName = employee.Name
		}
		if in.AssigneeID != "" || in.AssigneeName != "" {
			t.AssigneeID, t.AssigneeName = in.AssigneeID, in.AssigneeName
		}
		if t.Status == "已关闭" {
			now := time.Now()
			t.ClosedAt = &now
			if t.WorkHours > 0 {
				if err := s.AutoConsumeEntitlement(tx, shared.CurrentUser(c), t.CustomerID, "ticket_400", t.ID, t.WorkHours); err != nil {
					return err
				}
			}
		}
		return tx.Model(&t).Select("status", "work_hours", "assignee_id", "assignee_name", "closed_at", "first_responded_at").Updates(&t).Error
	})
	t.reminders()
	s.done(c, t.ID, t, err)
}

func (s service) bind(c *gin.Context) {
	u := shared.CurrentUser(c)
	if !s.deps.Perm.HasAction(c.Request.Context(), u, "integration.wecomTicket", "bind") {
		response.Forbidden(c, "无权管理群绑定")
		return
	}
	b := binding{Active: true}
	if !read(c, &b) {
		return
	}
	b.ID = uuid.NewString()
	b.ChatID = strings.TrimSpace(b.ChatID)
	if b.ChatID == "" || strings.TrimSpace(b.GroupName) == "" {
		response.BadRequest(c, "请填写群标识和群名称")
		return
	}
	db := s.db(c)
	if err := s.customer(db, u, &b.Customer); err != nil {
		fail(c, err)
		return
	}
	// 绑定迁移时，原客户和新客户都必须在当前用户的数据范围内。
	r := db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "chat_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"group_name", "customer_id", "customer_name", "channel_name", "default_assignee_id", "active"}),
		Where:     clause.Where{Exprs: []clause.Expression{gorm.Expr("srv_wecom_group_bindings.customer_id IN (?)", s.customers(db, u).Select("id"))}},
	}, clause.Returning{}).Create(&b)
	if r.Error == nil && r.RowsAffected == 0 {
		response.Forbidden(c, "无权变更原客户绑定")
		return
	}
	s.done(c, b.ID, b, r.Error)
}

func (s service) replyWecom(c *gin.Context) {
	var in struct {
		Text    string `json:"text"`
		Content string `json:"content"`
		ReplyID string `json:"replyId"`
	}
	if !read(c, &in) {
		return
	}
	if in.Text == "" {
		in.Text = in.Content
	}
	if strings.TrimSpace(in.Text) == "" {
		response.BadRequest(c, "请填写回复内容")
		return
	}
	var t Ticket
	if err := s.visible(c).Where("id = ?", c.Param("id")).Take(&t).Error; err != nil {
		fail(c, err)
		return
	}
	if t.WecomChatID == "" {
		response.BadRequest(c, "该工单未关联企微群")
		return
	}
	var b binding
	if err := s.db(c).Where("chat_id = ? AND customer_id = ? AND active = ?", t.WecomChatID, t.CustomerID, true).Take(&b).Error; err != nil {
		fail(c, err)
		return
	}
	u := shared.CurrentUser(c)
	r := reply{ID: uuid.NewString(), TicketID: t.ID, ChatID: b.ChatID, SenderID: u.ID, Sender: u.Name, Content: in.Text, PushStatus: "待投递"}
	key := strings.TrimSpace(c.GetHeader("Idempotency-Key"))
	if len(key) > 256 {
		response.BadRequest(c, "提交标识过长")
		return
	}
	if key != "" {
		r.ID = uuid.NewSHA1(uuid.NameSpaceOID, []byte("wecom-reply:"+u.ID+"\x00"+t.ID+"\x00"+key)).String()
	}
	db := s.db(c)
	var inserted bool
	if in.ReplyID != "" {
		r.ID = in.ReplyID
	} else {
		created := db.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).Create(&r)
		if created.Error != nil {
			fail(c, created.Error)
			return
		}
		inserted = created.RowsAffected == 1
	}
	if !inserted {
		var previous reply
		if err := db.Where("id=? AND ticket_id=? AND sender_id=? AND chat_id=?", r.ID, t.ID, u.ID, b.ChatID).Take(&previous).Error; err != nil {
			fail(c, err)
			return
		}
		if previous.Content != r.Content {
			response.Fail(c, http.StatusConflict, 40901, "回复内容已变化，请重新提交")
			return
		}
		ep, err := integration(db, wecomService)
		if err != nil || ep == nil || previous.PushStatus != "投递失败" && previous.PushStatus != "回推失败" {
			replyResult(c, previous)
			return
		}
		// 只允许原发送人重试失败记录。同一条回复的并发请求只能有一个获得投递权。
		claim := db.Model(&previous).Where("push_status=?", previous.PushStatus).Update("push_status", "待投递")
		if claim.Error != nil {
			fail(c, claim.Error)
			return
		}
		if claim.RowsAffected == 0 {
			if err := db.Where("id=?", r.ID).Take(&previous).Error; err != nil {
				fail(c, err)
				return
			}
			replyResult(c, previous)
			return
		}
		r = previous
	}
	status := s.pushReply(db, r)
	// 发布确认只代表队列接收。即使客户端断开也应保存结果，且不能覆盖消费者的最终回执。
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 5*time.Second)
	defer cancel()
	db = db.WithContext(ctx)
	err := db.Transaction(func(tx *gorm.DB) error {
		update := tx.Model(&r).Where("push_status = ?", "待投递").Update("push_status", status)
		if update.Error != nil {
			return update.Error
		}
		if update.RowsAffected == 0 {
			return tx.Where("id=?", r.ID).Take(&r).Error
		}
		if status == "已回推" {
			return recordDelivered(tx, r.TicketID)
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	if s.deps.Audit != nil {
		s.deps.Audit.Record(ctx, u, "serviceticket", c.Request.Method+" "+c.FullPath(), r.ID, gin.H{"pushStatus": r.PushStatus}, c.ClientIP())
	}
	replyResult(c, r)
}

func replyResult(c *gin.Context, r reply) {
	switch r.PushStatus {
	case "已回推":
		response.OK(c, r)
	case "待投递", "已入队":
		c.JSON(http.StatusAccepted, response.Envelope{Code: 0, Message: "等待企微回执", Data: r})
	default:
		c.JSON(http.StatusServiceUnavailable, response.Envelope{Code: 50301, Message: "企微回复未确认送达", Data: r})
	}
}

func (s service) saveInspection(c *gin.Context) {
	u := shared.CurrentUser(c)
	id := c.Param("id")
	row := inspection{Status: "待巡检"}
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		if id != "" {
			if err := s.scoped(tx, u).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&row).Error; err != nil {
				return err
			}
		}
		wasComplete := row.Status == "已完成"
		var patch struct {
			CustomerID, CustomerName, Title, EngineerName, Status, Report, Brand, SNCode *string
			ScheduledDate                                                                *date
		}
		if c.ShouldBindJSON(&patch) != nil {
			return inputError("请检查巡检内容")
		}
		if patch.CustomerID != nil {
			row.CustomerID = *patch.CustomerID
		}
		if patch.CustomerName != nil && strings.TrimSpace(*patch.CustomerName) != "" {
			row.CustomerName = strings.TrimSpace(*patch.CustomerName)
			if patch.CustomerID == nil {
				row.CustomerID = ""
			}
		}
		if patch.Title != nil {
			row.Title = strings.TrimSpace(*patch.Title)
		}
		if patch.ScheduledDate != nil {
			row.ScheduledDate = *patch.ScheduledDate
		}
		if patch.EngineerName != nil {
			row.EngineerName = *patch.EngineerName
		}
		if patch.Status != nil {
			row.Status = *patch.Status
		}
		if patch.Report != nil {
			row.Report = *patch.Report
		}
		if patch.Brand != nil {
			row.Brand = *patch.Brand
		}
		if patch.SNCode != nil {
			row.SNCode = strings.TrimSpace(*patch.SNCode)
		}
		if _, err := time.Parse(time.DateOnly, string(row.ScheduledDate)); err != nil || row.Title == "" || (row.Status != "待巡检" && row.Status != "巡检中" && row.Status != "已完成") {
			return inputError("请核对巡检标题、日期和状态")
		}
		if err := s.customer(tx, u, &row.Customer); err != nil {
			return err
		}
		if id == "" {
			row.ID = uuid.NewString()
			if err := tx.Create(&row).Error; err != nil {
				return err
			}
		} else if err := tx.Model(&row).Select("customer_id", "customer_name", "title", "scheduled_date", "engineer_name", "status", "report", "brand", "sn_code").Updates(&row).Error; err != nil {
			return err
		}
		if !wasComplete && row.Status == "已完成" {
			return s.AutoConsumeEntitlement(tx, u, row.CustomerID, "inspection", row.ID, 1)
		}
		return nil
	})
	s.done(c, row.ID, row, err)
}

func (s service) deleteInspection(c *gin.Context) {
	id := c.Param("id")
	r := s.visible(c).Where("id = ?", id).Delete(&inspection{})
	if r.Error == nil && r.RowsAffected == 0 {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	s.done(c, id, gin.H{"id": id}, r.Error)
}

func (s service) dispatch(c *gin.Context)   { s.msp(c, shared.CurrentUser(c)) }
func (s service) mspWebhook(c *gin.Context) { s.msp(c, nil) }
func (s service) msp(c *gin.Context, u *shared.AuthUser) {
	var in struct {
		mspTicket
		WorkHours *float64 `json:"workHours"`
	}
	if !read(c, &in) {
		return
	}
	if !validHours(in.WorkHours) || (u != nil && in.WorkHours != nil && *in.WorkHours != 0) {
		response.BadRequest(c, "请核对服务工时")
		return
	}
	t := in.mspTicket
	if !validHours(t.PlannedManDays) || !validHours(t.ActualManDays) || (t.ServiceMode != "" && t.ServiceMode != "驻场" && t.ServiceMode != "远程" && t.ServiceMode != "上门") {
		response.BadRequest(c, "请核对服务方式和投入人天")
		return
	}
	if u != nil {
		t.ChannelName = ""
		if t.ChannelID != "" {
			if !shared.Distributor(c.Request.Context()) || !s.deps.Features.IsEnabled(c.Request.Context(), "basics.channel") {
				response.Forbidden(c, "未开通渠道")
				return
			}
			var channel struct{ Name string }
			q := s.deps.Perm.ApplyDataScope(s.db(c).Table("chn_partners"), u, shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", CollabArrayCol: "collaborators"})
			if err := q.Select("name").Where("id=?", t.ChannelID).Take(&channel).Error; err != nil {
				fail(c, err)
				return
			}
			t.ChannelName = channel.Name
		}
		t.SourcePlatform = "zhonganzaixian_mop"
	}
	if u == nil && in.WorkHours != nil && t.ActualManDays == nil {
		days := math.Round(*in.WorkHours*100/8) / 100
		t.ActualManDays = &days
	}
	if in.WorkHours != nil {
		t.WorkHours = *in.WorkHours
	}
	err := s.syncMSP(s.db(c), u, &t, strings.TrimSpace(c.GetHeader("Idempotency-Key")), in.WorkHours != nil)
	s.done(c, t.ID, t, err)
}

func validHours(v *float64) bool {
	return v == nil || (*v >= 0 && *v <= 999999.99 && math.Round(*v*100)/100 == *v)
}

func (s service) retryMSP(c *gin.Context) {
	t := mspTicket{ID: c.Param("id")}
	err := s.sendMSP(s.db(c), shared.CurrentUser(c), &t)
	s.done(c, t.ID, t, err)
}

// 直连网关时仅向配置的对端发送一次，不能同时向旧队列发布。只有明确的送达回执可标为已回推。
func (s service) pushReply(db *gorm.DB, r reply) string {
	ep, err := integration(db, wecomService)
	if err != nil {
		return "投递失败"
	}
	ctx := db.Statement.Context
	if ep == nil {
		if s.enqueue(ctx, "zhonganoa.wecom.ticket.reply", r) != nil {
			return "投递失败"
		}
		return "已入队"
	}
	payload, err := json.Marshal(gin.H{"replyId": r.ID, "ticketId": r.TicketID, "chatId": r.ChatID, "text": r.Content})
	var ack struct {
		ReplyID, ChatID, TicketID string
		Delivered                 *bool
		Accepted                  bool
	}
	if err != nil || ep.post(ctx, "application/json", r.ID, payload, &ack) != nil ||
		ack.ReplyID != r.ID || ack.ChatID != "" && ack.ChatID != r.ChatID || ack.TicketID != "" && ack.TicketID != r.TicketID {
		return "回推失败"
	}
	if ack.Delivered != nil {
		if *ack.Delivered {
			return "已回推"
		}
		return "回推失败"
	}
	if ack.Accepted {
		return "已入队"
	}
	return "回推失败"
}

// 签名回执仅能确认原群、原工单下的指定回复，成功后不被延迟的失败回调覆盖。
func (s service) receipt(c *gin.Context) {
	var in struct {
		ReplyID, ChatID, TicketID string
		Delivered                 *bool
	}
	if !read(c, &in) {
		return
	}
	if in.ReplyID == "" || in.ChatID == "" || in.TicketID == "" || in.Delivered == nil {
		response.BadRequest(c, "请核对回执信息")
		return
	}
	status := "回推失败"
	if *in.Delivered {
		status = "已回推"
	}
	db := s.db(c)
	var row reply
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND ticket_id=? AND chat_id=?", in.ReplyID, in.TicketID, in.ChatID).Take(&row).Error; err != nil {
			return err
		}
		if row.PushStatus == "已回推" || row.PushStatus == status {
			return nil
		}
		if err := tx.Model(&row).Update("push_status", status).Error; err != nil {
			return err
		}
		if status == "已回推" {
			return recordDelivered(tx, row.TicketID)
		}
		return nil
	})
	s.done(c, in.ReplyID, gin.H{"replyId": row.ID, "pushStatus": row.PushStatus}, err)
}
