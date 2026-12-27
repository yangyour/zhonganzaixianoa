package hrai

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

var gatewayClient = &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

const localEmbeddingURL = "http://127.0.0.1:11434/v1/embeddings"
const localEmbeddingModel = "qwen3-embedding:0.6b"

func (m module) embedding(ctx context.Context, input string) string {
	endpoint, model := os.Getenv("EMBEDDING_API_URL"), localEmbeddingModel
	if m.Cfg != nil {
		if endpoint == "" {
			endpoint = m.Cfg.EmbeddingBaseURL
		}
		if m.Cfg.EmbeddingModel != "" {
			model = m.Cfg.EmbeddingModel
		}
	}
	if endpoint == "" {
		endpoint = localEmbeddingURL
	}
	return m.requestEmbedding(ctx, input, endpoint, model, gatewayClient)
}

func (m module) requestEmbedding(ctx context.Context, input, endpoint, model string, client *http.Client) string {
	// 只向本机向量服务提交问题和知识正文，地址不合规时退回关键词检索。
	target, e := url.Parse(endpoint)
	if e != nil || target.Scheme != "http" || target.User != nil || !net.ParseIP(target.Hostname()).IsLoopback() {
		return ""
	}
	key := os.Getenv("EMBEDDING_API_KEY")
	if key == "" && m.Cfg != nil && m.Cfg.EmbeddingAPIKeyRef != "" {
		if secret, e := os.ReadFile(m.Cfg.EmbeddingAPIKeyRef); e == nil {
			key = strings.TrimSpace(string(secret))
		}
	}
	data, _ := json.Marshal(gin.H{"input": redact(input), "model": model})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(data))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	var body struct {
		Data []struct{ Embedding []float64 }
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body) != nil || len(body.Data) == 0 {
		return ""
	}
	vector := body.Data[0].Embedding
	if len(vector) != 1024 {
		return ""
	}
	var norm float64
	for _, n := range vector {
		norm += n * n
	}
	if norm == 0 || math.IsInf(norm, 0) {
		return ""
	}
	raw, _ := json.Marshal(vector)
	return string(raw)
}
