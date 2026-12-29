package config

import (
	"bufio"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	LicensePublicKey   string
	AppVersion         string
	AppEnv             string
	ProductLine        string
	ListenAddr         string
	JWTSecret          string
	PGHost             string
	PGPort             string
	PGDatabase         string
	PGUser             string
	PGPassword         string
	PGSSLMode          string
	RedisAddr          string
	RedisPassword      string
	RedisDB            int
	RedisKeyPrefix     string
	MinioEndpoint      string
	MinioAccessKey     string
	MinioSecretKey     string
	MinioBucket        string
	MinioUseSSL        bool
	RabbitMQHost       string
	RabbitMQPort       string
	RabbitMQVHost      string
	RabbitMQUser       string
	RabbitMQPassword   string
	EmbeddingBaseURL   string
	EmbeddingModel     string
	EmbeddingAPIKeyRef string
}

func LoadEnvFile(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if os.Getenv(k) == "" {
			_ = os.Setenv(k, v)
		}
	}
}

func Load() *Config {
	LoadEnvFile("/opt/zhonganoa-server/.env")
	LoadEnvFile(".env")
	redisDB, _ := strconv.Atoi(envOr("REDIS_DB", "6"))
	return &Config{
		LicensePublicKey:   os.Getenv("LICENSE_PUBLIC_KEY"),
		AppVersion:         envOr("APP_VERSION", "未标注"),
		ProductLine:        strings.ToLower(envOr("PRODUCT_LINE", "dmp")),
		AppEnv:             envOr("APP_ENV", "development"),
		ListenAddr:         envOr("APP_LISTEN_ADDR", "0.0.0.0:18050"),
		JWTSecret:          envOr("JWT_SECRET", "zhonganoa-dev-secret-change-in-env"),
		PGHost:             envOr("PG_HOST", "127.0.0.1"),
		PGPort:             envOr("PG_PORT", "12060"),
		PGDatabase:         envOr("PG_DATABASE", "zhonganoa"),
		PGUser:             envOr("PG_USER", "zhonganoa_app"),
		PGPassword:         os.Getenv("PG_PASSWORD"),
		PGSSLMode:          envOr("PG_SSLMODE", "disable"),
		RedisAddr:          envOr("REDIS_ADDR", "127.0.0.1:12070"),
		RedisPassword:      os.Getenv("REDIS_PASSWORD"),
		RedisDB:            redisDB,
		RedisKeyPrefix:     envOr("REDIS_KEY_PREFIX", "zhonganoa:"),
		MinioEndpoint:      envOr("MINIO_ENDPOINT", "127.0.0.1:19000"),
		MinioAccessKey:     os.Getenv("MINIO_ACCESS_KEY"),
		MinioSecretKey:     os.Getenv("MINIO_SECRET_KEY"),
		MinioBucket:        envOr("MINIO_BUCKET", "zhonganoa-files"),
		MinioUseSSL:        envOr("MINIO_USE_SSL", "false") == "true",
		RabbitMQHost:       envOr("RABBITMQ_HOST", "127.0.0.1"),
		RabbitMQPort:       envOr("RABBITMQ_PORT", "5673"),
		RabbitMQVHost:      envOr("RABBITMQ_VHOST", "/zhonganoa"),
		RabbitMQUser:       envOr("RABBITMQ_USER", "zhonganoa_mq"),
		RabbitMQPassword:   os.Getenv("RABBITMQ_PASSWORD"),
		EmbeddingBaseURL:   envOr("EMBEDDING_BASE_URL", "http://127.0.0.1:11434/v1/embeddings"),
		EmbeddingModel:     envOr("EMBEDDING_MODEL", "qwen3-embedding:0.6b"),
		EmbeddingAPIKeyRef: envOr("EMBEDDING_API_KEY_FILE", "/run/credentials/mop-kb-embedding.service/embedding"),
	}
}

func envOr(k, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return fallback
}

// The OA host uses a legacy wildcard address. Limit it to local clients and the Docker gateway.
func (cfg *Config) ListenAddresses() []string {
	addr := cfg.ListenAddr
	switch addr {
	case "0.0.0.0:18050", ":18050", "[::]:18050":
		return []string{"127.0.0.1:18050", "172.17.0.1:18050"}
	default:
		return []string{addr}
	}
}
