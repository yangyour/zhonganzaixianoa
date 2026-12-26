package analytics

import (
	"fmt"
	"strings"
	"testing"
	"zhonganoa-server/internal/shared"
)

func TestMonthlySalesAndMultiBrandDetails(t *testing.T) {
	db := postgresDB(t)
	flags := switches{}
	deps := &shared.Deps{DB: db, Features: flags}
	self := router(deps, &shared.AuthUser{ID: "user:wanghy"})
	admin := router(deps, &shared.AuthUser{ID: "admin", IsAdmin: true})
	if err := db.Exec(`
 INSERT INTO tgt_quarter_ratios VALUES(2091,12,21,30,37);
 INSERT INTO tgt_sales_targets VALUES ('rep',2091,'user:wanghy',100,0,0),('peer',2091,'user:fangm',100,0,0);
 INSERT INTO tgt_sales_product_lines VALUES ('rep','甲',20,true),('rep','乙',30,false),('rep','丙',50,false),('peer','甲',100,false);
 INSERT INTO crm_customers(id,code,name,normalized_name,owner_id,output_y1)
 SELECT id,id,id,id,'user:wanghy',800000 FROM (VALUES ('cust1'),('cust2'),('cust3'),('cust4')) c(id);
 INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,contract_mode,total_amount,sealed,sealed_at,brand)
 SELECT id,id,id,id,customer,customer,uid,uid,'d','自产',amount,sealed,stamp::timestamptz,brand FROM (VALUES
 ('jan','cust1','user:wanghy',499.99,true,'2090-12-31 16:00:00+00','甲'),
 ('XSHT-XF-jan','cust1','user:wanghy',400.02,true,'2091-01-31 15:59:59+00','乙'),
 ('excluded','cust3','user:wanghy',80000,true,'2091-01-12','丙'),
 ('feb','cust2','user:wanghy',70000,true,'2091-01-31 16:00:00+00','甲'),
 ('draft','cust4','user:wanghy',99999,false,'2091-01-02','甲'),
 ('other','cust4','user:fangm',90000,true,'2091-01-12','甲'),
 ('no-brand','cust4','user:wanghy',0.01,true,'2091-12-31 23:59:59+08','')) c(id,customer,uid,amount,sealed,stamp,brand);
 INSERT INTO sal_projects(id,project_no,name,customer_id,customer_name,owner_id,owner_name,dept_id,dept_name,expected_amount,risk_type,stage,expected_sign_date,win_status,vendor_brands_json)
 SELECT id,id,id,customer,customer,'user:wanghy','王海洋','d','销售',amount,'常规',stage,stamp::date,'必签',jsonb_build_array(brand) FROM (VALUES
 ('products','cust2',7000,'2-1','2091-01-12','甲'),
 ('only-pipeline','cust4',3000,'2-1','2091-01-01','丁'),
 ('outside','cust3',6000,'2-1','2091-02-01','甲'),
 ('closed','cust4',6000,'4-1','2091-01-01','甲')) p(id,customer,amount,stage,stamp,brand);
 INSERT INTO sal_project_products(id,project_id,vendor_brand,product_model,quantity,unit_price,subtotal) VALUES
 ('part1','products','甲','m1',1,2000,2000),('part2','products','乙','m2',1,1000,1000),('part3','products','丙','m3',1,4000,4000);
 `).Error; err != nil {
		t.Fatal(err)
	}
	type sandboxData struct {
		Summary      progress
		PeriodFactor float64
	}
	for month := 1; month <= 12; month++ {
		path := fmt.Sprintf("/targets/sales-sandbox?year=2091&period=MONTH&month=%d", month)
		got := decode[sandboxData](t, request(t, self, "GET", path, "", 200))
		wantTarget := []float64{4, 7, 10, 12.333333}[(month-1)/3]
		signed := map[int]float64{1: 8.090001, 2: 7, 12: .000001}[month]
		pipeline := map[int]float64{1: 1, 2: .6}[month]
		if got.Summary.TotalTargetWan != wantTarget || got.Summary.SignedWan != signed || got.Summary.MustWinWan != pipeline || got.Summary.PipelineWan != pipeline {
			t.Errorf("month %d: %+v", month, got)
		}
	}
	request(t, self, "GET", "/targets/sales-sandbox?year=2091&period=MONTH&month=13", "", 400)
	type result struct {
		Brands     []string
		Total      node
		BrandStats map[string]struct {
			NewWan, RenewWan, PipelineWan float64
			ClientCount                   int
		}
		CoveredCustomers int
		CustomerOp       customerOpSummary
	}
	const base = "/analytics/bi-matrix?year=2091&period=MONTH&month=1&"
	get := func(suffix string) result {
		t.Helper()
		return decode[result](t, request(t, self, "GET", base+suffix, "", 200))
	}
	for _, mode := range []string{"originalTarget", "productOp"} {
		for _, filter := range []string{"brand=甲&brand=乙", "brands=乙,甲,乙"} {
			v := get("mode=" + mode + "&" + filter)
			a, b := v.BrandStats["甲"], v.BrandStats["乙"]
			if len(v.Brands) != 2 || len(v.BrandStats) != 2 || v.CoveredCustomers != 2 || a.ClientCount != 2 || b.ClientCount != 2 ||
				a.NewWan != .049999 || a.RenewWan != 0 || b.NewWan != 0 || b.RenewWan != .040002 || a.PipelineWan != .2 || b.PipelineWan != .1 ||
				v.Total.Total.SignedWan != .090001 || v.Total.Total.TargetWan != 2 {
				t.Errorf("%s %s: %+v", mode, filter, v)
			}
		}
	}
	v := get("mode=productOp&brand=甲,乙&contractType=续费")
	if v.Total.Total.SignedWan != .040002 || v.BrandStats["甲"].NewWan != 0 || v.BrandStats["乙"].RenewWan != .040002 {
		t.Fatal(v)
	}
	v = get("mode=productOp&brand=丁")
	if strings.Join(v.Brands, ",") != "丁" || v.CoveredCustomers != 1 || v.BrandStats["丁"].PipelineWan != .3 || v.Total.Total.SignedWan != 0 {
		t.Fatal(v)
	}
	v = get("mode=productOp&brand=未知")
	if len(v.Brands) != 0 || len(v.BrandStats) != 0 || v.CoveredCustomers != 0 || v.Total.Total.SignedWan != 0 {
		t.Fatal(v)
	}
	v = decode[result](t, request(t, admin, "GET", base+"mode=strategicTarget&brand=甲,乙", "", 200))
	if strings.Join(v.Brands, ",") != "甲" || len(v.BrandStats) != 1 || v.CoveredCustomers != 2 || v.BrandStats["甲"].NewWan != .049999 || v.BrandStats["甲"].PipelineWan != .2 {
		t.Fatal(v)
	}
	v = get("mode=customerOp&brand=甲,乙")
	if v.CustomerOp.TotalCustomers != 2 || v.CustomerOp.TotalOutputWan != .090001 || v.CustomerOp.RenewAmtWan != .040002 {
		t.Fatal(v)
	}
	flags["sales.projects"] = true
	v = get("mode=productOp&brand=甲,乙")
	if v.CoveredCustomers != 1 || v.BrandStats["甲"].PipelineWan != 0 {
		t.Fatal(v)
	}
}
