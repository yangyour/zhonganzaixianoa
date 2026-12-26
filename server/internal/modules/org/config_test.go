package org

import (
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"zhonganoa-server/internal/shared"
)

func TestConfigInput(t *testing.T) {
	for _, tc := range []struct {
		kind, value string
		valid       bool
	}{
		{"string", "合同", true}, {"number", "-1.80e-2", true}, {"number", "NaN", false},
		{"number", "null", false}, {"number", "1e999", false}, {"number", "12x", false},
		{"boolean", "false", true}, {"boolean", "1", false}, {"json", `{"a":[1]}`, true},
		{"json", `{"a":}`, false}, {"xml", "<a/>", false},
	} {
		raw, err := json.Marshal(gin.H{"valueType": tc.kind, "configValue": tc.value})
		if err != nil {
			t.Fatal(err)
		}
		v := sysConfig{ConfigKey: "k", ConfigName: "n", ConfigGroup: "g"}
		err = v.apply(&mutation{body: raw})
		if (err == nil) != tc.valid || (tc.valid && v.ConfigValue != tc.value) {
			t.Errorf("%s %q: %v", tc.kind, tc.value, err)
		}
	}
	for _, body := range []string{
		`{"configKey":"k","configName":"n","configGroup":"g"}`,
		`{"configKey":" ","configName":"n","configGroup":"g","configValue":"v"}`,
		`{"configKey":"k","configName":"n","configGroup":"g","configValue":null}`,
		`{"configKey":"k","configName":"n","configGroup":"g","configValue":123}`,
	} {
		var v sysConfig
		if err := v.apply(&mutation{create: true, body: []byte(body)}); err == nil {
			t.Errorf("accepted %s", body)
		}
	}
}

func TestConfigCRUD(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{Logger: logger.Discard})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if err = db.AutoMigrate(&sysConfig{}); err != nil {
		t.Fatal(err)
	}
	builtin := sysConfig{ID: "builtin", ConfigKey: "sales.min_pct", ConfigName: "毛利红线", ConfigGroup: "业务红线", ValueType: "number", ConfigValue: "18", IsBuiltin: true}
	if err = db.Create(&builtin).Error; err != nil {
		t.Fatal(err)
	}

	create := mutation{id: "custom", create: true, actorID: "user:admin", body: []byte(`{"id":"other","isBuiltin":true,"updatedBy":"other","configKey":" sales.minXpct ","configName":"示例","configGroup":"合同与流程","configValue":"private-value","remark":"private-remark"}`)}
	saved, err := saveConfig(db, &create)
	if err != nil {
		t.Fatal(err)
	}
	item := saved.(*sysConfig)
	if item.ID != create.id || item.IsBuiltin || item.UpdatedBy != create.actorID || item.UpdatedAt.IsZero() || item.ConfigKey != "sales.minXpct" || item.ValueType != "string" {
		t.Fatalf("unexpected created config: %+v", item)
	}
	audit, err := json.Marshal(create.detail)
	if err != nil || strings.Contains(string(audit), "private-") || create.detail["afterData"] == nil {
		t.Fatalf("audit: %s, %v", audit, err)
	}
	duplicate := create
	duplicate.id = "duplicate"
	if _, err = saveConfig(db, &duplicate); err == nil {
		t.Fatal("accepted duplicate key")
	}

	router := gin.New()
	admin := router.Group("/api/v1/admin", func(c *gin.Context) { c.Set(shared.ContextUserKey, &shared.AuthUser{ID: "user:admin", IsAdmin: true}) })
	NewModule(&shared.Deps{DB: db}).registerConfigs(admin)
	call := func(method, path, body string, want int) []byte {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/api/v1/admin/configs"+path, strings.NewReader(body)))
		if w.Code != want {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	for query, want := range map[string]string{
		"?keyword=MIN_": "builtin", "?keyword=private-remark": "custom",
		"?keyword=18&group=ALL": "builtin", "?group=合同与流程&keyword=sales": "custom",
		"?keyword=%25": "", "?group=业务红线&keyword=private-value": "",
	} {
		var result struct{ Data []map[string]any }
		if err = json.Unmarshal(call("GET", query, "", 200), &result); err != nil {
			t.Fatal(err)
		}
		if want == "" {
			if result.Data == nil || len(result.Data) != 0 {
				t.Fatalf("%s: expected empty array", query)
			}
			continue
		}
		if len(result.Data) != 1 || result.Data[0]["id"] != want {
			t.Fatalf("%s: %+v", query, result.Data)
		}
		for _, field := range []string{"configKey", "configName", "configGroup", "configValue", "valueType", "isBuiltin", "remark", "updatedBy", "updatedAt"} {
			if _, ok := result.Data[0][field]; !ok {
				t.Errorf("missing field %s", field)
			}
		}
	}
	call("POST", "", `{"configName":"missing fields"}`, 400)
	call("DELETE", "/builtin", "", 400)
	call("PUT", "/builtin", `{"configKey":"other","isBuiltin":false}`, 400)
	call("PUT", "/builtin", `{"configValue":"invalid"}`, 400)
	call("PUT", "/custom", `{"valueType":"boolean"}`, 400)
	call("DELETE", "/missing", "", 404)

	update := mutation{id: "builtin", actorID: "user:editor", body: []byte(`{"configValue":"20.50","isBuiltin":false,"updatedBy":"other"}`)}
	if _, err = saveConfig(db, &update); err != nil {
		t.Fatal(err)
	}
	var got sysConfig
	if err = db.First(&got, "id = ?", builtin.ID).Error; err != nil {
		t.Fatal(err)
	}
	if got.ConfigKey != builtin.ConfigKey || got.ValueType != "number" || got.ConfigValue != "20.50" || !got.IsBuiltin || got.UpdatedBy != update.actorID || update.detail["beforeData"] == nil {
		t.Fatalf("partial update: %+v", got)
	}
	remove := mutation{id: "custom", remove: true}
	if _, err = saveConfig(db, &remove); err != nil {
		t.Fatal(err)
	}
	if err = db.First(&sysConfig{}, "id = ?", remove.id).Error; !errors.Is(err, gorm.ErrRecordNotFound) || remove.detail["beforeData"] == nil {
		t.Fatalf("delete: %v", err)
	}
}
