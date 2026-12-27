//go:build integration && linux

package main

import (
	"context"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/shared"
)

// Browser tests use the real routes and migrations. No published TCP port, live schema,
// shared JWT signing key, customer cache, outbound queue or ERP worker is used.
func TestIsolatedPages(t *testing.T) {
	dir := os.Getenv("OA_PAGE_DIR")
	if dir == "" {
		t.Skip("set OA_PAGE_DIR to a private, empty directory")
	}
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() || info.Mode().Perm() != 0700 || !filepath.IsAbs(dir) {
		t.Fatal("need private test directory")
	}
	cfg := config.Load()
	if cfg.PGDatabase != "zhonganoa" || cfg.PGUser != "zhonganoa_app" || cfg.PGHost != "127.0.0.1" || cfg.PGPort != "12060" || cfg.RedisDB != 6 || cfg.RedisAddr != "127.0.0.1:12070" || cfg.RedisKeyPrefix != "zhonganoa:" {
		t.Fatal("unexpected OA configuration")
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	ctx, deadline := context.WithTimeout(ctx, 90*time.Minute)
	defer deadline()
	schema := "page_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	cfg.RedisKeyPrefix += schema + ":"
	cfg.EmbeddingBaseURL = "http://127.0.0.1:11434/v1/embeddings"
	cfg.JWTSecret = uuid.NewString() + uuid.NewString()
	t.Setenv("JWT_SECRET", cfg.JWTSecret)
	t.Setenv("OA_OAUTH_KEY", uuid.NewString())
	t.Setenv("AI_KEY_ENCRYPTION_KEY", "")
	for _, name := range []string{"ERP_API_URL", "ERP_SIGNING_SECRET", "WECOM_OCR_URL", "WECOM_WEBHOOK_SECRET", "MSP_DISPATCH_URL", "MSP_WEBHOOK_SECRET", "FINANCE_WEBHOOK_SECRET", "EMBEDDING_API_URL"} {
		t.Setenv(name, "")
	}
	conn := url.URL{Scheme: "postgres", Host: cfg.PGHost + ":" + cfg.PGPort, Path: cfg.PGDatabase, User: url.UserPassword(cfg.PGUser, cfg.PGPassword)}
	conn.RawQuery = url.Values{"sslmode": {cfg.PGSSLMode}, "TimeZone": {"Asia/Shanghai"}, "search_path": {schema}}.Encode()
	db, err := gorm.Open(postgres.Open(conn.String()), &gorm.Config{Logger: logger.Discard})
	if err != nil {
		t.Fatal("test database unavailable")
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	pool.SetMaxOpenConns(3)
	pool.SetMaxIdleConns(1)
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	check(db.Exec("CREATE SCHEMA " + schema).Error)
	// A full schema has over a hundred relations. Serialize teardown across suites
	// so several simultaneous exits cannot exhaust the host's lock table.
	defer func() {
		check(db.Transaction(func(tx *gorm.DB) error {
			if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended('zhonganoa:page:cleanup',0))").Error; err != nil {
				return err
			}
			return tx.Exec("DROP SCHEMA " + schema + " CASCADE").Error
		}))
	}()
	var active string
	check(db.Raw("SELECT current_schema()").Row().Scan(&active))
	if active != schema {
		t.Fatal("test schema not selected")
	}
	check(database.RunMigrations(db, "migrations"))
	// A fresh isolated tenant can use a per-run login without storing a shared seed password.
	if password := os.Getenv("OA_E2E_PASSWORD"); password != "" {
		hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
		check(err)
		check(db.Exec("UPDATE sys_users SET password_hash = ? WHERE status = 'active'", string(hash)).Error)
	}
	cache, err := infra.ConnectRedis(cfg)
	if err != nil {
		t.Fatal("OA test cache unavailable")
	}
	defer cache.Close()
	defer func() {
		var cur uint64
		for {
			keys, next, e := cache.Scan(context.Background(), cur, cfg.RedisKeyPrefix+"*", 200).Result()
			if e != nil {
				t.Error("test cache cleanup failed")
				break
			}
			if len(keys) > 0 {
				check(cache.Del(context.Background(), keys...).Err())
			}
			cur = next
			if cur == 0 {
				break
			}
		}
	}()
	gin.SetMode(gin.TestMode)
	r, err := newRouter(&shared.Deps{Cfg: cfg, DB: db, Redis: cache})
	check(err)
	// Serve only the frozen Vite bundle, never the repository or server environment.
	dist := os.Getenv("OA_PAGE_DIST")
	var assets http.Handler
	if dist != "" {
		if !filepath.IsAbs(dist) || filepath.Base(dist) != "dist" {
			t.Fatal("use an absolute Vite dist path")
		}
		if _, err := os.Stat(filepath.Join(dist, "index.html")); err != nil {
			t.Fatal("missing Vite build")
		}
		assets = http.StripPrefix("/assets/", http.FileServer(http.Dir(filepath.Join(dist, "assets"))))
	}
	socket := filepath.Join(dir, "api.sock")
	l, err := net.Listen("unix", socket)
	check(err)
	defer l.Close()
	server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		w.Header().Set("X-OA-Isolated", schema)
		if q.URL.Path == "/api/v1/admin/system/settings/test" || strings.HasPrefix(q.URL.Path, "/api/v1/admin/system/external-configs/") && strings.HasSuffix(q.URL.Path, "/test") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		if assets != nil && q.Method == http.MethodGet && !strings.HasPrefix(q.URL.Path, "/api/") {
			if strings.HasPrefix(q.URL.Path, "/assets/") {
				assets.ServeHTTP(w, q)
			} else {
				http.ServeFile(w, q, filepath.Join(dist, "index.html"))
			}
			return
		}
		r.ServeHTTP(w, q)
	}), ReadHeaderTimeout: 10 * time.Second}
	go func() { <-ctx.Done(); _ = server.Close() }()
	if err := server.Serve(l); err != http.ErrServerClosed {
		check(err)
	}
}
