package infra

import (
	"context"
	"fmt"
	"net/url"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	amqp "github.com/rabbitmq/amqp091-go"
	"github.com/redis/go-redis/v9"
	"zhonganoa-server/internal/config"
)

func ConnectRedis(cfg *config.Config) (*redis.Client, error) {
	rdb := redis.NewClient(&redis.Options{
		Addr:         cfg.RedisAddr,
		Password:     cfg.RedisPassword,
		DB:           cfg.RedisDB,
		DialTimeout:  5 * time.Second,
		ReadTimeout:  3 * time.Second,
		WriteTimeout: 3 * time.Second,
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := rdb.Ping(ctx).Err(); err != nil {
		return nil, err
	}
	return rdb, nil
}

func ConnectMinIO(cfg *config.Config) (*minio.Client, error) {
	client, err := minio.New(cfg.MinioEndpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.MinioAccessKey, cfg.MinioSecretKey, ""),
		Secure: cfg.MinioUseSSL,
	})
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	exists, err := client.BucketExists(ctx, cfg.MinioBucket)
	if err == nil && !exists {
		_ = client.MakeBucket(ctx, cfg.MinioBucket, minio.MakeBucketOptions{})
	}
	return client, nil
}

func ConnectRabbitMQ(cfg *config.Config) (*amqp.Connection, error) {
	vhost := cfg.RabbitMQVHost
	if vhost == "" {
		vhost = "/zhonganoa"
	}
	dsn := fmt.Sprintf("amqp://%s:%s@%s:%s/%s",
		url.QueryEscape(cfg.RabbitMQUser),
		url.QueryEscape(cfg.RabbitMQPassword),
		cfg.RabbitMQHost,
		cfg.RabbitMQPort,
		url.PathEscape(vhost),
	)
	return amqp.DialConfig(dsn, amqp.Config{Dial: amqp.DefaultDial(5 * time.Second)})
}
