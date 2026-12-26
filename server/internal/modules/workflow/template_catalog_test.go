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
}
