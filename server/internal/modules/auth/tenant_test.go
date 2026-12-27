package auth

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/golang-jwt/jwt/v5"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

func TestTenantTokenCompatibility(t *testing.T) {
	m := testModule()
	s := session{ID: "id", UserID: "user", TenantID: "enterprise-b", CreatedAt: time.Now(), ExpiresAt: time.Now().Add(time.Hour)}
	raw, err := m.signToken(s)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := m.parseToken(raw)
	if err != nil || claims.TenantID != s.TenantID {
		t.Fatal(claims, err)
	}
	legacy, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims.RegisteredClaims).SignedString([]byte(m.deps.Cfg.JWTSecret))
	if err != nil {
		t.Fatal(err)
	}
	old, err := m.parseToken(legacy)
	if err != nil || old.TenantID != "default" {
		t.Fatal(old, err)
	}
}

func TestInactiveTenantLogin(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"))
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	if err = db.Exec(`CREATE TABLE sys_tenants(id text,code text,name text,status text,expire_date date);
 INSERT INTO sys_tenants VALUES('a','a','A','suspended',NULL),('b','b','B','active','2000-01-01'),('default','default','主企业','active',NULL)`).Error; err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	r.POST("/login", NewModule(&shared.Deps{DB: db}).login)
	for _, id := range []string{"a", "b"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("POST", "/login", strings.NewReader(`{"tenantCode":"`+id+`","username":"same","password":"unused"}`)))
		if w.Code != 403 || !strings.Contains(w.Body.String(), "到期") {
			t.Fatal(w.Code, w.Body.String())
		}
	}
}
