package commerce

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

func saleMode(tx *gorm.DB, id string) (string, error) {
	var mode string
	err := tx.Raw("SELECT coalesce(to_jsonb(c)->>'fulfillment_mode','warehouse') FROM com_sales_contracts c WHERE id=?", id).Row().Scan(&mode)
	return mode, err
}

type deliveryInput struct {
	PurchaseOrderID, VendorDeliveryNo, Brand, ProductName, LicenseKey, DongleNo, ServiceStart, Remark, IdempotencyKey string
	WarrantyYears, SeatCount                                                                                          int
	SNCodes                                                                                                           []string
}

func (m module) deliver(mode string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in deliveryInput
		if !bind(c, &in) {
			return
		}
		u, id := shared.CurrentUser(c), c.Param("id")
		f := m.flags(c.Request.Context())
		var out json.RawMessage
		err := m.db(c).Transaction(func(tx *gorm.DB) error {
			s, err := m.lock(tx, u, id, "")
			if err != nil {
				return err
			}
			if err = checkSaleApproval(tx, s); err != nil {
				return err
			}
			actual, err := saleMode(tx, id)
			if err != nil {
				return err
			}
			if mode != actual || in.WarrantyYears < 1 || in.WarrantyYears > 100 {
				return badRequest("请核对履约方式和维保年限")
			}
			out, err = once(tx, u, id, mode, in.IdempotencyKey, in, func() (any, error) {
				if mode == "software_license" {
					return m.license(tx, u, s, f, in)
				}
				return m.directShip(tx, u, s, f, in)
			})
			return err
		})
		// 重放记录中不保存授权码。
		if err == nil && mode == "software_license" {
			var result map[string]json.RawMessage
			if err = json.Unmarshal(out, &result); err == nil {
				result["licenseKey"], err = json.Marshal(strings.TrimSpace(in.LicenseKey))
			}
			reply(c, result, err)
			return
		}
		reply(c, out, err)
	}
}

func (m module) directShip(tx *gorm.DB, u *shared.AuthUser, s contract, f features, in deliveryInput) (any, error) {
	no := strings.TrimSpace(in.VendorDeliveryNo)
	if no == "" {
		return nil, badRequest("请填写原厂发货单号")
	}
	move := stockInput{ContractID: s.ID, PurchaseOrderID: in.PurchaseOrderID, Warehouse: "原厂直发", LogisticsNo: no, Remark: in.Remark, WarrantyYears: in.WarrantyYears, SNCodes: in.SNCodes}
	// 无硬件序列号时，以原厂发货单号关联两张虚拟库存单，资产使用网关标识。
	virtual := len(move.SNCodes) == 0
	if virtual {
		move.SNCodes = []string{"DIRECT:" + s.ID + ":" + no}
	}
	inbound, err := m.moveStock(tx, u, f, move, false, true)
	if err != nil {
		return nil, err
	}
	move.PurchaseOrderID = inbound["record"].(map[string]any)["purchaseOrderId"].(string)
	data, err := m.moveStock(tx, u, f, move, true, true)
	if err != nil {
		return nil, err
	}
	data["vendorDeliveryNo"] = no
	rec := data["record"].(map[string]any)
	rec["vendorDeliveryNo"] = no
	rec["kind"] = "direct_ship"
	if virtual {
		rec["snCodes"] = []string{}
	}
	return data, nil
}

func licenseAsset(s contract, in deliveryInput) (map[string]any, error) {
	start, err := time.Parse(time.DateOnly, in.ServiceStart)
	key, dongle := strings.TrimSpace(in.LicenseKey), strings.TrimSpace(in.DongleNo)
	if err != nil || start.Year() < 1 || start.Year()+in.WarrantyYears > 9999 || in.WarrantyYears <= 0 || in.WarrantyYears > 100 || in.SeatCount <= 0 || in.SeatCount > 2147483647 || key == "" || strings.TrimSpace(in.Brand) == "" || strings.TrimSpace(in.ProductName) == "" {
		return nil, badRequest("请核对授权码、产品、席位和服务日期")
	}
	end := start.AddDate(in.WarrantyYears, 0, 0)
	if end.Month() != start.Month() {
		end = end.AddDate(0, 0, -1)
	}
	gateway := "LICENSE:" + s.ID
	if dongle != "" {
		gateway = "DONGLE:" + dongle
	}
	return map[string]any{"id": uuid.NewString(), "customer_id": s.CustomerID, "customer_name": s.CustomerName, "contract_no": s.ContractNo, "contract_name": s.Title,
		"vendor_brand": in.Brand, "product_name": in.ProductName, "product_model": in.ProductName, "gateway_id": gateway, "license_key": key, "dongle_no": dongle, "seat_count": in.SeatCount, "quantity": in.SeatCount,
		"service_start": in.ServiceStart, "service_end": end.Format(time.DateOnly), "owner_id": s.OwnerID, "dept_id": s.DeptID, "remark": in.Remark}, nil
}
func (m module) license(tx *gorm.DB, u *shared.AuthUser, s contract, f features, in deliveryInput) (any, error) {
	if s.DeliveredAt != nil {
		return nil, badRequest("该合同已完成授权交付")
	}
	row, err := licenseAsset(s, in)
	if err != nil {
		return nil, err
	}
	if err = tx.Table("ast_customer_assets").Create(row).Error; err != nil {
		return nil, err
	}
	now := time.Now()
	if err = tx.Table("com_sales_contracts").Where("id=?", s.ID).Update("delivered_at", now).Error; err != nil {
		return nil, err
	}
	if err = completeItems(tx, s.ID); err != nil {
		return nil, err
	}
	if err = m.progress(tx, u, s.ID, f); err != nil {
		return nil, err
	}
	asset := gin.H{"id": row["id"], "brand": in.Brand, "productName": in.ProductName, "contractCode": s.ContractNo, "customerName": s.CustomerName, "contractName": s.Title, "gatewayId": row["gateway_id"], "dongleNo": row["dongle_no"], "qty": in.SeatCount, "serviceStart": in.ServiceStart, "serviceEnd": row["service_end"], "status": "在使用"}
	return gin.H{"record": gin.H{"id": row["id"], "code": row["gateway_id"], "operator": u.Name, "date": formatDateOnly(now), "kind": "license_deliver", "remark": in.Remark}, "dongleNo": row["dongle_no"], "seatCount": in.SeatCount, "serviceStart": in.ServiceStart, "serviceEnd": row["service_end"], "syncedAsset": asset}, nil
}

func completeItems(tx *gorm.DB, id string) error {
	if err := tx.Table("com_sales_contract_items").Where("contract_id=?", id).Update("delivered_qty", gorm.Expr("quantity")).Error; err != nil {
		return err
	}
	return UnlockMilestonesByEvent(tx, id, "on_full_outbound")
}
func finishOutbound(tx *gorm.DB, id, poID string) error {
	if ok, err := exists(tx, milestoneTable); err != nil || !ok {
		return err
	}
	if err := tx.Exec(`UPDATE com_sales_contract_items l SET delivered_qty=l.delivered_qty+x.qty FROM
 (SELECT sales_item_id,sum(quantity) AS qty FROM com_purchase_order_items WHERE purchase_order_id=? GROUP BY sales_item_id) x
 WHERE l.contract_id=? AND l.id=x.sales_item_id`, poID, id).Error; err != nil {
		return err
	}
	var pending int64
	if err := tx.Table("com_purchase_orders p").Where("contract_id=? AND p.status NOT IN ('已出库','已完成')", id).Where(activeOrder).Count(&pending).Error; err != nil || pending > 0 {
		return err
	}
	var partial bool
	if err := tx.Raw("SELECT bool_or(delivered_qty<quantity) AND bool_or(purchased_qty>0) FROM com_sales_contract_items WHERE contract_id=?", id).Scan(&partial).Error; err != nil || partial {
		return err
	}
	return completeItems(tx, id)
}

type snCheck struct {
	Valid      []string `json:"valid"`
	Duplicates []string `json:"duplicatesInBatch"`
	Conflict   []string `json:"alreadyInAssets"`
}

func checkCodes(tx *gorm.DB, codes []string) (snCheck, error) {
	result := snCheck{[]string{}, []string{}, []string{}}
	seen := map[string]int{}
	var unique []string
	for _, v := range codes {
		sn := strings.TrimSpace(v)
		if sn == "" {
			return result, badRequest("SN 码不能为空")
		}
		key := strings.ToUpper(sn)
		seen[key]++
		if seen[key] == 1 {
			unique = append(unique, sn)
		}
		if seen[key] == 2 {
			result.Duplicates = append(result.Duplicates, sn)
		}
	}
	raw, _ := json.Marshal(unique)
	var taken []string
	if len(unique) > 0 {
		if err := tx.Raw(`WITH input AS (SELECT jsonb_array_elements_text(?::jsonb) AS sn)
  SELECT sn FROM input i WHERE EXISTS(SELECT 1 FROM ast_customer_assets a WHERE upper(a.sn_code)=upper(i.sn))
  OR EXISTS(SELECT 1 FROM com_outbound_orders o CROSS JOIN LATERAL jsonb_array_elements_text(o.sn_codes_json) v WHERE upper(v)=upper(i.sn))`, string(raw)).Scan(&taken).Error; err != nil {
			return result, err
		}
	}
	used := map[string]bool{}
	for _, sn := range taken {
		used[sn] = true
	}
	for _, sn := range unique {
		if used[sn] {
			result.Conflict = append(result.Conflict, sn)
		} else {
			result.Valid = append(result.Valid, sn)
		}
	}
	return result, nil
}
func (m module) validateSNs(c *gin.Context) {
	var in struct {
		ContractID string
		SNCodes    []string
	}
	if !bind(c, &in) {
		return
	}
	var s contract
	if err := m.scoped(m.db(c), shared.CurrentUser(c)).Select("c.id").Where("c.id=?", in.ContractID).Take(&s).Error; err != nil {
		reply(c, nil, err)
		return
	}
	result, err := checkCodes(m.db(c), in.SNCodes)
	reply(c, result, err)
}
