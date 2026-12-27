package delivery

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/serviceticket"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

type chainAccess struct{ testPermissions }

func (*chainAccess) IsEnabled(_ context.Context, key string) bool {
	switch key {
	case "commerce.salesContract", "commerce.purchase", "commerce.finance", "consign.pmpDelivery", "consign.ticket400", "sales.ironTriangle":
		return true
	}
	return false
}
func (a *chainAccess) RequireFeature(key string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !a.IsEnabled(c.Request.Context(), key) {
			c.AbortWithStatus(403)
		}
	}
}
func (*chainAccess) HasAction(_ context.Context, u *shared.AuthUser, _, _ string) bool {
	return u.IsAdmin
}
func (*chainAccess) RequireAction(_, _ string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !shared.CurrentUser(c).IsAdmin {
			c.AbortWithStatus(403)
		}
	}
}

// 在同一回滚事务内，使用实际审批任务、采购、库存、交付和服务路由串联一份新合同。
func TestContractToService(t *testing.T) {
	tx := postgresTx(t)
	for _, name := range []string{"001_auth_sessions", "004_workflow_engine", "006_crm_customers_360", "007_assets_channels_master", "008_sales_leads_projects", "010_commerce_contracts_finance", "011_consign_pmp_delivery", "061_delivery_risk_details", "012_consign_tickets_wecom_msp", "020_asset_details", "025_commerce_fulfillment", "027_delivery_approval", "029_serviceticket_records", "036_commerce_finance_replay", "055_delivery_sla_crm_rules"} {
		raw, err := os.ReadFile("../../../migrations/" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if err = tx.Exec(string(raw)).Error; err != nil {
			t.Fatal(name, err)
		}
	}
	access := &chainAccess{}
	d := &shared.Deps{DB: tx, Perm: access, Features: access}
	r := gin.New()
	actor := ""
	r.Use(func(c *gin.Context) {
		u := &shared.AuthUser{ID: "user:wanghy", Name: "销售", IsAdmin: true}
		if actor != "" {
			u = &shared.AuthUser{ID: actor, Name: "审批人"}
		}
		c.Set(shared.ContextUserKey, u)
	})
	group := r.Group("")
	workflow.NewModule(d).RegisterRoutes(group)
	commerce.RegisterRoutes(group, d)
	RegisterRoutes(group, d)
	serviceticket.RegisterRoutes(group, d)
	post := func(path, body string, want int) map[string]any {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("POST", path, strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s: HTTP %d, expected %d", path, w.Code, want)
		}
		var envelope struct{ Data map[string]any }
		if want == 200 {
			if err := json.Unmarshal(w.Body.Bytes(), &envelope); err != nil {
				t.Fatal(err)
			}
		}
		return envelope.Data
	}
	approve := func(id string) {
		t.Helper()
		var task workflow.Task
		if err := tx.Where("instance_id=? AND task_type='APPROVE' AND state='PENDING'", id).Order("node_index,id").Take(&task).Error; err != nil {
			t.Fatal(err)
		}
		actor = task.AssigneeID
		post("/workflows/tasks/"+task.ID+"/action", `{"action":"approve"}`, 200)
		actor = ""
	}
	sale := post("/commerce/sales-contracts", `{"customerId":"crm:002082","title":"测试设备","amount":100.01}`, 200)
	id := sale["id"].(string)
	node := func(want string) {
		t.Helper()
		var current string
		if err := tx.Raw("SELECT fulfillment_node FROM com_sales_contracts WHERE id=?", id).Row().Scan(&current); err != nil || current != want {
			t.Fatal("node", current, want, err)
		}
	}
	for i := 0; i < 4; i++ {
		node("待审批")
		approve(sale["workflowId"].(string))
	}
	node("待采购")
	// 由入口注入的回调在本包独立回归时由测试直接调用，仍处于同一外层事务。
	if err := DispatchApprovedContract(tx, d, id); err != nil {
		t.Fatal(err)
	}
	var o order
	if err := tx.Where("contract_id=?", id).Take(&o).Error; err != nil {
		t.Fatal(err)
	}
	if os.Getenv("COMMERCE_TEST_MINIO") == "1" {
		cfg := config.Load()
		if cfg.MinioBucket != "zhonganoa-files" {
			t.Fatal("unexpected bucket")
		}
		var err error
		d.MinIO, err = infra.ConnectMinIO(cfg)
		if err != nil {
			t.Fatal("MinIO unavailable")
		}
		stamp := post("/commerce/sales-contracts/"+id+"/seal", "{}", 200)
		key := stamp["sealedPdfKey"].(string)
		if !strings.HasPrefix(key, "commerce/seals/") {
			t.Fatal("unexpected seal key")
		}
		defer func() {
			if err := d.MinIO.RemoveObject(context.Background(), cfg.MinioBucket, key, minio.RemoveObjectOptions{}); err != nil {
				t.Error(err)
			}
		}()
	}
	po := post("/commerce/purchase-orders", fmt.Sprintf(`{"contractId":%q,"supplierName":"测试供应商","brand":"华为","amount":60}`, id), 200)
	node("待入库")
	stock := fmt.Sprintf(`{"purchaseOrderId":%q,"snCodes":["QA-DEVICE-1"],"warrantyYears":3}`, po["id"])
	approve(po["workflowId"].(string))
	post("/commerce/inbound", stock, 400)
	approve(po["workflowId"].(string))
	post("/commerce/inbound", stock, 200)
	node("待出库")
	post("/commerce/outbound", stock, 200)
	node("待交付")
	base := "/delivery/orders/" + o.ID
	for i, stage := range stages[:len(stages)-1] {
		for _, key := range required["DELIVERY"][stage] {
			post(base+"/checklist", fmt.Sprintf(`{"key":%q,"checked":true}`, key), 200)
		}
		if gate := gateBefore[stages[i+1]]; gate != "" {
			post(base+"/kcp", fmt.Sprintf(`{"key":%q,"passed":true}`, gate), 200)
		}
		if stage == "评价" {
			post(base+"/reviews", `{"timeliness":5,"recommendation":5,"problemSolving":4,"expertise":5,"attitude":5}`, 200)
		}
		post(base+"/advance", fmt.Sprintf(`{"fromStage":%q}`, stage), 200)
	}
	node("待核销")
	receipt := fmt.Sprintf(`{"contractId":%q,"amount":100.01,"idempotencyKey":"close"}`, id)
	post("/finance/receipt-verifications", receipt, 200)
	post("/finance/invoices", receipt, 200)
	node("已完成")
	ticket := post("/service-tickets/400", `{"title":"设备报修","snCode":"QA-DEVICE-1"}`, 200)
	if ticket["customerId"] != "crm:002082" || ticket["warrantyStatus"] != "在保" || ticket["vendorBrand"] != "华为" {
		t.Fatal("SN 维保反查失败")
	}
}
