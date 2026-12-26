package auth

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/shared"
)

func testModule() *Module {
	return NewModule(&shared.Deps{Cfg: &config.Config{JWTSecret: "unit-test-key", RedisKeyPrefix: "zhonganoa:"}})
}

func TestJWT(t *testing.T) {
	m := testModule()
	now := time.Now()
	s := session{ID: "sid", UserID: "user", CreatedAt: now, ExpiresAt: now.Add(time.Hour)}
	token, err := m.signToken(s)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := m.parseToken(token)
	if err != nil || claims.ID != s.ID || claims.Subject != s.UserID || claims.ExpiresAt.Unix() != s.ExpiresAt.Unix() {
		t.Fatalf("claims = %v, err = %v", claims, err)
	}
	m.deps.Cfg.JWTSecret = "different-test-key"
	if _, err := m.parseToken(token); err == nil {
		t.Fatal("accepted invalid signature")
	}
	m = testModule()
	for _, tc := range []struct {
		name   string
		alg    jwt.SigningMethod
		expiry *jwt.NumericDate
	}{
		{"wrong method", jwt.SigningMethodHS384, claims.ExpiresAt},
		{"no expiration", jwt.SigningMethodHS256, nil},
		{"expired", jwt.SigningMethodHS256, jwt.NewNumericDate(now.Add(-time.Minute))},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := *claims
			c.ExpiresAt = tc.expiry
			raw, err := jwt.NewWithClaims(tc.alg, c).SignedString([]byte(m.deps.Cfg.JWTSecret))
			if err != nil {
				t.Fatal(err)
			}
			if _, err := m.parseToken(raw); err == nil {
				t.Fatal("invalid token accepted")
			}
		})
	}
}

func TestPassword(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("correct"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	if !matches(string(hash), "correct") || matches(string(hash), "wrong") || matches("invalid", "correct") {
		t.Fatal("bcrypt password check failed")
	}
}

// Capture the exact Redis operations without requiring a network connection.
type redisHook struct{ values map[string]any }

func (h redisHook) DialHook(next redis.DialHook) redis.DialHook { return next }
func (h redisHook) ProcessHook(redis.ProcessHook) redis.ProcessHook {
	return func(_ context.Context, cmd redis.Cmder) error {
		keys := cmd.Args()
		cmd.(*redis.SliceCmd).SetVal([]any{h.values[keys[1].(string)], h.values[keys[2].(string)]})
		return nil
	}
}
func (h redisHook) ProcessPipelineHook(redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return func(_ context.Context, cmds []redis.Cmder) error {
		for _, cmd := range cmds {
			args := cmd.Args()
			switch cmd.Name() {
			case "set":
				h.values[args[1].(string)] = args[2]
			case "del":
				delete(h.values, args[1].(string))
			}
		}
		return nil
	}
}

func TestBlacklistBlocksImmediately(t *testing.T) {
	m := testModule()
	client := redis.NewClient(&redis.Options{})
	defer client.Close()
	values := map[string]any{"zhonganoa:session:sid": "user"}
	client.AddHook(redisHook{values})
	m.deps.Redis = client
	s := session{ID: "sid", UserID: "user", CreatedAt: time.Now(), ExpiresAt: time.Now().Add(time.Hour)}
	token, err := m.signToken(s)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/auth/me", m.AuthMiddleware(), m.me)
	req := httptest.NewRequest("GET", "/auth/me", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	start := time.Now()
	if err := m.blacklist(context.Background(), s); err != nil {
		t.Fatal(err)
	}
	if values["zhonganoa:blacklist:sid"] == nil || values["zhonganoa:session:sid"] != nil {
		t.Fatal("wrong revocation keys")
	}
	// Even a stale session marker cannot override the blacklist.
	values["zhonganoa:session:sid"] = "user"
	router.ServeHTTP(w, req)
	if w.Code != 401 || !strings.Contains(w.Body.String(), `"code":40101`) || time.Since(start) >= time.Second {
		t.Fatalf("revoked token: %d %s", w.Code, w.Body.String())
	}
}
