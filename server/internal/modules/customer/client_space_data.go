package customer

import (
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/serviceticket"
)

// 公开投影只取外部进度与服务信息，不复用内部订单、资产和工单模型。
type spaceOverview struct {
	CustomerName       string             `json:"customerName"`
	ServiceManagerName string             `json:"serviceManagerName"`
	ActiveDeliveries   []spaceDelivery    `json:"activeDeliveries"`
	CoveredAssets      []spaceAsset       `json:"coveredAssets"`
	Entitlements       []spaceEntitlement `json:"entitlements"`
	RecentTickets      []spaceTicket      `json:"recentTickets"`
}
type spaceDelivery struct {
	ID                 string `json:"id"`
	ProjectName        string `json:"projectName"`
	CurrentStage       string `json:"currentStage"`
	ProgressPct        int    `json:"progressPct"`
	ProjectManagerName string `json:"projectManagerName"`
}
type spaceAsset struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Brand           string `json:"brand"`
	Model           string `json:"model"`
	SNCode          string `json:"snCode" gorm:"column:sn_code"`
	WarrantyEndDate string `json:"warrantyEndDate"`
	Status          string `json:"status"`
}
type spaceEntitlement struct {
	ID             string  `json:"id"`
	PackageName    string  `json:"packageName"`
	ServiceType    string  `json:"serviceType"`
	TotalQuota     float64 `json:"totalQuota"`
	UsedQuota      float64 `json:"usedQuota"`
	RemainingQuota float64 `json:"remainingQuota"`
	Unit           string  `json:"unit"`
	ValidUntil     string  `json:"validUntil"`
}
type spaceTicket struct {
	ID        string    `json:"id"`
	TicketNo  string    `json:"ticketNo"`
	Title     string    `json:"title"`
	Severity  string    `json:"severity"`
	Status    string    `json:"status"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func (h handler) overview(c *gin.Context, tx *gorm.DB, g spaceGrant, owner serviceticket.ServiceOwner) (any, error) {
	out := spaceOverview{owner.Name, owner.OwnerName, []spaceDelivery{}, []spaceAsset{}, []spaceEntitlement{}, []spaceTicket{}}
	rows := func(table string) *gorm.DB {
		return tx.Table(table).Where("tenant_id=? AND customer_id=?", g.TenantID, g.CustomerID)
	}
	if h.enabled(c, "consign.pmpDelivery") {
		err := rows("del_pmp_orders").Where("pmp_stage<>'完成' AND order_type='DELIVERY'").
			Select(`id,order_no AS project_name,pmp_stage AS current_stage,tech_lead_name AS project_manager_name,
    CASE pmp_stage WHEN '启动' THEN 0 WHEN '执行' THEN 17 WHEN '收尾' THEN 33 WHEN '复核' THEN 50 WHEN '推送' THEN 67 WHEN '评价' THEN 83 END AS progress_pct`).
			Order("created_at DESC,id").Find(&out.ActiveDeliveries).Error
		if err != nil {
			return nil, err
		}
	}
	if h.enabled(c, "basics.asset") {
		err := rows("crm_customer_assets").Where("CURRENT_DATE BETWEEN service_start AND service_end").
			Select(`id,coalesce(nullif(product_name,''),product_model) AS name,vendor_brand AS brand,product_model AS model,sn_code,
    service_end::text AS warranty_end_date,CASE WHEN service_end<=CURRENT_DATE+30 THEN '临期' ELSE '在保' END AS status`).
			Order("service_end,id").Find(&out.CoveredAssets).Error
		if err != nil {
			return nil, err
		}
	}
	if h.enabled(c, "consign.ticket400") {
		err := rows("srv_customer_entitlements").Where("CURRENT_DATE BETWEEN service_start AND service_end AND status<>'expired'").
			Select(`id,package_name,item_type AS service_type,total_quota,used_quota,total_quota-used_quota AS remaining_quota,unit_label AS unit,service_end::text AS valid_until`).
			Order("service_end,id").Find(&out.Entitlements).Error
		if err != nil {
			return nil, err
		}
		// 内部标题和故障描述允许自由填写，公开列表只按编号识别工单。
		err = rows("srv_tickets_400").Select(`id,ticket_no,'服务工单 '||ticket_no AS title,status,
    CASE severity WHEN '紧急' THEN '特急' WHEN '高优' THEN '紧急' ELSE '常规' END AS severity,
    greatest(created_at,first_responded_at,last_alert_at,closed_at) AS updated_at`).
			Order("updated_at DESC,id").Limit(10).Find(&out.RecentTickets).Error
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (h handler) inquire(c *gin.Context, tx *gorm.DB, g spaceGrant, owner serviceticket.ServiceOwner) (any, error) {
	var in struct {
		InquiryType, ContactName, RequirementNote string
		AssetIDs                                  []string
	}
	if c.ShouldBindJSON(&in) != nil {
		return nil, invalid
	}
	label := map[string]string{"renewal": "续保", "expansion": "扩容", "new_service": "新服务"}[in.InquiryType]
	in.ContactName, in.RequirementNote = strings.TrimSpace(in.ContactName), strings.TrimSpace(in.RequirementNote)
	if label == "" || in.ContactName == "" || utf8.RuneCountInString(in.ContactName) > 64 || in.RequirementNote == "" {
		return nil, invalid
	}
	if len(in.AssetIDs) > 0 {
		if !h.enabled(c, "basics.asset") {
			return nil, invalid
		}
		var n int64
		if err := tx.Table("crm_customer_assets").Where("tenant_id=? AND customer_id=? AND id IN ?", g.TenantID, g.CustomerID, in.AssetIDs).Count(&n).Error; err != nil {
			return nil, err
		}
		if int(n) != len(in.AssetIDs) {
			return nil, invalid
		}
	} else {
		in.AssetIDs = []string{}
	}
	if owner.OwnerID == "" {
		return nil, errors.New("客户未分配负责人")
	}
	id, now := uuid.NewString(), time.Now().UTC()
	title := owner.Name + " · " + label + "询价"
	leadID := ""
	if h.enabled(c, "sales.leads") {
		lead, err := owner.CreateLead(tx, g.TenantID, title+" · "+in.ContactName+"："+in.RequirementNote, "客户服务空间")
		if err != nil {
			return nil, err
		}
		leadID = lead.LeadID
	}
	assets, err := json.Marshal(in.AssetIDs)
	if err != nil {
		return nil, err
	}
	err = tx.Table("pub_client_inquiries").Create(map[string]any{"id": id, "tenant_id": g.TenantID, "customer_id": g.CustomerID, "customer_name": owner.Name, "inquiry_type": in.InquiryType, "asset_ids_json": string(assets), "contact_name": in.ContactName, "requirement_note": in.RequirementNote, "generated_lead_id": leadID, "created_at": now}).Error
	if err != nil {
		return nil, err
	}
	if err := serviceticket.NotifyOwner(tx, g.TenantID, owner.OwnerID, "client_inquiry", id, title, in.ContactName+"："+in.RequirementNote); err != nil {
		return nil, err
	}
	return gin.H{"inquiryId": id, "submittedAt": now}, nil
}
