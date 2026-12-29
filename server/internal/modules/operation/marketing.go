package operation

import (
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type marketingState struct {
	Mails           []gin.H        `json:"mails"`
	Notified        string         `json:"-"`
	SubSteps        map[string]any `json:"subSteps"`
	CoverageCount   int            `json:"coverageCount"`
	LostType        string         `json:"lostType"`
	LostContactName string         `json:"lostContactName"`
	LostRemark      string         `json:"lostRemark"`
	LastFollowAt    string         `json:"lastFollowAt"`
	Logs            []gin.H        `json:"logs"`
}

type marketingRow struct {
	Renewal                                           renewal        `gorm:"embedded"`
	Marketing                                         marketingState `gorm:"serializer:json;type:jsonb"`
	ChannelID, ChannelName, ChannelLevel, ProductLine string
	Previous                                          int
}

func (s service) marketingQuery(c *gin.Context, db *gorm.DB) *gorm.DB {
	return s.scoped(db, shared.CurrentUser(c), "op_renewal_projects").Where("stage<>'已合并'")
}
func (m *marketingState) stage(stage string) (string, int) {
	switch {
	case stage == "已签约":
		return "合同签约", 100
	case stage == "已弃续" || m.LostType != "":
		return "输单", 0
	case m.SubSteps["priceConfirmed"] == true || m.SubSteps["quotePushed"] == true || stage == "方案报价" || stage == "预算锁定":
		return "项目报价", 50
	default:
		return "商机覆盖", 20
	}
}

type marketingPatch struct {
	Action, StepKey, QuoteFileName, LostType, LostContactName, LostRemark, Content string
	Checked                                                                        *bool
}

func (m *marketingState) apply(in marketingPatch) (string, error) {
	if m.SubSteps == nil {
		m.SubSteps = map[string]any{}
	}
	switch in.Action {
	case "mark_lost":
		if strings.TrimSpace(in.LostType) == "" || strings.TrimSpace(in.LostContactName) == "" || strings.TrimSpace(in.LostRemark) == "" {
			return "", errors.New("请填写输单类型、联系人与原因")
		}
		m.LostType, m.LostContactName, m.LostRemark = in.LostType, in.LostContactName, in.LostRemark
		return "登记输单 " + in.LostRemark, nil
	case "reactivate":
		if m.LostType == "" {
			return "", errors.New("该商机未登记输单")
		}
		m.LostType, m.LostContactName, m.LostRemark = "", "", ""
		return "重新激活续费商机", nil
	case "follow":
		if strings.TrimSpace(in.Content) == "" {
			return "", errors.New("请填写跟进内容")
		}
		return in.Content, nil
	case "":
	default:
		return "", errors.New("请选择续费操作")
	}
	if m.LostType != "" {
		return "", errors.New("请先重新激活商机")
	}
	if in.QuoteFileName != "" {
		m.SubSteps["quoteFileName"], m.SubSteps["quotePushed"], m.SubSteps["priceConfirmed"] = in.QuoteFileName, true, true
		return "登记报价单 " + in.QuoteFileName, nil
	}
	labels := map[string]string{"budgetConfirmed": "预算确认", "demandConfirmed": "需求确认", "dealRegistered": "商机报备", "bomSynced": "清单同步", "priceConfirmed": "价格确认", "quotePushed": "报价推送", "vendorOrdered": "原厂下单"}
	if in.StepKey == "contractSigned" {
		return "", errors.New("请通过确认续签完成签约")
	}
	if in.Checked == nil || labels[in.StepKey] == "" {
		return "", errors.New("请选择续费步骤")
	}
	if in.StepKey == "bomSynced" && *in.Checked && m.SubSteps["bomSynced"] != true {
		m.CoverageCount++
	}
	m.SubSteps[in.StepKey] = *in.Checked
	if !*in.Checked && in.StepKey == "quotePushed" {
		delete(m.SubSteps, "quoteFileName")
	}
	return "更新" + labels[in.StepKey], nil
}
func (s service) marketingAction(c *gin.Context) {
	claim := strings.HasSuffix(c.FullPath(), "/claim")
	var in marketingPatch
	if !claim && c.ShouldBindJSON(&in) != nil {
		response.BadRequest(c, "请核对续费操作")
		return
	}
	id := c.Param("id")
	u := shared.CurrentUser(c)
	now := time.Now().In(time.FixedZone("CST", 8*3600))
	var result gin.H
	var invalid error
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var row marketingRow
		if err := s.marketingQuery(c, tx).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&row).Error; err != nil {
			return err
		}
		r, m := row.Renewal, &row.Marketing
		if r.Stage == "已签约" || r.Stage == "已弃续" && (in.Action != "reactivate" || m.LostType == "") {
			return errRenewalArchived
		}
		fields := map[string]any{"updated_at": now}
		note := "认领续费商机"
		if claim {
			if r.OwnerID != "" {
				return errRenewalArchived
			}
			fields["owner_id"], fields["owner_name"], fields["dept_id"] = u.ID, u.Name, u.DeptID
		} else {
			note, invalid = m.apply(in)
			if invalid != nil {
				return invalid
			}
		}
		if in.Action == "reactivate" {
			r.Stage = "待跟进"
		}
		stage, pct := m.stage(r.Stage)
		if !claim && in.Action != "follow" {
			if pct == 0 {
				fields["stage"] = "已弃续"
			} else {
				fields["stage"] = stage
			}
			fields["progress"] = pct
		}
		m.LastFollowAt = now.Format(time.DateOnly)
		m.Logs = append([]gin.H{{"id": uuid.NewString(), "date": m.LastFollowAt, "operator": u.Name, "stage": stage, "content": note}}, m.Logs...)
		raw, err := json.Marshal(m)
		if err != nil {
			return err
		}
		fields["marketing"] = string(raw)
		if err := tx.Table("op_renewal_projects").Where("id=?", id).Updates(fields).Error; err != nil {
			return err
		}
		result = gin.H{"id": id, "autoStage": stage, "stagePct": pct, "subSteps": m.SubSteps, "coverageCount": m.CoverageCount, "lostType": m.LostType, "lostContactName": m.LostContactName, "lostRemark": m.LostRemark, "updatedAt": now}
		if claim {
			result = gin.H{"id": id, "owner": u.Name, "claimedAt": now}
		}
		return nil
	})
	if invalid != nil {
		response.BadRequest(c, invalid.Error())
		return
	}
	if !failed(c, err) {
		s.audit(c, "renewals.marketing", id, gin.H{"action": in.Action, "step": in.StepKey, "claim": claim})
		response.OK(c, result)
	}
}
func (s service) marketingDetails(c *gin.Context) {
	var row marketingRow
	if failed(c, s.marketingQuery(c, s.db(c)).Where("id=?", c.Param("id")).Take(&row).Error) {
		return
	}
	r := row.Renewal
	if row.Marketing.Logs == nil {
		row.Marketing.Logs = []gin.H{}
	}
	if failed(c, s.mailStatus(c, []marketingRow{row})) {
		return
	}
	if row.Marketing.Mails == nil {
		row.Marketing.Mails = []gin.H{}
	}
	original := []gin.H{}
	if r.OrigContractNo != "" {
		var items []struct{ AssetID, SNCode, ServiceStart, ServiceEnd string }
		if failed(c, s.db(c).Table("op_renewal_items").Select("asset_id,sn_code,service_start::text,service_end::text").Where("renewal_id=?", r.ID).Find(&items).Error) {
			return
		}
		for _, item := range items {
			original = append(original, gin.H{"id": item.AssetID, "snCode": item.SNCode, "origContractNo": r.OrigContractNo, "brand": r.VendorBrand, "serviceStart": item.ServiceStart, "serviceEnd": item.ServiceEnd, "contractType": "维保", "totalAmount": 0, "renewCount": 0})
		}
	}
	_, services, err := s.renewalServices(c, r.ID)
	if failed(c, err) {
		return
	}

	prices, err := s.renewalPrices(c, r, original)
	if failed(c, err) {
		return
	}
	response.OK(c, gin.H{"originalContracts": original, "serviceRecords": services, "priceApprovals": prices, "mailLogs": row.Marketing.Mails, "followLogs": row.Marketing.Logs})
}
func (s service) marketingList(c *gin.Context) {
	db, u := s.db(c), shared.CurrentUser(c)
	q := s.marketingQuery(c, db)
	cols := "r.*, r.service_end-" + today + " AS days_to_expiry"
	visible := db.Table("(?) AS r", q)
	ctx := c.Request.Context()
	if s.deps.Features.IsEnabled(ctx, "basics.channel") && s.deps.Features.IsEnabled(ctx, "sales.projects") && s.deps.Perm.HasAction(ctx, u, "sales.projects", "view") && s.deps.Features.IsEnabled(ctx, "commerce.salesContract") && s.deps.Perm.HasAction(ctx, u, "commerce.salesContract", "view") {
		visible = visible.Joins("LEFT JOIN (?) AS sc ON sc.contract_no=r.orig_contract_no AND sc.customer_id=r.customer_id", s.scoped(db, u, "com_sales_contracts").Select("contract_no,customer_id,project_id")).
			Joins("LEFT JOIN (?) AS p ON p.id=sc.project_id", s.scoped(db, u, "sal_projects").Select("id,channel_id,channel_name,channel_level,product_line"))
		cols += ",p.channel_id,p.channel_name,p.channel_level,p.product_line"
	}
	rows := []marketingRow{}
	if failed(c, visible.Select(cols).Order("r.service_end,r.id").Find(&rows).Error) {
		return
	}
	if failed(c, s.mailStatus(c, rows)) {
		return
	}
	out := []gin.H{}
	show := s.showAmount(c)
	counts, _, err := s.renewalServices(c, "")
	if failed(c, err) {
		return
	}
	history := map[string]map[int]bool{}
	for _, row := range rows {
		r := row.Renewal
		if r.Stage == "已签约" {
			if history[r.AssetID] == nil {
				history[r.AssetID] = map[int]bool{}
			}
			history[r.AssetID][r.TargetYear] = true
		}
	}
	for _, row := range rows {
		r, m := row.Renewal, row.Marketing
		if m.SubSteps == nil {
			m.SubSteps = map[string]any{}
		}
		stage, pct := m.stage(r.Stage)
		if pct == 100 {
			m.SubSteps["contractSigned"] = true
		}
		amount := 0.
		if show && r.EstimatedAmount != nil {
			amount = *r.EstimatedAmount
		}
		done := 0
		for _, v := range r.RenewalChecks {
			if v {
				done++
			}
		}
		stale := max(0, int(time.Since(r.UpdatedAt).Hours()/24))
		expiry := r.ServiceEnd
		if len(expiry) > 10 {
			expiry = expiry[:10]
		}
		title := r.CustomerName + " " + r.VendorBrand + " 维保续费"
		hub := gin.H{"id": r.ID, "code": r.RenewalNo, "title": title, "customer": r.CustomerName, "owner": r.OwnerName, "amount": amount, "status": r.WinStatus, "brand": r.VendorBrand, "date": expiry, "expiryDate": expiry, "progress": r.Progress, "renewalChecks": r.RenewalChecks}
		item := gin.H{"row": hub, "id": r.ID, "code": r.RenewalNo, "customerId": r.CustomerID, "title": title, "customer": r.CustomerName, "owner": r.OwnerName, "pool": r.WinStatus, "brand": r.VendorBrand, "amount": amount, "amountMasked": !show, "lastYearPremium": 0, "retentionDeltaPct": nil, "renewCount": len(history[r.AssetID]), "progress": r.Progress, "expiryDate": expiry, "daysToExpiry": r.DaysToExpiry, "snCode": r.SNCode, "originalContractCode": r.OrigContractNo, "originalContractName": r.OrigContractNo, "matchedAsset": nil, "renewalChecks": r.RenewalChecks, "checksDone": done, "isWon": r.Stage == "已签约", "extra": r.Extra,
			"channelId": row.ChannelID, "channelName": row.ChannelName, "channelLevel": row.ChannelLevel, "channelStage": "", "origContractNo": r.OrigContractNo, "vendorOrderNo": "", "productLine": row.ProductLine, "serviceSpecialistName": "", "isOrphanCustomer": row.ChannelID == "", "renewedLastYear": history[r.AssetID][r.TargetYear-1], "renewalCount": len(history[r.AssetID]), "useYears": len(history[r.AssetID]), "autoStage": stage, "stagePct": pct, "subSteps": m.SubSteps, "coverageCount": m.CoverageCount, "mailNotifiedAt": m.Notified, "isPublicSea": r.OwnerID == "", "staleDays": stale, "serviceCount": counts[r.ID], "lostType": m.LostType, "lostContactName": m.LostContactName, "lostRemark": m.LostRemark, "lastFollowAt": m.LastFollowAt}
		out = append(out, item)
	}
	response.OK(c, gin.H{"items": out})
}

// 只向当前合同渠道或直客档案的主联系人投递，不接受浏览器传入的任意邮箱。
func (s service) queueReminder(c *gin.Context) {
	ctx := c.Request.Context()
	u := shared.CurrentUser(c)
	id := c.Param("id")
	var result gin.H
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var row marketingRow
		if err := s.marketingQuery(c, tx).Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&row).Error; err != nil {
			return err
		}
		r, m := row.Renewal, row.Marketing
		if r.Stage == "已签约" || r.Stage == "已弃续" {
			return errRenewalArchived
		}
		var contact struct{ Name, Email string }
		if s.deps.Features.IsEnabled(ctx, "basics.channel") {
			for _, key := range []string{"sales.projects", "commerce.salesContract"} {
				if !s.deps.Features.IsEnabled(ctx, key) || !s.deps.Perm.HasAction(ctx, u, key, "view") {
					return errContractDenied
				}
			}
			contract := s.scoped(tx, u, "com_sales_contracts").Where("contract_no=? AND customer_id=?", r.OrigContractNo, r.CustomerID).Select("project_id")
			project := s.scoped(tx, u, "sal_projects").Where("id IN (?)", contract).Select("channel_id")
			q := s.scoped(tx, u, "chn_partners").Where("id IN (?)", project).Select("contacts")
			if err := tx.Raw(`SELECT item->>'name' AS name,item->>'email' AS email FROM (?) ch CROSS JOIN LATERAL jsonb_array_elements(ch.contacts) item WHERE item->>'isPrimary'='true' LIMIT 1`, q).Scan(&contact).Error; err != nil {
				return err
			}
		} else {
			q := s.scoped(tx, u, "crm_customers").Select("id").Where("id=?", r.CustomerID)
			if err := tx.Table("crm_customer_contacts").Select("name,email").Where("customer_id IN (?) AND is_primary", q).Limit(1).Find(&contact).Error; err != nil {
				return err
			}
		}
		if contact.Email == "" {
			return errRecipient
		}
		stamp := time.Now().In(time.FixedZone("CST", 8*3600))
		mid := uuid.NewString()
		subject := "维保到期提醒 " + r.CustomerName + " " + r.VendorBrand + " " + strings.Split(r.ServiceEnd, "T")[0]
		log := gin.H{"id": mid, "renewalId": id, "recipientName": contact.Name, "recipientEmail": contact.Email, "subject": subject, "sendStatus": "投递中", "triggeredMode": "manual", "sentAt": stamp.Format("2006-01-02 15:04"), "bomSummary": r.VendorBrand + " " + r.SNCode, "bomCount": 1}
		if err := tx.Exec("INSERT INTO sys_notification_deliveries(id,channel,event_type,target,status,detail) VALUES(?,'email','renewal.reminder',?,'pending',?)", mid, contact.Email, subject).Error; err != nil {
			return err
		}
		m.Mails = append([]gin.H{log}, m.Mails...)
		m.LastFollowAt = stamp.Format(time.DateOnly)
		raw, err := json.Marshal(m)
		if err != nil {
			return err
		}
		if err := tx.Table("op_renewal_projects").Where("id=?", id).Updates(map[string]any{"marketing": string(raw), "updated_at": stamp}).Error; err != nil {
			return err
		}
		result = gin.H{"id": id, "mailLog": log, "coverageCount": m.CoverageCount, "mailNotifiedAt": ""}
		return nil
	})
	if errors.Is(err, errRecipient) {
		response.BadRequest(c, "请先补充主联系人邮箱")
		return
	}
	if !failed(c, err) {
		s.audit(c, "renewals.reminder", id, nil)
		response.OK(c, result)
	}
}

var errRecipient = errors.New("缺少主联系人邮箱")

func (s service) mailStatus(c *gin.Context, rows []marketingRow) error {
	ids := []string{}
	for _, r := range rows {
		for _, v := range r.Marketing.Mails {
			if id, ok := v["id"].(string); ok {
				ids = append(ids, id)
			}
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var jobs []struct{ ID, Status string }
	if err := s.db(c).Table("sys_notification_deliveries").Select("id,status").Where("id IN ?", ids).Find(&jobs).Error; err != nil {
		return err
	}
	byID := map[string]string{}
	for _, j := range jobs {
		byID[j.ID] = j.Status
	}
	for n := range rows {
		m := &rows[n].Marketing
		for _, v := range m.Mails {
			id, _ := v["id"].(string)
			switch byID[id] {
			case "sent":
				v["sendStatus"] = "已发送"
				m.CoverageCount++
				if m.Notified == "" {
					m.Notified, _ = v["sentAt"].(string)
				}
			case "pending":
				v["sendStatus"] = "投递中"
			default:
				v["sendStatus"] = "发送失败"
			}
		}
	}
	return nil
}

// Both views use the same customer scope and match a contract or one of the
// original device serials. Merged renewals must not count the same job twice.
func (s service) renewalServices(c *gin.Context, id string) (map[string]int, []gin.H, error) {
	counts := map[string]int{}
	out := []gin.H{}
	ctx := c.Request.Context()
	if !s.deps.Features.IsEnabled(ctx, "consign.ticket400") {
		return counts, out, nil
	}
	db, u := s.db(c), shared.CurrentUser(c)
	visible := s.marketingQuery(c, db).Select("id,customer_id,orig_contract_no,sn_code").Where("customer_id IN (?)", s.scoped(db, u, "crm_customers").Select("id"))
	if id != "" {
		visible = visible.Where("id=?", id)
	}
	union := `SELECT id,ticket_no doc_no,customer_id,customer_name,sn_code,'' contract_no,closed_at stamp,'远程' mode,'故障处理' kind,assignee_name engineer,work_hours hours,title
 FROM srv_tickets_400 WHERE status='已关闭' AND source<>'MSP平台联动'
 UNION ALL SELECT id,id,customer_id,customer_name,sn_code,'',scheduled_date::timestamptz,'上门','设备巡检',engineer_name,0,title FROM srv_inspections WHERE status='已完成'`
	if s.deps.Features.IsEnabled(ctx, "integration.msp") {
		union += ` UNION ALL SELECT id,external_ticket_id,customer_id,customer_name,asset_sn,contract_no,synced_at,coalesce(nullif(service_mode,''),'远程'),'技术交流',engineer_name,CASE WHEN work_hours>0 THEN work_hours ELSE coalesce(actual_man_days,0)*8 END,title
 FROM srv_msp_synced_tickets WHERE status IN ('已闭环','已关闭','已完成','closed','CLOSED')`
	}
	var rows []struct {
		RenewalID, ID, DocNo, CustomerName, Mode, Kind, Engineer, Title string
		Stamp                                                           time.Time
		Hours                                                           float64
		N                                                               int
	}
	detail := "r.id renewal_id,t.*"
	group := "ORDER BY t.stamp DESC,t.id"
	if id == "" {
		detail = "r.id renewal_id,count(*) n"
		group = "GROUP BY r.id"
	}
	err := db.Raw(`WITH jobs AS (`+union+`) SELECT `+detail+` FROM (?) r JOIN jobs t ON r.customer_id=t.customer_id AND
 ((t.sn_code<>'' AND (r.sn_code=t.sn_code OR EXISTS(SELECT 1 FROM op_renewal_items i WHERE i.renewal_id=r.id AND i.sn_code=t.sn_code)))
 OR (t.contract_no<>'' AND t.contract_no=r.orig_contract_no)) `+group, visible).Scan(&rows).Error
	if err != nil {
		return nil, nil, err
	}
	for _, v := range rows {
		if id == "" {
			counts[v.RenewalID] = v.N
			continue
		}
		out = append(out, gin.H{"id": v.ID, "docNo": v.DocNo, "serviceTime": v.Stamp.In(time.FixedZone("CST", 8*3600)).Format("2006-01-02 15:04"), "customerName": v.CustomerName, "handleMode": v.Mode, "serviceType": v.Kind, "techLeadName": v.Engineer, "workHours": v.Hours, "summary": v.Title})
	}
	return counts, out, nil
}

func (s service) renewalPrices(c *gin.Context, r renewal, original []gin.H) ([]gin.H, error) {
	db, u, ctx := s.db(c), shared.CurrentUser(c), c.Request.Context()
	prices := []gin.H{}
	if r.OrigContractNo == "" || !s.showAmount(c) || !s.deps.Features.IsEnabled(ctx, "commerce.salesContract") || !s.deps.Perm.HasAction(ctx, u, "commerce.salesContract", "view") {
		return prices, nil
	}
	var contract struct {
		ProjectID   string
		TotalAmount float64
	}
	res := s.scoped(db, u, "com_sales_contracts").Select("project_id,total_amount").Where("contract_no=? AND customer_id=?", r.OrigContractNo, r.CustomerID).Limit(1).Find(&contract)
	if res.Error != nil || res.RowsAffected == 0 {
		return prices, res.Error
	}
	for _, item := range original {
		item["totalAmount"] = contract.TotalAmount
	}
	if contract.ProjectID == "" || !s.deps.Features.IsEnabled(ctx, "sales.priceApproval") || !s.deps.Perm.HasAction(ctx, u, "sales.priceApproval", "view") {
		return prices, nil
	}
	var rows []struct {
		ID, ApprovalNo, Applicant, Status string
		CreatedAt                         time.Time
		SalesTotal, ListPrice             float64
	}
	err := db.Raw(`SELECT a.id,a.approval_no,a.created_at,u.name applicant,a.status,a.sales_total,
 (SELECT sum(quantity*list_price) FROM sal_price_approval_items i WHERE i.approval_id=a.id) list_price
 FROM sal_price_approvals a JOIN sys_users u ON u.id=a.owner_id
 WHERE a.project_id=? AND a.project_id IN (?) AND a.status IN ('pending','approved','draft') ORDER BY a.created_at DESC`, contract.ProjectID, s.scoped(db, u, "sal_projects").Select("id")).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, v := range rows {
		discount := "—"
		if v.ListPrice > 0 {
			discount = strconv.FormatFloat(v.SalesTotal*100/v.ListPrice, 'f', 1, 64) + "%"
		}
		prices = append(prices, gin.H{"id": v.ID, "docNo": v.ApprovalNo, "submitDate": v.CreatedAt.Format(time.DateOnly), "applicant": v.Applicant, "listPrice": v.ListPrice, "quoteAmount": v.SalesTotal, "discountRate": discount, "status": map[string]string{"approved": "已通过", "pending": "审批中", "draft": "待提交"}[v.Status], "approver": ""})
	}
	return prices, nil
}
