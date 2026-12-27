package delivery

import (
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"

	"zhonganoa-server/internal/shared"
)

func TestConfiguredGates(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Exec(`CREATE TABLE sys_configs(config_key text,config_value text);
 INSERT INTO sys_configs VALUES('consign.kcp.required_grades','["S"]');
 CREATE TABLE sys_business_rule_sets(rule_key text,payload text)`).Error; err != nil {
		t.Fatal(err)
	}
	rules, err := loadRules(db)
	if err != nil || rules.needsKCP(&order{GradeLevel: "A"}) || !rules.needsKCP(&order{GradeLevel: "S"}) {
		t.Fatal(rules, err)
	}
	if err = db.Exec(`INSERT INTO sys_business_rule_sets VALUES ('delivery','{
 "gradeThresholdsWan":{"ss":60,"s":45,"a":10},"kcpRequiredGrades":["SS"],
 "deliveryChecklist":[{"key":"optional","required":false,"stage":"启动"},{"key":"ready","stage":"启动","required":true}],
 "testChecklist":[],"requireReviewApprovalBeforePush":true}')`).Error; err != nil {
		t.Fatal(err)
	}
	rules, err = loadRules(db)
	if err != nil {
		t.Fatal(err)
	}
	o := rules.newOrder(OrderInput{OrderType: "DELIVERY", ContractAmount: 450000}, &shared.AuthUser{})
	if len(o.Checklist) != 2 || o.GradeLevel != "S" || rules.needsKCP(&o) {
		t.Fatal(o)
	}
	if _, e := rules.nextStage(&o, true); e == nil {
		t.Fatal("missing required item")
	}
	o.Checklist["ready"] = true
	if _, e := rules.nextStage(&o, true); e != nil {
		t.Fatal(e)
	}
	o.PMPStage = "复核"
	for _, status := range []string{"", "NOT_SUBMITTED", "PENDING", "REJECTED", "APPROVED"} {
		o.ApprovalStatus = status
		if next, e := rules.nextStage(&o, true); (e == nil && next == "推送") != (status == "APPROVED") {
			t.Fatal(status, next, e)
		}
	}
	if test := rules.newOrder(OrderInput{OrderType: "POC_TEST"}, &shared.AuthUser{}); len(test.Checklist) != 0 {
		t.Fatal(test)
	}
}
