package workflow

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

// Use the production edition checks with fresh 002 and 004 seeds. No shared
// Redis cache, message broker, or business documents participate in this test.
func TestStartTemplateCatalog(t *testing.T) {
	db := testDB(t)
	seed, err := os.ReadFile("../../../migrations/002_edition_rbac.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Exec(string(seed)).Error; err != nil {
		t.Fatal(err)
	}
	deps := &shared.Deps{DB: db}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}

	actor := &shared.AuthUser{ID: "user:wanghy", Username: "wanghy", Name: "wanghy", RoleIDs: []string{"role:sales"}}
	engine := gin.New()
	NewModule(deps).RegisterRoutes(engine.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) }))
	request := func(t *testing.T, method, path, body, key string, wantHTTP, wantCode int) json.RawMessage {
		t.Helper()
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1/workflows/"+path, strings.NewReader(body))
		if key != "" {
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Idempotency-Key", key)
		}
		engine.ServeHTTP(rec, req)
		var out struct {
			Code int
			Data json.RawMessage
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		if rec.Code != wantHTTP || out.Code != wantCode {
			t.Fatalf("HTTP %d code %d, want %d/%d", rec.Code, out.Code, wantHTTP, wantCode)
		}
		return out.Data
	}
	var catalog []Template
	if err := json.Unmarshal(request(t, http.MethodGet, "templates", "", "", 200, 0), &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog) != 33 {
		t.Fatalf("catalog size %d, want 33", len(catalog))
	}
	type totals struct{ Instances, Tasks, Logs, Events int64 }
	count := func(t *testing.T) totals {
		t.Helper()
		var n totals
		if err := db.Raw(`SELECT (SELECT count(*) FROM wf_instances) AS instances,
            (SELECT count(*) FROM wf_tasks) AS tasks,
            (SELECT count(*) FROM wf_approval_logs) AS logs,
            (SELECT count(*) FROM wf_writeback_events) AS events`).Scan(&n).Error; err != nil {
			t.Fatal(err)
		}
		return n
	}
	var started []Instance
	seen := map[string]bool{}
	before := count(t)
	var expected totals
	blocked := 0
	for _, tpl := range catalog {
		if tpl.Code == "" || seen[tpl.Code] {
			t.Fatalf("invalid or repeated template %q", tpl.Code)
		}
		seen[tpl.Code] = true
		t.Run(tpl.Code, func(t *testing.T) {
			key := uuid.NewString()
			raw, err := json.Marshal(StartRequest{
				TemplateCode: tpl.Code, Title: "验收-" + key, Amount: "12.34",
				FormData: json.RawMessage(`{"remark":"模板发起验收"}`), IdempotencyKey: key,
			})
			if err != nil {
				t.Fatal(err)
			}
			if tpl.Code == "wf_sales_loan" || tpl.Code == "wf_purchase_loan" {
				if tpl.FeatureKey != "commerce.loan" {
					t.Fatal("unexpected loan feature")
				}
				blocked++
				initial := count(t)
				request(t, http.MethodPost, "instances", string(raw), key, 403, 40301)
				if count(t) != initial {
					t.Fatal("disabled template changed workflow data")
				}
				return
			}
			start := func() Instance {
				t.Helper()
				var out Instance
				if err := json.Unmarshal(request(t, http.MethodPost, "instances", string(raw), key, 200, 0), &out); err != nil {
					t.Fatal(err)
				}
				return out
			}
			expected.Instances++
			expected.Logs++
			expected.Tasks++
			if tpl.Code == "wf_sales_contract" {
				expected.Tasks++
			}
			created := start()
			started = append(started, created)
			if created.ID == "" || created.InstanceNo == "" || created.Status != "RUNNING" || created.TemplateCode != tpl.Code {
				t.Fatal("invalid instance response")
			}
			if retry := start(); retry.ID != created.ID || retry.InstanceNo != created.InstanceNo {
				t.Fatal("start replay did not return the original instance")
			}
			assertCount(t, db, "wf_instances", `id=? AND instance_no=? AND template_code=? AND title=? AND initiator_id=?
                AND status='RUNNING' AND current_node_index=2 AND amount=12.34 AND form_data->>'remark'='模板发起验收'
                AND nodes_json->1->'assignees'->0->>'id'=? AND nodes_json->2->>'type'='APPROVE'`,
				1, created.ID, created.InstanceNo, tpl.Code, "验收-"+key, actor.ID, actor.ID)
			assertCount(t, db, "wf_approval_logs", "instance_id=? AND actor_id=? AND action='start' AND idempotency_key=?", 1, created.ID, actor.ID, key)
			if len(tpl.Nodes) < 3 || len(tpl.Nodes[2].Assignees) == 0 {
				t.Fatal("missing first approver")
			}
			node := tpl.Nodes[2]
			assertCount(t, db, "wf_tasks", "instance_id=?", int64(len(node.Assignees)), created.ID)
			for _, person := range node.Assignees {
				assertCount(t, db, "wf_tasks", `instance_id=? AND node_index=2 AND node_name=? AND task_type='APPROVE'
                    AND state='PENDING' AND assignee_id=? AND result='待处理' AND version=1`, 1, created.ID, node.Label, canonicalUserID(person.ID))
			}
		})
	}
	if !seen["wf_sales_loan"] || !seen["wf_purchase_loan"] || !seen["wf_sales_contract"] {
		t.Fatal("loan or countersignature templates missing")
	}
	after := count(t)
	added := totals{after.Instances - before.Instances, after.Tasks - before.Tasks, after.Logs - before.Logs, after.Events - before.Events}
	// The sales contract starts with two signers. All other enabled templates start with one.
	if added != expected {
		t.Fatalf("unexpected persisted totals: %+v", added)
	}
	t.Logf("catalog=%d started=%d rejected=%d tasks=%d start_logs=%d writeback_events=%d", len(catalog), added.Instances, blocked, added.Tasks, added.Logs, added.Events)

	// 用各节点的实际处理人走完流程，保留抄送为待阅。没有绑定业务单据的模板不生成执行指令。
	for _, inst := range started {
		t.Run(inst.TemplateCode+"_final", func(t *testing.T) {
			for idx, node := range inst.Nodes {
				if node.Type != "APPROVE" {
					continue
				}
				for _, p := range node.Assignees {
					actor = &shared.AuthUser{ID: canonicalUserID(p.ID), Username: bareUserID(p.ID), Name: p.Name}
					var task Task
					if err := db.Take(&task, "instance_id=? AND node_index=? AND assignee_id=? AND state='PENDING' AND task_type='APPROVE'", inst.ID, idx, actor.ID).Error; err != nil {
						t.Fatal(err)
					}
					for range 2 {
						request(t, http.MethodPost, "tasks/"+task.ID+"/action", `{"action":"approve","version":1}`, task.ID, 200, 0)
					}
					assertCount(t, db, "wf_approval_logs", "task_id=? AND action='approve'", 1, task.ID)
				}
			}
			assertCount(t, db, "wf_instances", "id=? AND status='APPROVED'", 1, inst.ID)
			assertCount(t, db, "wf_writeback_events", "instance_id=? AND payload->'operations'='[]'::jsonb", 1, inst.ID)
			assertCount(t, db, "wf_event_outbox", "instance_id=? AND payload->>'event'='workflow.approved' AND attempts=0", 1, inst.ID)
		})
	}
	if got := count(t).Events - after.Events; got != 31 {
		t.Fatal("final events", got)
	}
	t.Log("31 enabled templates reached final approval with exactly one event each")
	actor = &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	for _, i := range started {
		if i.TemplateCode != "wf_purchase_contract" {
			continue
		}
		if err := db.Exec(`UPDATE wf_instances SET form_data='{"marginRate":25,"items":[{"productName":"设备","quantity":2,"unitPrice":36,"costPrice":15}]}' WHERE id=?`, i.ID).Error; err != nil {
			t.Fatal(err)
		}
		detail := string(request(t, http.MethodGet, "instances/"+i.ID, "", "", 200, 0))
		if !strings.Contains(detail, `"amount":null`) || !strings.Contains(detail, "设备") || strings.Contains(detail, "marginRate") || strings.Contains(detail, "unitPrice") || strings.Contains(detail, "costPrice") {
			t.Fatal("purchase snapshot mask")
		}
		mine := string(request(t, http.MethodGet, "tasks?mode=mine&templateCode=wf_purchase_contract", "", "", 200, 0))
		if !strings.Contains(mine, `"amount":null`) {
			t.Fatal("purchase list mask")
		}
		actor = &shared.AuthUser{ID: "user:admin", IsAdmin: true}
		if !strings.Contains(string(request(t, http.MethodGet, "instances/"+i.ID, "", "", 200, 0)), "costPrice") {
			t.Fatal("snapshot was changed")
		}
	}

	if err := db.Exec(`UPDATE sys_role_permissions SET denied_menu_keys='["wf-start","wf-instance"]' WHERE role_id='role:sales'`).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}
	actor = &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	request(t, http.MethodGet, "tasks?mode=query-instance", "", "", 403, 40301)
	request(t, http.MethodGet, "tasks?mode=mine", "", "", 200, 0)
	request(t, http.MethodPost, "instances", `{"templateCode":"wf_work_report","title":"禁止发起"}`, "disabled", 403, 40301)
	actor = &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	if err := db.Exec("INSERT INTO sys_user_action_overrides(user_id,user_name,resource_code,action_code,effect) VALUES ('user:admin','管理员','workflow','batchApprove','DENY')").Error; err != nil {
		t.Fatal(err)
	}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}
	request(t, http.MethodPost, "tasks/batch-approve", `{"taskIds":["demo-FYBX-202612-0412-3-admin"]}`, "denied", 403, 40301)
	assertCount(t, db, "wf_tasks", "id='demo-FYBX-202612-0412-3-admin' AND state='PENDING'", 1)
}
