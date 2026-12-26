package customer

import (
	"encoding/json"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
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
		q := h.Perm.ApplyDataScope(tx.Table("sal_projects"), u, shared.ScopeColumns{
			OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
		}).Where("customer_id=? OR (customer_id='' AND customer_name=?)", row.ID, row.Name)
		fields := `id,project_no AS code, name,customer_id AS "customerId", customer_name AS "customerName",
            owner_name AS "salesOwner", win_status AS "winStatus",risk_type AS "riskType",stage AS "stageCode",
            CASE stage WHEN '1-1' THEN '需求挖掘' WHEN '2-1' THEN '方案评估' WHEN '2-2' THEN '项目立项'
                WHEN '3-1' THEN '采购准备' WHEN '3-2' THEN '采购执行' WHEN '3-3' THEN '项目中标'
                WHEN '4-1' THEN '合同签约' ELSE '丢单/取消' END AS stage,
            CASE stage WHEN 'lost' THEN '丢单' WHEN '4-1' THEN '签约' ELSE '跟单中' END AS "projectStatus",
            expected_sign_date AS "expectedSignDate",strategy_plan AS "strategyPlan",updated_at AS "lastFollowAt",
            vendor_brands_json->>0 AS brand, is_key_project AS "isKeyProject",stage_active AS "stageSwitchOpen"`
		if amounts {
			fields += `,expected_amount AS "expectedAmount"`
		}
		if err := relatedRows(q.Select(fields).Order("updated_at DESC,id"), "projects", data); err != nil {
			return err
		}
	}
	if h.Perm != nil && h.enabled(c, "commerce.salesContract") {
		q := h.Perm.ApplyDataScope(tx.Table("com_sales_contracts"), u, shared.ScopeColumns{
			OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators",
		}).Where("customer_id=?", row.ID)
		fields := `id,contract_no AS code,title,customer_name AS customer, owner_name AS owner,
            status,brand,progress_pct AS progress,created_at::date AS date,contract_mode AS "businessType",project_id AS "linkedProjectId"`
		if amounts {
			fields += `,total_amount AS amount,received_amount AS "receivedAmount",invoiced_amount AS "invoiceAmount"`
		}
		if err := relatedRows(q.Select(fields).Order("created_at DESC,id"), "contracts", data); err != nil {
			return err
		}
	}
	if h.enabled(c, "basics.asset") {
		q := tx.Table("crm_customer_assets").Where("customer_id=?", row.ID).Order("service_end,id").
			Select(`id,customer_name AS "customerName",vendor_brand AS brand,coalesce(nullif(product_name,''),product_model) AS "productName",
                product_model AS spec, sn_code AS "snCode",gateway_id AS "gatewayId", quantity AS qty,
                service_start AS "serviceStart",service_end AS "serviceEnd",contract_no AS "contractCode",contract_name AS "contractName",
                CASE WHEN service_end<current_date THEN '已过保' WHEN service_end<=current_date+90 THEN '即将过保' ELSE '在使用' END AS status`)
		return relatedRows(q, "assets", data)
	}
	return nil
}
