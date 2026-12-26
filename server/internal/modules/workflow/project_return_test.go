package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func TestStartProjectScope(t *testing.T) {
	db := testDB(t)
	for _, file := range []string{"002_edition_rbac.sql", "008_sales_leads_projects.sql"} {
		data, err := os.ReadFile("../../../migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		if err = db.Exec(string(data)).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Exec(`INSERT INTO sal_projects(id,project_no,name,owner_id,owner_name,dept_id,dept_name,customer_name,expected_amount,risk_type,collaborators)
      VALUES('mine','qa-a','A','user:wanghy','A','sales','sales','A',1,'无风险','["user:lijh"]'),
            ('peer','qa-b','B','user:fangm','B','sales','sales','B',1,'无风险','[]')`).Error; err != nil {
		t.Fatal(err)
	}
	deps := &shared.Deps{DB: db}
	if _, err := rbac.NewModule(deps); err != nil {
		t.Fatal(err)
	}
	user := &shared.AuthUser{ID: "user:wanghy", RoleIDs: []string{"role:sales"}}
	router := gin.New()
	NewModule(deps).RegisterRoutes(router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, user) }))
	post := func(fields string, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		body := `{"templateCode":"wf_followup","title":"项目跟进",` + fields + `}`
		router.ServeHTTP(w, httptest.NewRequest("POST", "/api/v1/workflows/instances", strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s got %d want %d", fields, w.Code, want)
		}
		if want == 200 {
			var result struct{ Data Instance }
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			assertCount(t, db, "wf_instances", "id=? AND related_biz_type='project' AND related_biz_id='mine'", 1, result.Data.ID)
		}
	}
	const mine = `"relatedBizType":"project","relatedBizId":"mine","formData":{"linkedProjectId":"mine"}`
	post(`"relatedBizType":"project","relatedBizId":"missing"`, 404)
	post(`"relatedBizType":"project","relatedBizId":"peer"`, 404)
	post(`"formData":{"linkedProjectId":"peer"}`, 404)
	post(`"relatedBizType":"project","relatedBizId":"mine","formData":{"linkedProjectId":"peer"}`, 400)
	post(`"relatedBizType":"project","relatedBizId":""`, 400)
	post(`"formData":{"linkedProjectId":123}`, 400)
	assertCount(t, db, "wf_instances", "title='项目跟进'", 0)
	post(mine, 200)
	post(`"formData":{"linkedProjectId":"mine"}`, 200)
	user = &shared.AuthUser{ID: "user:lijh", RoleIDs: []string{"role:presales"}}
	post(mine, 200)
	post(`"relatedBizType":"project","relatedBizId":"peer"`, 404)
	user = &shared.AuthUser{ID: "user:wanghy", DataScope: shared.ScopeAll}
	post(mine, 403)
	assertCount(t, db, "wf_instances", "title='项目跟进'", 3)
	assertCount(t, db, "wf_tasks", "instance_id IN (SELECT id FROM wf_instances WHERE title='项目跟进')", 3)
}

func TestReturnToPriorApproval(t *testing.T) {
	db := testDB(t)
	module := NewModule(&shared.Deps{DB: db})
	ctx := context.Background()
	actor := &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	router := gin.New()
	module.RegisterRoutes(router.Group("/api/v1", func(c *gin.Context) { c.Set(shared.ContextUserKey, actor) }))
	instance, err := module.service.start(ctx, actor, StartRequest{TemplateCode: "wf_sales_contract", Title: "退回会签"})
	if err != nil {
		t.Fatal(err)
	}
	pending := func(want int) []Task {
		t.Helper()
		var tasks []Task
		if err := db.Where("instance_id=? AND task_type='APPROVE' AND state='PENDING'", instance.ID).Order("id").Find(&tasks).Error; err != nil || len(tasks) != want {
			t.Fatalf("pending tasks %d want %d, %v", len(tasks), want, err)
		}
		return tasks
	}
	act := func(id, action, target, key string, want int) {
		t.Helper()
		payload, err := json.Marshal(gin.H{"action": action, "comment": "复查", "rejectNodeName": target})
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest("POST", "/api/v1/workflows/tasks/"+id+"/action", strings.NewReader(string(payload)))
		r.Header.Set("Idempotency-Key", key)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %q: got %d want %d", action, target, w.Code, want)
		}
	}
	initial := pending(2)
	for _, task := range initial {
		act(task.ID, "approve", "", "", 200)
	}
	act(pending(1)[0].ID, "approve", "", "", 200)
	last := pending(1)[0]
	for _, label := range []string{" ", "不存在", instance.Nodes[0].Label, instance.Nodes[4].Label, instance.Nodes[5].Label, instance.Nodes[6].Label} {
		act(last.ID, "reject", label, "", 400)
	}
	target := instance.Nodes[2].Label
	act(last.ID, "approve", target, "", 400)
	actor = &shared.AuthUser{ID: "user:fangm"}
	act(last.ID, "reject", target, "", 403)
	actor = &shared.AuthUser{ID: "user:admin", IsAdmin: true}
	assertCount(t, db, "wf_tasks", "id=? AND state='PENDING' AND version=1", 1, last.ID)
	for range 2 {
		act(last.ID, "reject", target, "return-once", 200)
	}
	act(last.ID, "reject", instance.Nodes[3].Label, "return-once", 409)
	assertCount(t, db, "wf_approval_logs", "task_id=? AND action='reject' AND target_name=?", 1, last.ID, target)
	assertCount(t, db, "wf_instances", "id=? AND status='RUNNING' AND current_node_index=2", 1, instance.ID)
	assertCount(t, db, "wf_tasks", "instance_id=? AND task_type='CC' AND state='CANCELLED'", 2, instance.ID)
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 0, instance.ID)
	for _, task := range pending(2) {
		if task.ID == initial[0].ID || task.ID == initial[1].ID || task.NodeIndex != 2 {
			t.Fatal("old approval task reused")
		}
		act(task.ID, "approve", "", "", 200)
	}
	act(pending(1)[0].ID, "approve", "", "", 200)
	act(pending(1)[0].ID, "approve", "", "", 200)
	assertCount(t, db, "wf_instances", "id=? AND status='APPROVED'", 1, instance.ID)
	assertCount(t, db, "wf_writeback_events", "instance_id=?", 1, instance.ID)

	for _, label := range []string{"提交申请", instance.Nodes[1].Label} {
		other, err := module.service.start(ctx, actor, StartRequest{TemplateCode: "wf_sales_contract", Title: "退回发起人"})
		if err != nil {
			t.Fatal(err)
		}
		var first Task
		if err := db.Take(&first, "instance_id=?", other.ID).Error; err != nil {
			t.Fatal(err)
		}
		act(first.ID, "reject", label, "", 200)
		assertCount(t, db, "wf_instances", "id=? AND status='REJECTED'", 1, other.ID)
		assertCount(t, db, "wf_tasks", "instance_id=? AND state='PENDING'", 0, other.ID)
		assertCount(t, db, "wf_approval_logs", "instance_id=? AND action='reject' AND comment='复查' AND target_name=?", 1, other.ID, label)
	}
	instance.CurrentNodeIndex = 5
	instance.Nodes[3].Label = target
	if _, err := previousApproval(db, instance, target); !errors.Is(err, errInvalid) {
		t.Fatal("ambiguous label accepted")
	}
	instance.Nodes[3].Label = "复核"
	instance.ID = "no-history"
	if _, err := previousApproval(db, instance, target); !errors.Is(err, errInvalid) {
		t.Fatal("unvisited node accepted")
	}
}
