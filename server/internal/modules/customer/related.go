package customer

import (
	"encoding/json"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/shared"
)

// Keep numeric values as JSON numbers and expose only the drawer's fields.
func relatedRows(q *gorm.DB, key string, data gin.H) error {
	var raw json.RawMessage
	err := q.Session(&gorm.Session{NewDB: true}).Raw("SELECT coalesce(json_agg(r), '[]') FROM (?) r", q).Row().Scan(&raw)
	if err != nil {
		return err
	}
	data[key] = raw
	return nil
}

// The caller holds a shared lock on a visible CRM customer. Assets inherit
// that visibility. Projects and contracts each have their own owner and scope.
func (h handler) related(c *gin.Context, tx *gorm.DB, row customer, data gin.H) error {
	u := shared.CurrentUser(c)
	amounts := h.allowed(c, "field", "unmaskAmount")
	if h.Perm != nil && h.enabled(c, "sales.projects") && h.allowed(c, "sales.projects", "view") {
		q := h.business(tx, u, "sal_projects").Where("customer_id=?", row.ID)
		fields := `id,project_no AS code, name,customer_id AS "customerId", customer_name AS "customerName",
            owner_name AS "salesOwner", win_status AS "winStatus",risk_type AS "riskType",stage AS "stageCode",
            CASE stage WHEN '1-1' THEN '需求挖掘' WHEN '2-1' THEN '方案评估' WHEN '2-2' THEN '项目立项'
                WHEN '3-1' THEN '采购准备' WHEN '3-2' THEN '采购执行' WHEN '3-3' THEN '项目中标'
                WHEN '4-1' THEN '合同签约' ELSE '丢单/取消' END AS stage,
            CASE stage WHEN 'lost' THEN '丢单' WHEN '4-1' THEN '签约' ELSE '跟单中' END AS "projectStatus",
            CASE WHEN is_iron_triangle THEN 'ironTriangle' ELSE 'normal' END AS "operationMode",
 coalesce(expected_sign_date::text,'') AS "expectedSignDate",strategy_plan AS "strategyPlan",to_char(updated_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS "lastFollowAt" ,
            vendor_brands_json->>0 AS brand, is_key_project AS "isKeyProject",stage_active AS "stageSwitchOpen"`
		if amounts {
			fields += `,expected_amount AS "expectedAmount"`
		}
		if err := relatedRows(q.Select(fields).Order("updated_at DESC,id"), "projects", data); err != nil {
			return err
		}
	}
	if h.Perm != nil && h.enabled(c, "commerce.salesContract") {
		q := h.business(tx, u, "com_sales_contracts").Where("customer_id=?", row.ID)
		fields := `id,contract_no AS code,customer_id AS "customerId",title,customer_name AS customer, owner_name AS owner,
            status,brand, ` + signed + ` AS signed, ` + contractDate + ` AS date,contract_mode AS "businessType",project_id AS "linkedProjectId"`
		if amounts {
			fields += `,total_amount AS amount,received_amount AS "receivedAmount",invoiced_amount AS "invoiceAmount"`
		}
		if err := relatedRows(q.Select(fields).Order("created_at DESC,id"), "contracts", data); err != nil {
			return err
		}
	}
	if h.enabled(c, "basics.asset") {
		days, err := operation.RenewalNoticeDays(tx)
		if err != nil {
			return err
		}
		q := tx.Table("crm_customer_assets").Where("customer_id=?", row.ID).Order("service_end,id").
			Select(`id,customer_id AS "customerId",(SELECT name FROM crm_customers WHERE id=customer_id) AS "customerName",vendor_brand AS brand,coalesce(nullif(product_name,''),product_model) AS "productName",
                product_model AS spec, sn_code AS "snCode",gateway_id AS "gatewayId", quantity AS qty,
                service_start AS "serviceStart",service_end AS "serviceEnd",contract_no AS "contractCode",contract_name AS "contractName",
                CASE WHEN service_end<(now() AT TIME ZONE 'Asia/Shanghai')::date THEN '已过保' WHEN service_end<=(now() AT TIME ZONE 'Asia/Shanghai')::date+?::int THEN '即将过保' ELSE '在使用' END AS status`, days)
		if err := relatedRows(q, "assets", data); err != nil {
			return err
		}
	}

	if h.Perm == nil {
		return nil
	}
	if h.enabled(c, "operation.renewal") && h.allowed(c, "operation.renewal", "view") {
		fields := `id,renewal_no AS code,customer_id AS "customerId",concat_ws(' · ',vendor_brand,nullif(sn_code,''),stage) AS title,
 owner_name AS owner,win_status AS status,stage,progress,service_end AS "expiryDate",
 service_end - (now() AT TIME ZONE 'Asia/Shanghai')::date AS "daysToExpiry"`
		if amounts {
			fields += ",estimated_amount AS amount"
		}
		q := h.business(tx, u, "op_renewal_projects").Where("customer_id=?", row.ID).Select(fields).Order("service_end,id")
		if err := relatedRows(q, "renewals", data); err != nil {
			return err
		}
	}
	if h.enabled(c, "consign.pmpDelivery") {
		for kind, key := range map[string]string{"DELIVERY": "deliveries", "POC_TEST": "tests"} {
			q := h.business(tx, u, "del_pmp_orders").Where("customer_id=? AND order_type=?", row.ID, kind).Select(`id,order_no AS code,customer_id AS "customerId",
 coalesce(nullif(handover_summary_json->>'title',''),nullif(project_id,''),order_no) AS title,
 tech_lead_name AS owner,pmp_stage AS status,pmp_stage AS "pmpStage",
 CASE WHEN pmp_stage='完成' THEN 100 ELSE (SELECT round(100.0*count(*) FILTER (WHERE value='true')/nullif(count(*),0)) FROM jsonb_each_text(checklist_json) WHERE value IN ('true','false')) END AS progress`).Order("updated_at DESC,id")
			if err := relatedRows(q, key, data); err != nil {
				return err
			}
		}
	}
	if h.enabled(c, "synergy.dailyReport") && h.enabled(c, "sales.projects") && h.allowed(c, "sales.projects", "view") {
		projects := h.business(tx, u, "sal_projects").Where("customer_id=?", row.ID).Select("id")
		q := h.business(tx, u, "syn_daily_reports").Where("source_project_id IN (?)", projects)
		if !u.IsAdmin {
			if !u.IsDeptLead || u.DeptID == "" {
				q = q.Where("owner_id=?", u.ID)
			} else {
				q = q.Where("owner_id<>? AND owner_id IN (SELECT id FROM sys_users WHERE status='active' AND (id=? OR manager_id=? OR dept_id IN (SELECT id FROM sys_depts WHERE ? = ANY(string_to_array(ancestors_path,'/')))))", u.ManagerID, u.ID, u.ID, u.DeptID)
			}
		}
		q = q.Select(`id,report_date AS date,owner_name AS owner,work_type AS "workType",work_mode AS "workMode",result_content AS result`).Order("report_date DESC,id")
		if err := relatedRows(q, "reports", data); err != nil {
			return err
		}
	}
	if h.enabled(c, "synergy.expense") {
		// Older expense forms only have a free-text customer field. Accept an exact ID
		// or full registered name, never a partial match or shared account manager.
		fields := "id,category AS title,owner_name AS owner,status,date"
		if amounts {
			fields += ",amount"
		}
		q := h.business(tx, u, "syn_expense_accounts").Where("customer IN ?", []string{row.ID, row.Name}).Select(fields).Order("date DESC,id")
		if err := relatedRows(q, "expenses", data); err != nil {
			return err
		}
	}
	if h.enabled(c, "commerce.salesContract") && h.enabled(c, "commerce.finance") && amounts {
		contracts := h.business(tx, u, "com_sales_contracts").Where("customer_id=?", row.ID).Select("id")
		q := tx.Table("fin_receipt_verifications AS v").Joins("LEFT JOIN fin_cash_flows f ON f.id=v.flow_id").Where("v.contract_id IN (?)", contracts).
			Select(`coalesce(f.trade_date,(v.created_at AT TIME ZONE 'Asia/Shanghai')::date) AS date,v.amount`)
		if err := relatedRows(q, "receipts", data); err != nil {
			return err
		}
	}
	return nil
}
