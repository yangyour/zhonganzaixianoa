package workflow

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/shared"
)

func TestDeliveryApproval(t *testing.T) {
	db := testDB(t)
	run := func(sql string) {
		t.Helper()
		if err := db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, file := range []string{"011_consign_pmp_delivery.sql", "027_delivery_approval.sql", "027_delivery_approval.sql"} {
		raw, err := os.ReadFile("../../../migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		run(string(raw))
	}
	deps := &shared.Deps{DB: db}
	router := gin.New()
	NewModule(deps).RegisterRoutes(router.Group("/workflows-test", func(c *gin.Context) {
		actor := c.GetHeader("actor")
		c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:" + actor, Name: actor, IsAdmin: actor == "admin"})
	}))
	call := func(actor, path, body string, status int) map[string]any {
		t.Helper()
		method := "POST"
		if body == "" {
			method = "GET"
		}
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, "/workflows-test/workflows/"+path, strings.NewReader(body))
		r.Header.Set("actor", actor)
		router.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s got %d, want %d: %s", path, w.Code, status, w.Body.String())
		}
		var res struct{ Data map[string]any }
		if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
			t.Fatal(err)
		}
		return res.Data
	}
	const order = "del:202612-0136"
	const path = "delivery-orders/" + order + "/approval"
	const body = `{"templateCode":"wf_delivery","title":"交付复核","relatedBizType":"delivery","relatedBizId":"del:202612-0136"}`
	check := func(wf, status string) {
		t.Helper()
		got := call("wanghy", path, "", 200)
		if got["approvalStatus"] != status || got["workflowId"] != wf || got["approvalUpdatedAt"] == nil || got["pmpStage"] != "复核" {
			t.Fatal(got)
		}
		assertCount(t, db, "wf_instances", "id=? AND status=?", 1, wf, status)
	}
	start := func() string { return call("wanghy", "instances", body, 200)["id"].(string) }
	task := func(id string) string {
		t.Helper()
		var task Task
		if err := db.Where("instance_id=? AND state='PENDING'", id).Take(&task).Error; err != nil {
			t.Fatal(err)
		}
		return "tasks/" + task.ID + "/action"
	}
	if got := call("wanghy", path, "", 200); got["approvalStatus"] != "NOT_SUBMITTED" || got["workflowId"] != nil {
		t.Fatal(got)
	}
	call("lijh", path, "", 404)
	call("lijh", "instances", body, 403)
	call("admin", "instances", strings.Replace(body, order, "poc:202612-0042", 1), 403)
	call("wanghy", "instances", strings.Replace(body, "wf_delivery", "wf_test", 1), 400)
	call("wanghy", "instances", body, 400) // 执行阶段不能跳到复核
	run(`UPDATE del_pmp_orders SET pmp_stage='复核',
      checklist_json=(SELECT jsonb_object_agg(k,true) FROM jsonb_object_keys(checklist_json) k)
      WHERE order_type='DELIVERY'`)
	call("wanghy", "instances", body, 400) // KCP2 和 KCP3 未通过
	run(`UPDATE del_pmp_orders SET kcp_gates_json='{"kcp1":true,"kcp2":true,"kcp3":true,"kcp4":false}',
        checklist_json=checklist_json||'{"acceptanceSigned":false}' WHERE order_type='DELIVERY'`)
	call("wanghy", "instances", body, 400)
	run(`UPDATE del_pmp_orders SET checklist_json=checklist_json||'{"acceptanceSigned":true}' WHERE order_type='DELIVERY'`)
	call("admin", "instances", strings.Replace(body, "{", `{"amount":100,`, 1), 400)
	assertCount(t, db, "wf_instances", "related_biz_id=?", 0, order)
	id := start()
	check(id, "RUNNING")
	call("wanghy", "instances", body, 409)
	call("admin", task(id), `{"action":"reject"}`, 200)
	check(id, "REJECTED")
	id = start()
	call("wanghy", task(id), `{"action":"withdraw"}`, 200)
	check(id, "WITHDRAWN")
	id = start()
	call("admin", task(id), `{"action":"approve"}`, 200)
	check(id, "RUNNING")
	run(`UPDATE del_pmp_orders SET checklist_json=checklist_json||'{"acceptanceSigned":false}' WHERE order_type='DELIVERY'`)
	call("admin", task(id), `{"action":"forceComplete"}`, 409)
	check(id, "RUNNING")
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, id)
	run(`UPDATE del_pmp_orders SET checklist_json=checklist_json||'{"acceptanceSigned":true}' WHERE order_type='DELIVERY'`)
	call("chenzy", task(id), `{"action":"approve"}`, 200)
	check(id, "APPROVED")
	call("wanghy", "instances", body, 409)
	assertCount(t, db, "del_pmp_orders", `id=? AND pmp_stage='复核' AND kcp_gates_json->>'kcp4'='false'`, 1, order)
	assertCount(t, db, "del_customer_reviews", "order_id=?", 0, order)
	assertCount(t, db, "wf_writeback_events", `instance_id=? AND payload->'operations'='["consign.deliveryApproval"]'::jsonb`, 1, id)
	deps.Features = disabled{}
	call("admin", path, "", 403)
}
