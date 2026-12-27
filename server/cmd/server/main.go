package main

import (
	"context"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/modules/analytics"
	"zhonganoa-server/internal/modules/assetchannel"
	"zhonganoa-server/internal/modules/auth"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/customer"
	"zhonganoa-server/internal/modules/delivery"
	"zhonganoa-server/internal/modules/hrai"
	"zhonganoa-server/internal/modules/methodology"
	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/modules/sales"
	"zhonganoa-server/internal/modules/serviceticket"
	"zhonganoa-server/internal/modules/synergy"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
	"zhonganoa-server/internal/worker"
)

func main() {
	cfg := config.Load()
	if cfg.AppEnv == "production" {
		gin.SetMode(gin.ReleaseMode)
	}

	db, err := database.ConnectPostgres(cfg)
	if err != nil {
		log.Fatalf("postgres connect failed: %v", err)
	}
	if err := database.RunMigrations(db, "migrations"); err != nil {
		log.Fatalf("migrations failed: %v", err)
	}

	rdb, err := infra.ConnectRedis(cfg)
	if err != nil {
		log.Printf("[warn] redis connect failed: %v", err)
	}
	mc, err := infra.ConnectMinIO(cfg)
	if err != nil {
		log.Printf("[warn] minio connect failed: %v", err)
	}
	mq, err := infra.ConnectRabbitMQ(cfg)
	if err != nil {
		log.Printf("[warn] rabbitmq connect failed: %v", err)
	}

	deps := &shared.Deps{
		Cfg:      cfg,
		DB:       db,
		Redis:    rdb,
		MinIO:    mc,
		RabbitMQ: mq,
	}

	r, err := newRouter(deps)
	if err != nil {
		log.Fatalf("module init failed: %v", err)
	}
	srv := &http.Server{Handler: r, ReadHeaderTimeout: 10 * time.Second}
	for _, addr := range cfg.ListenAddresses() {
		ln, err := net.Listen("tcp", addr)
		if err != nil {
			log.Fatalf("listen failed: %v", err)
		}
		go func() {
			log.Printf("zhonganoa-api listening on %s", ln.Addr())
			if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
				log.Fatalf("serve failed: %v", err)
			}
		}()
	}

	jobs, stopJobs := context.WithCancel(context.Background())
	go operation.RunRenewalSchedule(jobs, deps)
	go worker.StartDispatcher(jobs, deps)
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	stopJobs()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}

func bindDelivery(deps *shared.Deps) {
	deps.DispatchDelivery = func(tx *gorm.DB, contractID string) error {
		return delivery.DispatchApprovedContract(tx, deps, contractID)
	}
}

func newRouter(deps *shared.Deps) (*gin.Engine, error) {
	r := gin.New()
	r.Use(gin.Recovery())
	if gin.Mode() != gin.TestMode {
		r.Use(gin.LoggerWithConfig(gin.LoggerConfig{Skip: func(c *gin.Context) bool {
			return c.FullPath() == "/api/v1/public/portal/:token" || c.FullPath() == "/api/v1/public/client-space/:spaceToken/verify"
		}}))
	}

	v1 := r.Group("/api/v1")
	v1.GET("/health", func(c *gin.Context) {
		pgOK := false
		if sqlDB, e := deps.DB.DB(); e == nil && sqlDB.Ping() == nil {
			pgOK = true
		}
		redisOK := deps.Redis != nil && deps.Redis.Ping(c.Request.Context()).Err() == nil
		response.OK(c, gin.H{
			"status":   "ok",
			"service":  "zhonganoa-api",
			"postgres": pgOK,
			"redis":    redisOK,
			"minio":    deps.MinIO != nil,
			"rabbitmq": deps.RabbitMQ != nil,
			"time":     time.Now().Format(time.RFC3339),
		})
	})

	// Wave 1 Foundation modules (strict dependency order: auth -> org -> rbac -> workflow -> synergy)
	authModule := auth.NewModule(deps)
	public := v1.Group("")
	authed := v1.Group("", authModule.AuthMiddleware())
	authModule.RegisterRoutes(public, authed)

	orgModule := org.NewModule(deps)
	if err := orgModule.RegisterRoutes(authed); err != nil {
		return nil, err
	}

	rbacModule, err := rbac.NewModule(deps)
	if err != nil {
		return nil, err
	}
	rbacModule.RegisterRoutes(authed)

	bindDelivery(deps)
	workflow.NewModule(deps).RegisterRoutes(authed)
	synergy.NewModule(deps).RegisterRoutes(authed)

	// Wave 2 CRM / Sales / C631S Methodology & Pricing / Commerce & Finance modules
	customer.RegisterRoutes(authed, deps)
	customer.RegisterClientSpaceRoutes(nil, public, deps)
	assetchannel.RegisterRoutes(authed, deps)
	sales.RegisterRoutes(authed, deps)
	methodology.RegisterRoutes(authed, deps)
	commerce.RegisterRoutes(authed, deps)

	// Wave 3 Delivery / 400+MSP / Renewal+20-Vendors / BI+KPI+Screen / Light HR + AI RAG + ERP Outbox
	delivery.RegisterRoutes(authed, deps)
	delivery.RegisterPublicPortalRoutes(public, authed, deps)
	serviceticket.RegisterRoutesWithWebhooks(authed, public, deps)
	operation.RegisterRoutes(authed, deps)
	analytics.RegisterRoutes(authed, deps)
	hrai.RegisterRoutesWithWebhook(authed, public, deps)

	return r, nil
}
