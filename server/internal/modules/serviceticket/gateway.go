package serviceticket

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strconv"
	"time"

	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/org"
)

const wecomService = "企业微信"
const mspService = "MSP 派单"
const ocrService = "截图识别"

var managedTransport http.RoundTripper = org.ExternalTransport{}

type endpoint struct {
	*org.ExternalGateway
	client http.Client
}

func integration(db *gorm.DB, kind string) (*endpoint, error) {
	cfg, err := org.LoadExternalGateway(db, kind)
	if err != nil {
		return nil, errIntegration
	}
	client := *gateway
	if cfg != nil {
		client.Transport = managedTransport
		if cfg.AuthType == "HMAC-SHA256" && cfg.Secret == "" || cfg.AuthType != "HMAC-SHA256" && cfg.Key == "" {
			return nil, errIntegration
		}
	} else {
		cfg = &org.ExternalGateway{AuthType: "内网令牌"}
		switch kind {
		case ocrService:
			cfg.Endpoint, cfg.Key = os.Getenv("WECOM_OCR_URL"), os.Getenv("WECOM_OCR_TOKEN")
		case mspService:
			cfg.Endpoint, cfg.Key = os.Getenv("MSP_DISPATCH_URL"), os.Getenv("MSP_API_TOKEN")
		case wecomService:
			cfg.Endpoint, cfg.Key = os.Getenv("WECOM_REPLY_URL"), os.Getenv("WECOM_REPLY_TOKEN")
		}
		if cfg.Endpoint == "" {
			return nil, nil
		}
		if kind != ocrService && cfg.Key == "" {
			return nil, errIntegration
		}
	}
	return &endpoint{cfg, client}, nil
}

func (e *endpoint) post(ctx context.Context, kind, id string, data []byte, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.Endpoint, bytes.NewReader(data))
	if err != nil {
		return errIntegration
	}
	req.Header.Set("Content-Type", kind)
	if id != "" {
		req.Header.Set("Idempotency-Key", id)
	}
	switch e.AuthType {
	case "内网令牌":
		if e.Key != "" {
			req.Header.Set("Authorization", "Bearer "+e.Key)
		}
	case "API Key":
		req.Header.Set("X-API-Key", e.Key)
	case "HMAC-SHA256":
		ts := strconv.FormatInt(time.Now().Unix(), 10)
		mac := hmac.New(sha256.New, []byte(e.Secret))
		mac.Write([]byte(ts + "."))
		mac.Write(data)
		req.Header.Set("X-Timestamp", ts)
		req.Header.Set("X-Signature", hex.EncodeToString(mac.Sum(nil)))
		if e.Key != "" {
			req.Header.Set("X-API-Key", e.Key)
		}
	default:
		return errIntegration
	}
	res, err := e.client.Do(req)
	if err != nil {
		return errIntegration
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return errIntegration
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20+1))
	var ack struct {
		Success *bool
		ErrCode int
		Code    *int
	}
	if err != nil || len(raw) > 1<<20 || json.Unmarshal(raw, &ack) != nil {
		return errIntegration
	}
	if ack.ErrCode != 0 || ack.Success != nil && !*ack.Success || ack.Code != nil && *ack.Code != 0 && *ack.Code != 200 {
		return errIntegration
	}
	if json.Unmarshal(raw, out) != nil {
		return errIntegration
	}
	return nil
}
