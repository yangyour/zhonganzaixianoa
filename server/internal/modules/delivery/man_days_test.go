package delivery

import (
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"zhonganoa-server/internal/shared"
)

func TestManDaysPrecision(t *testing.T) {
	if validDays(nil) {
		t.Fatal("missing days")
	}
	for _, v := range []float64{0, 0.01, 15.25, 999999.99} {
		if !validDays(&v) {
			t.Fatal(v)
		}
	}
	for _, v := range []float64{-1, 0.001, 1000000} {
		if validDays(&v) {
			t.Fatal(v)
		}
	}
}
func TestManDaysPostgres(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tx := postgresTx(t)
	for _, name := range []string{"011_consign_pmp_delivery", "065_labor_cost_rates_and_true_margin"} {
		raw, err := os.ReadFile("../../../migrations/" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if err = tx.Exec(string(raw)).Error; err != nil {
			t.Fatal(err)
		}
	}
	u := &shared.AuthUser{ID: "pm", IsAdmin: true}
	var id string
	for grade, want := range map[string]float64{"SS": 30, "S": 15, "A": 8, "标准": 3} {
		o := newOrder(OrderInput{CustomerID: "c", OrderType: "DELIVERY", ServiceProviderType: "我司服务"}, u)
		o.GradeLevel = grade
		if err := tx.Create(&o).Error; err != nil {
			t.Fatal(err)
		}
		if err := tx.Take(&o, "id=?", o.ID).Error; err != nil || o.BudgetManDays != want {
			t.Fatal(grade, o.BudgetManDays, err)
		}
		id = o.ID
	}
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set(shared.ContextUserKey, u) })
	RegisterRoutes(r.Group(""), &shared.Deps{DB: tx, Features: &testFeatures{}})
	call := func(want int) {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("PUT", "/delivery/orders/"+id+"/man-days", strings.NewReader(`{"budgetManDays":5,"actualManDays":6.25}`)))
		if w.Code != want || (want == 200 && !strings.Contains(w.Body.String(), `"actualManDays":6.25`)) {
			t.Fatal(w.Code, w.Body)
		}
	}
	call(200)
	var saved order
	if err := tx.Take(&saved, "id=?", id).Error; err != nil || saved.ActualManDays != 6.25 || saved.BudgetManDays != 5 {
		t.Fatalf("更新未落库: %v %v %v", saved.ActualManDays, saved.BudgetManDays, err)
	}
	u.IsAdmin = false
	call(403)
	u.ID = "other"
	call(404)
}
