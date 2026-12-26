package hrai

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/shared"
)

func TestLLMConfigLifecycleAndSources(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	deps := &shared.Deps{DB: db, Cfg: &config.Config{JWTSecret: uuid.NewString()}, Features: featureFlags{"synergy.portal": true}}
	admin := testAPI(t, deps, &shared.AuthUser{ID: "user:admin", IsAdmin: true})
	user := testAPI(t, deps, &shared.AuthUser{ID: "user:wanghy", DeptID: "dept:sales-1"})
	const path = "/ai/llm-config"
	user("POST", path, "{}", 403)
	user("DELETE", path, "", 403)
	key := uuid.NewString()
	payload := fmt.Sprintf(`{"mode":"custom_api","providerName":"服务商","modelName":"test-model","endpointUrl":"https://example.invalid/ai?api-version=2025","apiKey":%q,"includeCompanyArticles":false,"includeLiveBusinessData":false}`, key)
	check := func(body string) {
		t.Helper()
		for _, s := range []string{"private", key, "api_key_enc", "apiKeyEnc"} {
			if strings.Contains(body, s) {
				t.Fatal("sensitive config field returned")
			}
		}
		for _, s := range []string{`"hasApiKey":true`, `"apiKeyMasked":"sk-****"`, `"apiKey":"sk-****"`, `"includeCompanyArticles":false`, `"modelName":"test-model"`, `"mode":"custom_api"`, "https://example.invalid/ai?api-version=2025"} {
			if !strings.Contains(body, s) {
				t.Fatal("missing field", s)
			}
		}
	}
	const legacy = "https://reader:private@example.invalid/ai?token=private&api-version=2025"
	admin("POST", path, fmt.Sprintf(`{"mode":"custom_api","endpointUrl":%q}`, legacy), 400)
	if safeEndpoint(legacy) != "https://example.invalid/ai?api-version=2025" {
		t.Fatal("legacy credential masking")
	}
	check(admin("POST", path, payload, 200))
	admin("POST", path, "{}", 409)
	check(admin("PUT", path, `{"apiKey":"sk-****"}`, 200))
	check(admin("GET", path, "", 200))
	var secret string
	if err := db.Raw("SELECT api_key_enc FROM ai_llm_configs WHERE id='default'").Row().Scan(&secret); err != nil || secret == "" || strings.Contains(secret, key) {
		t.Fatal("key not encrypted")
	}
	if err := db.Exec(`CREATE TABLE syn_info_articles(id text,category text,title text,content text,target_audience text,date date,pinned boolean);
        INSERT INTO syn_info_articles VALUES('a','公司公告','季度材料收集','提交时间为周一','全体员工','2020-01-01',false),
        ('b','公司公告','季度材料收集','限研发部门','dept:dev','2020-01-01',true)`).Error; err != nil {
		t.Fatal(err)
	}
	search := func(include, want bool) {
		t.Helper()
		raw := user("POST", "/ai/rag-search", fmt.Sprintf(`{"query":"季度材料收集","includeArticles":%t,"topK":1}`, include), 200)
		if strings.Contains(raw, "限研发部门") || strings.Contains(raw, "提交时间为周一") != want || strings.Contains(raw, `"sourceType":"article"`) != want {
			t.Fatal("article visibility mismatch")
		}
	}
	search(true, false)
	if raw := admin("PUT", path, `{"clearApiKey":true,"includeCompanyArticles":true}`, 200); !strings.Contains(raw, `"hasApiKey":false`) || !strings.Contains(raw, `"includeLiveBusinessData":false`) {
		t.Fatal("partial config update")
	}
	search(false, false)
	search(true, true)
	admin("PUT", path, payload, 200)
	admin("DELETE", path, "", 200)
	var n int
	if err := db.Raw("SELECT count(*) FROM ai_llm_configs").Row().Scan(&n); err != nil || n != 0 {
		t.Fatal("configuration was retained")
	}
	if raw := admin("GET", path, "", 200); !strings.Contains(raw, `"mode":"local_rag"`) || !strings.Contains(raw, `"hasApiKey":false`) {
		t.Fatal("default not restored")
	}
	admin("POST", path, "{}", 200)
}
