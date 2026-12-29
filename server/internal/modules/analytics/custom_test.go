package analytics

import (
	"fmt"
	"github.com/gin-gonic/gin"
	"os"
	"testing"
	"zhonganoa-server/internal/shared"
)

func TestGradeScoring(t *testing.T) {
	v := gradeEvaluation{PostCategory: "销售", GradeLevel: "初级", Items: []gradeItem{{MetricID: "a", Weight: 2, Target: 1, Actual: 2, Score: 200}}}
	metrics := []gradeMetric{{ID: "a", PostCategory: "通用", ApplicableGrades: []string{"初级"}, Enabled: true}}
	if v.calculate(metrics) != nil || v.Score != 115 {
		t.Fatal(v.Score)
	}
	v.Items = append(v.Items, v.Items[0])
	if v.calculate(metrics) == nil {
		t.Fatal("duplicate accepted")
	}
}
func TestCustomAnalytics(t *testing.T) {
	db := postgresDB(t)
	for _, file := range []string{"074_channel_operations", "075_target_lines_and_graded_kpi"} {
		raw, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if err = db.Exec(string(raw)).Error; err != nil {
			t.Fatal(err)
		}
	}
	u := &shared.AuthUser{ID: "admin", IsAdmin: true}
	r := router(&shared.Deps{DB: db}, u)
	post := func(path, body string) []byte { return request(t, r, "POST", "/analytics/"+path, body, 200) }
	get := func(path string) []byte { return request(t, r, "GET", "/analytics/"+path, "", 200) }
	l := decode[customLine](t, post("target-product-lines", `{"code":"net","name":"网络","enabled":true}`))
	request(t, r, "PUT", "/analytics/target-product-lines", fmt.Sprintf(`["%s"]`, l.ID), 200)
	request(t, r, "PUT", "/analytics/target-tree", `{"year":2026,"nodeId":"user:wanghy","lineTargets":{"NET":15}}`, 200)
	tree := decode[struct{ Roots []targetNode }](t, get("target-tree?year=2026"))
	if len(tree.Roots) != 1 || tree.Roots[0].Target != 15 {
		t.Fatal(tree)
	}
	metric := decode[gradeMetric](t, post("kpi/metrics", `{"code":"aa","name":"数量","postCategory":"通用","applicableGrades":["初级"],"defaultWeight":20,"sourceType":"主管评分","enabled":true}`))
	var name string
	if err := db.Table("sys_users").Select("name").Where("id=?", "user:wanghy").Scan(&name).Error; err != nil {
		t.Fatal(err)
	}
	body := fmt.Sprintf(`{"empId":"emp-1","empName":"%s","postCategory":"销售","gradeLevel":"初级","periodType":"季度","periodValue":"2026-Q2","deadlineDate":"2026-06-30","items":[{"metricId":"%s","target":10,"actual":9,"weight":1}]}`, name, metric.ID)
	post("kpi/graded-evaluations", body)
	rows := decode[[]gradeEvaluation](t, get("kpi/graded-evaluations"))
	if len(rows) != 1 || rows[0].Score != 90 || rows[0].EmpID != "user:wanghy" || rows[0].RankNo != 1 {
		t.Fatal(rows)
	}
	u.TenantID = "other"
	if len(decode[[]customLine](t, get("target-product-lines"))) != 0 {
		t.Fatal("cross tenant")
	}
	u.IsAdmin = false
	request(t, r, "DELETE", "/analytics/target-product-lines/"+l.ID, "", 403)
}

func TestBusinessReports(t *testing.T) {
	db := postgresDB(t)
	if err := db.Exec("CREATE FUNCTION current_oa_tenant_id() RETURNS text LANGUAGE sql AS $$ SELECT 'default'::text $$").Error; err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{"073_commerce_loans_and_reviews", "074_channel_operations", "075_target_lines_and_graded_kpi"} {
		raw, err := os.ReadFile("../../../migrations/" + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if err = db.Exec(string(raw)).Error; err != nil {
			t.Fatal(err)
		}
	}
	u := &shared.AuthUser{ID: "admin", IsAdmin: true}
	deps := &shared.Deps{DB: db}
	r := router(deps, u)
	for key := range staffQueries {
		request(t, r, "GET", "/analytics/staff-business-reports?year=2026&reportType="+key, "", 200)
	}
	path := "/analytics/distributor-sales-screen?year=2026"
	request(t, r, "GET", path, "", 403)
	r = gin.New()
	RegisterRoutes(r.Group("", func(c *gin.Context) {
		c.Set(shared.ContextUserKey, u)
		c.Request = c.Request.WithContext(shared.WithProduct(c.Request.Context(), "dmp", "distributor"))
	}), deps)
	if err := db.Exec("UPDATE com_sales_contracts SET channel_id=(SELECT id FROM chn_partners LIMIT 1),sealed=true,sealed_at='2026-01-15'").Error; err != nil {
		t.Fatal(err)
	}
	data := decode[struct{ Summary struct{ DealCount int } }](t, request(t, r, "GET", path, "", 200))
	if data.Summary.DealCount == 0 {
		t.Fatal("no sales")
	}
}
