package assetchannel

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type channelOption struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	DictionaryCode string `json:"dictionaryCode"`
	Name           string `json:"name"`
	SortOrder      int    `json:"sortOrder"`
	Status         string `json:"status"`
}

func (s service) options(c *gin.Context) {
	groups := map[string]string{"chn_coop_stage": "coopStages", "chn_coop_level": "coopLevels", "chn_ops_tier": "opsTiers"}
	columns := map[string]string{"chn_coop_stage": "coop_stage", "chn_coop_level": "level", "chn_ops_tier": "tier_group"}
	codes := []string{"chn_coop_stage", "chn_coop_level", "chn_ops_tier"}
	db := s.db(c)
	if c.Request.Method != "GET" {
		var in channelOption
		if c.Request.Method == "DELETE" {
			in.ID = c.Param("option")
		} else if c.ShouldBindJSON(&in) != nil || groups[in.DictionaryCode] == "" || strings.TrimSpace(in.Name) == "" {
			response.BadRequest(c, "请核对渠道分类")
			return
		}
		in.Name = strings.TrimSpace(in.Name)
		in.Code, in.Status = in.Name, "有效"
		err := db.Transaction(func(tx *gorm.DB) error {
			if c.Request.Method == "POST" {
				in.ID = uuid.NewString()
				return tx.Table("sys_dictionary_items").Create(&in).Error
			}
			var old channelOption
			if err := tx.Table("sys_dictionary_items").Clauses(lockRow).Where("dictionary_code IN ? AND id=?", codes, in.ID).Take(&old).Error; err != nil {
				return err
			}
			col := columns[old.DictionaryCode]
			if c.Request.Method == "DELETE" {
				var n int64
				if err := tx.Table("chn_partners").Where(col+"=?", old.Name).Count(&n).Error; err != nil {
					return err
				}
				if n > 0 {
					return inputError("该分类正在使用")
				}
				return tx.Table("sys_dictionary_items").Where("id=?", old.ID).Delete(&old).Error
			}
			if old.DictionaryCode != in.DictionaryCode {
				return inputError("请选择原分类")
			}
			if err := tx.Table("sys_dictionary_items").Where("id=?", old.ID).Updates(map[string]any{"name": in.Name, "code": in.Name, "sort_order": in.SortOrder}).Error; err != nil {
				return err
			}
			return tx.Table("chn_partners").Where(col+"=?", old.Name).Update(col, in.Name).Error
		})
		if err != nil {
			fail(c, err)
			return
		}
		s.audit(c, "channel.dictionary", in.ID, gin.H{"action": c.Request.Method})
	}
	var opts []channelOption
	if err := db.Table("sys_dictionary_items").Where("dictionary_code IN ?", codes).Order("sort_order,id").Find(&opts).Error; err != nil {
		fail(c, err)
		return
	}
	out := map[string][]channelOption{"coopStages": {}, "coopLevels": {}, "opsTiers": {}}
	for _, v := range opts {
		k := groups[v.DictionaryCode]
		out[k] = append(out[k], v)
	}
	response.OK(c, out)
}

type partnerContact struct {
	ID         string `json:"id"`
	Name       string `json:"name" binding:"required"`
	Phone      string `json:"phone"`
	Title      string `json:"title"`
	Department string `json:"department"`
	Email      string `json:"email" binding:"omitempty,email"`
	RoleTag    string `json:"roleTag"`
	IsPrimary  bool   `json:"isPrimary"`
}
type relation struct {
	CustomerID       string `json:"customerId" binding:"required"`
	RelationStrength string `json:"relationStrength" binding:"required,oneof=战略深度 核心稳固 常规合作 待加强"`
	OpsStatus        string `json:"opsStatus" binding:"required,oneof=在营 重点攻坚 维保续费 流失预警"`
	OnsiteVisitCount int    `json:"onsiteVisitCount" binding:"min=0"`
	Remark           string `json:"remark"`
}
type briefing struct {
	ID                    string  `json:"id"`
	PartnerID             string  `json:"partnerId"`
	BriefingNo            string  `json:"briefingNo"`
	ReporterName          string  `json:"reporterName"`
	SenderName            string  `json:"senderName"`
	SenderTitle           string  `json:"senderTitle"`
	ReportTime            string  `json:"reportTime"`
	TargetAmount          float64 `json:"targetAmount" binding:"min=0"`
	CompletedAmount       float64 `json:"completedAmount" binding:"min=0"`
	OppPipelineAmount     float64 `json:"oppPipelineAmount" binding:"min=0"`
	RenewalPipelineAmount float64 `json:"renewalPipelineAmount" binding:"min=0"`
	LostCustomerCount     int     `json:"lostCustomerCount" binding:"min=0"`
	SendStatus            string  `json:"sendStatus"`
	ManagerReply          string  `json:"managerReply"`
	RepliedBy             string  `json:"repliedBy"`
}

func (s service) partnerAction(c *gin.Context) {
	id := c.Param("id")
	u := shared.CurrentUser(c)
	var data any
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		var p partner
		if err := s.scoped(tx, u).Clauses(lockRow).Take(&p, "id=?", id).Error; err != nil {
			return err
		}
		if strings.HasSuffix(c.FullPath(), "/contacts") {
			var in partnerContact
			if c.ShouldBindJSON(&in) != nil {
				return inputError("请核对联系人和邮箱")
			}
			in.ID = uuid.NewString()
			if in.IsPrimary {
				for i := range p.Contacts {
					p.Contacts[i].IsPrimary = false
				}
			}
			p.Contacts = append(p.Contacts, in)
			in.Phone = s.deps.Perm.MaskPhone(u, in.Phone)
			data = in
			return tx.Model(&p).Select("Contacts").Updates(&p).Error
		}
		if strings.HasSuffix(c.FullPath(), "/follow") {
			if p.Followers == nil {
				p.Followers = map[string]bool{}
			}
			p.Followers[u.ID] = !p.Followers[u.ID]
			data = p.Followers[u.ID]
			return tx.Model(&p).Select("Followers").Updates(&p).Error
		}
		if strings.HasSuffix(c.FullPath(), "/customer-relation") {
			var in relation
			if c.ShouldBindJSON(&in) != nil {
				return inputError("请核对客户关系")
			}
			var customer struct{ ID string }
			if err := s.customers(tx, u).Select("id").Where("id=?", in.CustomerID).Take(&customer).Error; err != nil {
				return err
			}
			if p.Relations == nil {
				p.Relations = map[string]relation{}
			}
			p.Relations[in.CustomerID] = in
			data = gin.H{"ok": true}
			return tx.Model(&p).Select("Relations").Updates(&p).Error
		}
		var b briefing
		if c.ShouldBindJSON(&b) != nil {
			return inputError("请核对简报")
		}
		if bid := c.Param("bid"); bid != "" {
			if strings.TrimSpace(b.ManagerReply) == "" {
				return inputError("请填写批复")
			}
			for n, row := range p.Briefings {
				if row.ID == bid {
					row.ManagerReply, row.RepliedBy, row.SendStatus = b.ManagerReply, u.Name, "已批复"
					p.Briefings[n] = row
					data = row
					break
				}
			}
			if data == nil {
				return gorm.ErrRecordNotFound
			}
		} else {
			b.ID = uuid.NewString()
			b.PartnerID, b.BriefingNo, b.ReportTime = id, "QDHB-"+b.ID[:12], time.Now().In(china).Format("2006-01-02 15:04")
			b.ReporterName, b.ManagerReply, b.RepliedBy, b.SendStatus = u.Name, "", "", "已发送"
			p.Briefings = append([]briefing{b}, p.Briefings...)
			data = b
		}
		return tx.Model(&p).Select("Briefings").Updates(&p).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	s.audit(c, "channel.records", id, gin.H{"path": c.FullPath()})
	response.OK(c, data)
}

func (s service) records(c *gin.Context) {
	var p partner
	u := shared.CurrentUser(c)
	db := s.db(c)
	if err := s.query(c).Select("chn_partners.*, (SELECT name FROM sys_users WHERE id=chn_partners.owner_id) AS owner_name").Preload("Logs").Take(&p, "id=?", c.Param("id")).Error; err != nil {
		fail(c, err)
		return
	}
	p = s.partnerView(u, p)
	p.ReportYear, _ = strconv.Atoi(c.Query("year"))
	if p.ReportYear == 0 {
		p.ReportYear = time.Now().In(china).Year()
	}
	if p.Briefings == nil {
		p.Briefings = []briefing{}
	}
	ctx := c.Request.Context()
	visible := func(key string) bool {
		return s.deps.Features.IsEnabled(ctx, key) && s.deps.Perm.HasAction(ctx, u, key, "view")
	}
	projects := []gin.H{}
	contracts := []gin.H{}
	ids := []string{}
	byCustomer := map[string][]gin.H{}
	byNo := map[string]gin.H{}
	contractNos := []string{}
	monthSales := [12]float64{}
	quarterSales := map[string]float64{"Q1": 0, "Q2": 0, "Q3": 0, "Q4": 0}
	for k := range p.Relations {
		ids = append(ids, k)
	}
	projectIDs := []string{}
	amountVisible := s.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount")
	if visible("sales.projects") {
		q := s.deps.Perm.ApplyDataScope(db.Table("sal_projects"), u, shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"})
		var items []struct {
			ID, Name, ProjectNo, OwnerName, CustomerID, CustomerName, Stage, ProductLine string
			ExpectedAmount                                                               float64
			CreatedAt                                                                    time.Time
		}
		if err := q.Where("channel_id=?", p.ID).Find(&items).Error; err != nil {
			fail(c, err)
			return
		}
		for _, row := range items {
			if !amountVisible {
				row.ExpectedAmount = 0
			}
			ids = append(ids, row.CustomerID)
			projectIDs = append(projectIDs, row.ID)
			projects = append(projects, gin.H{"id": row.ID, "code": row.ProjectNo, "title": row.Name, "customerName": row.CustomerName, "stage": row.Stage, "productLine": row.ProductLine, "ownerName": row.OwnerName, "amount": row.ExpectedAmount, "date": row.CreatedAt.In(china).Format(time.DateOnly)})
		}
	}
	if len(projectIDs) > 0 && visible("commerce.salesContract") {
		var items []struct {
			ID, ContractNo, OwnerName, CustomerID, CustomerName, ContractMode, Brand string
			TotalAmount                                                              float64
			CreatedAt                                                                time.Time
			SealedAt                                                                 *time.Time
		}
		if err := s.query(c).Table("com_sales_contracts").Where("project_id IN ? AND status IN ('履约中','已完成')", projectIDs).Find(&items).Error; err != nil {
			fail(c, err)
			return
		}
		for _, row := range items {
			if !amountVisible {
				row.TotalAmount = 0
			}
			date := row.CreatedAt.In(china)
			if row.SealedAt != nil {
				date = row.SealedAt.In(china)
			}
			v := gin.H{"id": row.ID, "partnerId": p.ID, "contractNo": row.ContractNo, "customerId": row.CustomerID, "customerName": row.CustomerName, "brand": row.Brand, "contractType": row.ContractMode, "projectType": row.ContractMode, "serviceType": "", "signDate": date.Format(time.DateOnly), "year": date.Year(), "amount": row.TotalAmount, "ownerName": row.OwnerName, "items": []any{}, "isRenewed": false, "serviceEnd": ""}
			contracts = append(contracts, v)
			byNo[row.ContractNo] = v
			contractNos = append(contractNos, row.ContractNo)
			if date.Year() == p.ReportYear {
				monthSales[int(date.Month())-1] += row.TotalAmount / 10000
				quarterSales["Q"+strconv.Itoa((int(date.Month())-1)/3+1)] += row.TotalAmount / 10000
			}
			byCustomer[row.CustomerID] = append(byCustomer[row.CustomerID], v)
			ids = append(ids, row.CustomerID)
		}
	}
	foundCustomer := false
	customers := []gin.H{}
	if len(ids) > 0 && s.deps.Features.IsEnabled(ctx, "basics.customer") {
		var rows []struct{ ID, Name, Industry string }
		if err := s.customers(db, u).Select("id,name,industry").Where("id IN ?", ids).Order("name").Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		for _, row := range rows {
			if row.ID == c.Param("cid") {
				foundCustomer = true
			}
			rel, ok := p.Relations[row.ID]
			if !ok {
				rel = relation{CustomerID: row.ID, RelationStrength: "常规合作", OpsStatus: "在营"}
			}
			years := map[int]float64{}
			for _, v := range byCustomer[row.ID] {
				years[v["year"].(int)] += v["amount"].(float64)
			}
			continuous := years[2024] > 0 && years[2025] > 0 && years[2026] > 0
			if c.Query("continuous3Years") == "true" && !continuous || !strings.Contains(strings.ToLower(row.Name), strings.ToLower(c.Query("keyword"))) {
				continue
			}
			raw, _ := json.Marshal(rel)
			var v gin.H
			_ = json.Unmarshal(raw, &v)
			v["customerName"], v["industry"], v["region"] = row.Name, row.Industry, p.Region
			v["sales2024"], v["sales2025"], v["sales2026"] = years[2024], years[2025], years[2026]
			v["continuous3Years"], v["contractCount"], v["yoyGrowthPct"] = continuous, len(byCustomer[row.ID]), 0
			if years[2025] > 0 {
				v["yoyGrowthPct"] = (years[2026]/years[2025] - 1) * 100
			}
			customers = append(customers, v)
		}
	}
	if c.Param("cid") != "" && !foundCustomer {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	if strings.HasSuffix(c.FullPath(), "/related-customers") {
		response.OK(c, customers)
		return
	}
	convert := c.Param("contract")
	if convert != "" {
		if !visible("operation.renewal") || !s.deps.Features.IsEnabled(ctx, "basics.asset") {
			response.Forbidden(c, "无权生成续费商机")
			return
		}
		for _, row := range contracts {
			if row["id"] == convert {
				if _, err := operation.GenerateContractRenewals(db, s.deps, u, row["customerId"].(string), row["contractNo"].(string)); err != nil {
					fail(c, err)
					return
				}
				break
			}
		}
	}
	renewals, loans, deliveries, supports := []gin.H{}, []gin.H{}, []gin.H{}, []gin.H{}
	if visible("operation.renewal") && len(contractNos) > 0 {
		var rows []struct {
			ID, RenewalNo, OrigContractNo, CustomerName, VendorBrand, Stage, OwnerName, ServiceEnd string
			EstimatedAmount                                                                        float64
		}
		if err := s.query(c).Table("op_renewal_projects").Where("orig_contract_no IN ? AND stage<>'已合并'", contractNos).Order("service_end,id").Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		for _, row := range rows {
			if !amountVisible {
				row.EstimatedAmount = 0
			}
			v := gin.H{"id": row.ID, "code": row.RenewalNo, "title": row.CustomerName + "维保续费", "customerName": row.CustomerName, "brand": row.VendorBrand, "stage": row.Stage, "amount": row.EstimatedAmount, "ownerName": row.OwnerName, "date": row.ServiceEnd, "extra": row.OrigContractNo}
			renewals = append(renewals, v)
			ch := byNo[row.OrigContractNo]
			ch["convertedRenewal"] = true
			ch["serviceEnd"] = row.ServiceEnd
			if row.Stage == "已签约" {
				ch["isRenewed"] = true
			}
			if convert != "" && ch["id"] == convert {
				s.audit(c, "channel.renewal", p.ID, gin.H{"contractId": convert})
				response.OK(c, v)
				return
			}
		}
	}
	if foundCustomer {
		result := byCustomer[c.Param("cid")]
		if result == nil {
			result = []gin.H{}
		}
		response.OK(c, result)
		return
	}
	if strings.HasSuffix(c.FullPath(), "/ai-lifecycle-evaluate") {
		if !amountVisible || !visible("commerce.salesContract") || !visible("sales.projects") {
			response.Forbidden(c, "无权查看渠道经营数据")
			return
		}
		s.evaluate(c, p, contracts, len(customers))
		return
	}
	if convert != "" {
		response.BadRequest(c, "未找到可续费的到期设备")
		return
	}
	if visible("commerce.loan") {
		var rows []struct {
			ID      string
			Payload json.RawMessage
		}
		q := s.deps.Perm.ApplyDataScope(db.Table("com_project_loans").Where("tenant_id=?", shared.TenantID(u.TenantID)), u, shared.ScopeColumns{OwnerCol: "owner_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators"})
		if err := q.Where("payload->>'channelId'=?", p.ID).Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		for _, row := range rows {
			var l struct{ LoanNo, ProjectName, CustomerName, VendorBrand, OwnerName, LoanDate, Stage, TestStatus string }
			if err := json.Unmarshal(row.Payload, &l); err != nil {
				fail(c, err)
				return
			}
			loans = append(loans, gin.H{"id": row.ID, "code": l.LoanNo, "title": l.ProjectName, "customerName": l.CustomerName, "brand": l.VendorBrand, "ownerName": l.OwnerName, "date": l.LoanDate, "stage": l.Stage, "loanStatus": l.TestStatus, "amount": 0})
		}
	}
	if len(projectIDs) > 0 && s.deps.Features.IsEnabled(ctx, "consign.pmpDelivery") {
		var rows []struct {
			ID, OrderNo, CustomerName, PmpStage, TechLeadName string
			ActualManDays                                     float64
			CreatedAt                                         time.Time
		}
		q := s.deps.Perm.ApplyDataScope(db.Table("del_pmp_orders"), u, shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "tech_lead_id", AfterSalesCol: "tech_lead_id", CollabArrayCol: "collaborators"})
		if err := q.Where("project_id IN ?", projectIDs).Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		for _, row := range rows {
			deliveries = append(deliveries, gin.H{"id": row.ID, "code": row.OrderNo, "title": row.CustomerName + "交付", "customerName": row.CustomerName, "stage": row.PmpStage, "ownerName": row.TechLeadName, "date": row.CreatedAt.In(china).Format(time.DateOnly), "actualManDays": row.ActualManDays, "amount": 0})
		}
	}
	if len(ids) > 0 && s.deps.Features.IsEnabled(ctx, "integration.msp") {
		var rows []struct {
			ID, ExternalTicketID, CustomerName, Title, Status, EngineerName string
			WorkHours                                                       float64
			SyncedAt                                                        time.Time
		}
		q := db.Table("srv_msp_synced_tickets").Where("customer_id IN (?)", s.customers(db, u).Where("id IN ?", ids).Select("id"))
		if err := q.Find(&rows).Error; err != nil {
			fail(c, err)
			return
		}
		for _, row := range rows {
			supports = append(supports, gin.H{"id": row.ID, "code": row.ExternalTicketID, "title": row.Title, "customerName": row.CustomerName, "stage": row.Status, "ownerName": row.EngineerName, "date": row.SyncedAt.In(china).Format(time.DateOnly), "actualManDays": row.WorkHours / 8, "amount": 0})
		}
	}
	tabs := map[string]any{"briefings": p.Briefings, "contracts": contracts, "opportunities": projects, "loans": loans, "renewals": renewals, "deliveries": deliveries, "supports": supports}
	if strings.HasSuffix(c.FullPath(), "/tab-records") {
		k := c.Query("tab")
		if k == "briefings" || k == "contracts" {
			response.OK(c, gin.H{k: tabs[k]})
			return
		}
		if tabs[k] == nil {
			tabs[k] = []gin.H{}
		}
		response.OK(c, gin.H{"items": tabs[k]})
		return
	}
	target := p.Targets[p.ReportYear].AnnualTarget
	amount := 0.
	for _, v := range monthSales {
		amount += v
	}
	month := int(time.Now().In(china).Month())
	q := "Q" + strconv.Itoa((month-1)/3+1)
	switch c.Query("periodType") {
	case "MONTH":
		target = p.Targets[p.ReportYear].QTargets[q] / 3
		amount = monthSales[month-1]
	case "QUARTER":
		target = p.Targets[p.ReportYear].QTargets[q]
		amount = quarterSales[q]
	}
	p.QActuals = quarterSales
	p.MonthlyActuals = monthSales
	rate := 0.
	if target > 0 {
		rate = round1(100 * amount / target)
	}
	brief := gin.H{"periodType": c.DefaultQuery("periodType", "YEAR"), "targetAmount": target, "completedAmount": amount, "completionRate": rate, "customerOpsCount": len(customers), "yoyPct": 0, "renewalTarget": 0, "renewalActual": 0, "renewalRate": 0, "gapLossAmount": 0, "customerOpsOppAmount": 0, "oppWinRate": 0, "customerInspectCount": 0, "inspectOppAmount": 0, "customerChurnRate": 0}
	contacts := []any{}
	primary := false
	for _, v := range p.Contacts {
		v.Phone = s.deps.Perm.MaskPhone(u, v.Phone)
		contacts = append(contacts, v)
		primary = primary || v.IsPrimary
	}
	if p.ContactName != "" {
		contacts = append(contacts, gin.H{"id": p.ID, "name": p.ContactName, "phone": p.ContactPhone, "isPrimary": !primary, "title": "", "department": "", "email": "", "roleTag": "主要联系人"})
	}
	response.OK(c, gin.H{"partner": p, "isFollowed": p.Followers[u.ID], "salesBrief": brief, "contacts": contacts, "trainings": []any{}, "expenses": []any{}, "tabCounts": gin.H{"briefings": len(p.Briefings), "customers": len(customers), "opportunities": len(projects), "contracts": len(contracts), "renewals": len(renewals), "loans": len(loans), "deliveries": len(deliveries), "supports": len(supports)}})
}
