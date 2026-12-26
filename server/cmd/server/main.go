package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/database"
	"zhonganoa-server/internal/infra"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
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

	r := gin.New()
	r.Use(gin.Recovery(), gin.Logger())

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

	// Module registration hooks (wired cleanly by coordinator after each wave)
	_ = deps

	srv := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("zhonganoa-api listening on %s", cfg.ListenAddr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen failed: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
