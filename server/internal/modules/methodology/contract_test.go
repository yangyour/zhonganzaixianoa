package methodology

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/shared"
)

func testContractEditions(t *testing.T, tx *gorm.DB, flags *features, u *shared.AuthUser, deps *shared.Deps, call func(string, string, string, int) string, run func(string)) {
	prev, oldUser, client := *flags, *u, deps.MinIO
	defer func() { *flags = prev; *u = oldUser; deps.MinIO = client }()
	mock := attachmentTransport(func(r *http.Request) (*http.Response, error) {
		if r.Method != "PUT" || !strings.HasPrefix(r.URL.Path, "/zhonganoa-files/commerce/seals/") {
			t.Fatal("unexpected object request")
		}
		return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
	})
	storage, err := minio.New("storage.invalid", &minio.Options{Transport: mock, Region: "us-east-1", BucketLookup: minio.BucketLookupPath})
	if err != nil {
		t.Fatal(err)
	}
	deps.MinIO = storage
	preset := seedConfig(t)
	for _, edition := range []string{"basic", "elite", "pro", "enterprise"} {
		t.Log("七步推进与销售合同", edition)
		flags.edition, flags.price = edition, edition != "basic"
		u.ID, u.IsAdmin = "user:owner", true
		run(`INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,stage,win_rate,expected_amount,risk_type)
        VALUES ('` + edition + `','` + edition + `','项目','crm:002082','深圳市思乐数据技术有限公司','user:owner','销售','d','部门','1-1',20,100,'无风险');
        INSERT INTO sal_project_products(id,project_id,product_name,product_model,vendor_brand,quantity,unit_price,subtotal)
        VALUES ('` + edition + `','` + edition + `','设备','S2','华三',2,50,100)`)
		base := "sales/projects/" + edition + "/"
		start := base + "sales-contract"
		advance := base + "advance-stage"
		form := `{"title":"项目合同","businessType":"自产","amount":"100.00","paymentTermDays":0}`
		if edition != "basic" {
			call("POST", start, form, 400)
		}
		for i, stage := range preset.Stages[:6] {
			for _, cp := range stage.Checkpoints {
				if cp.Required {
					call("POST", base+"checkpoints", `{"checkpointKey":"`+cp.ID+`","checked":true}`, 200)
				}
			}
			if i < 5 {
				call("POST", advance, `{"currentStage":"`+stageCodes[i]+`"}`, 200)
			}
		}
		if edition == "basic" || edition == "elite" {
			run("UPDATE sal_project_products SET list_price=100 WHERE project_id='" + edition + "'")
		}
		if edition == "basic" {
			call("POST", start, form, 403)
			call("POST", advance, `{"targetStage":"4-0"}`, 200)
			var n int64
			if err := tx.Table("com_sales_contracts").Where("project_id=?", edition).Count(&n).Error; err != nil || n != 0 {
				t.Fatal("basic dispatched contract", err)
			}
			continue
		}
		if edition == "elite" {
			if msg := call("POST", start, form, 400); !strings.Contains(msg, "价格审批") {
				t.Fatal(msg)
			}
			path := "sales/price-approvals"
			call("POST", path, `{"projectId":"elite","items":[{"qty":1,"unitPrice":100}]}`, 400)
			call("POST", path, `{"projectId":"elite","linkedProjectId":"pro","items":[{"qty":1,"unitPrice":100,"costPrice":50}]}`, 400)
			var quote Approval
			if err := json.Unmarshal([]byte(call("POST", path, `{"projectId":"elite","items":[{"qty":2,"brand":"华三","model":"S2","productName":"设备","listPrice":100,"unitPrice":50,"costPrice":48}]}`, 200)), &quote); err != nil || !quote.BelowRedline {
				t.Fatal(err)
			}
			for range 4 {
				call("POST", start, form, 400)
				var task workflow.Task
				if err := tx.Where("instance_id=? AND state='PENDING'", quote.WorkflowID).Take(&task).Error; err != nil {
					t.Fatal(err)
				}
				u.ID = task.AssigneeID
				call("POST", "workflows/tasks/"+task.ID+"/action", `{"action":"approve"}`, 200)
				u.ID = "user:owner"
			}
			if msg := call("POST", start, form, 400); !strings.Contains(msg, "同步") {
				t.Fatal(msg)
			}
			call("POST", base+"sync-quotation", `{"quotationId":"`+quote.ID+`"}`, 200)
			run("UPDATE wf_instances SET amount=99 WHERE id='" + quote.WorkflowID + "'")
			call("POST", start, form, 400)
			run("UPDATE wf_instances SET amount=100 WHERE id='" + quote.WorkflowID + "'")
		}
		call("POST", advance, "", 400)
		call("POST", start, "{}", 400)
		run("UPDATE sal_projects SET customer_id='unlinked' WHERE id='" + edition + "'")
		call("POST", start, form, 400)
		run("UPDATE sal_projects SET customer_id='crm:002082' WHERE id='" + edition + "'")
		call("POST", start, strings.Replace(form, "100.00", "99.00", 1), 400)
		u.IsAdmin = false
		call("POST", start, form, 403)
		u.IsAdmin = true
		var instance workflow.Instance
		for range 2 {
			var got workflow.Instance
			if err := json.Unmarshal([]byte(call("POST", start, form, 200)), &got); err != nil || got.RelatedBizType != "salesContract" || got.RelatedBizID == "" || instance.ID != "" && got.ID != instance.ID {
				t.Fatal("invalid contract workflow", err)
			}
			instance = got
		}
		call("POST", advance, "", 400)
		for range 4 {
			var task workflow.Task
			if err := tx.Where("instance_id=? AND state='PENDING' AND task_type='APPROVE'", instance.ID).Take(&task).Error; err != nil {
				t.Fatal(err)
			}
			u.ID = task.AssigneeID
			call("POST", "workflows/tasks/"+task.ID+"/action", `{"action":"approve"}`, 200)
		}
		u.ID = "user:owner"
		call("POST", advance, "", 400)
		id := instance.RelatedBizID
		call("POST", "commerce/sales-contracts/"+id+"/seal", "{}", 200)
		var node string
		if err := tx.Table("com_sales_contracts").Where("id=? AND project_id=? AND customer_id='crm:002082' AND sealed", id, edition).Select("fulfillment_node").Row().Scan(&node); err != nil || edition == "elite" && node != "已完成" || edition != "elite" && node != "待采购" {
			t.Fatal("wrong contract link or node", node, err)
		}
		call("POST", advance, `{"contractId":"missing"}`, 400)
		run("UPDATE sal_projects SET expected_amount=99 WHERE id='" + edition + "'")
		call("POST", advance, "", 400)
		run("UPDATE sal_projects SET expected_amount=100 WHERE id='" + edition + "'")
		if got := call("POST", advance, `{"targetStage":"合同签约"}`, 200); !strings.Contains(got, id) {
			t.Fatal("missing signed contract")
		}
		call("POST", advance, "", 400)
	}
}
