package hrai

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

var (
	modelHost       = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)
	modelPath       = regexp.MustCompile(`^/[A-Za-z0-9_./-]*$`)
	modelVersion    = regexp.MustCompile(`^[A-Za-z0-9._-]{1,40}$`)
	modelName       = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$`)
	modelTip        = regexp.MustCompile(`^[\p{Han}，、。]{6,80}$`)
	errModelAddress = errors.New("model address unavailable")
)

func validModelURL(endpoint string) bool {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" || u.Opaque != "" ||
		(u.Host != u.Hostname() && u.Host != u.Hostname()+":443") ||
		u.RawPath != "" || (u.Path != "" && !modelPath.MatchString(u.Path)) || strings.Contains(u.Path, "..") {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if len(host) > 253 || !modelHost.MatchString(host) {
		return false
	}
	for _, suffix := range []string{".localhost", ".local", ".internal", ".lan", ".home.arpa", ".localdomain", ".onion"} {
		if strings.HasSuffix(host, suffix) {
			return false
		}
	}
	query, err := url.ParseQuery(u.RawQuery)
	if err != nil {
		return false
	}
	for k, v := range query {
		if (k != "api-version" && k != "version") || len(v) != 1 || !modelVersion.MatchString(v[0]) {
			return false
		}
	}
	return true
}

// IsGlobalUnicast 仍包含共享地址、测试网和部分过渡网段，不能单独作为公网判断。
var reservedModelNetworks = []netip.Prefix{
	netip.MustParsePrefix("168.63.129.16/32"), netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("3fff::/20"),
}

func publicModelIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if ip.Zone() != "" || !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	if ip.Is6() && !netip.MustParsePrefix("2000::/3").Contains(ip) {
		return false
	}
	for _, p := range reservedModelNetworks {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

type modelLookup func(context.Context, string, string) ([]netip.Addr, error)
type modelDial func(context.Context, string, string) (net.Conn, error)

// 每次建连重新核验全部解析结果，直接拨号到校验过的 IP，TLS 仍使用原域名校验证书。
func modelDialer(lookup modelLookup, dial modelDial) modelDial {
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(address)
		if err != nil || port != "443" || !modelHost.MatchString(strings.ToLower(host)) {
			return nil, errModelAddress
		}
		ips, err := lookup(ctx, "ip", host+".")
		if err != nil || len(ips) == 0 {
			return nil, errModelAddress
		}
		for _, ip := range ips {
			if !publicModelIP(ip) {
				return nil, errModelAddress
			}
		}
		for _, ip := range ips {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			conn, err := dial(ctx, "tcp", net.JoinHostPort(ip.Unmap().String(), port))
			if err == nil {
				return conn, nil
			}
		}
		return nil, errModelAddress
	}
}

var modelTransport = &http.Transport{
	Proxy:             nil,
	DialContext:       modelDialer(net.DefaultResolver.LookupNetIP, (&net.Dialer{}).DialContext),
	DisableKeepAlives: true, DisableCompression: true, MaxResponseHeaderBytes: 16 << 10,
}

func (m module) modelKey(encoded string) string {
	fallback := ""
	if m.Cfg != nil {
		fallback = m.Cfg.JWTSecret
	}
	if strings.TrimSpace(os.Getenv("AI_KEY_ENCRYPTION_KEY")) == "" {
		material := strings.TrimSpace(os.Getenv("JWT_SECRET"))
		if material == "" {
			material = strings.TrimSpace(fallback)
		}
		if len(material) < 32 || strings.HasPrefix(material, "zhonganoa-dev-secret-") {
			return ""
		}
	}
	raw, err := resolveAESKey(fallback)
	if err != nil {
		return ""
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return ""
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return ""
	}
	blob, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(blob) < gcm.NonceSize()+gcm.Overhead() {
		return ""
	}
	nonce := blob[:gcm.NonceSize()]
	key, err := gcm.Open(nil, nonce, blob[len(nonce):], nil)
	if err != nil || len(key) == 0 || len(key) > 4096 || isMaskedInput(string(key)) {
		return ""
	}
	for _, b := range key {
		if b < 33 || b > 126 {
			return ""
		}
	}
	return string(key)
}

// 只把经过本地识别的固定意图交给模型。用户文本、业务卡片、历史和知识库均不参与构造请求。
func modelIntent(question, mode string, publicKnowledge bool) string {
	switch normalizeCompact(question) {
	case "我的待办", "我有哪些待办", "我今天有哪些待办审批和重点跟进项目", "待办审批":
		if mode == "live_todo" {
			return "prioritize_approvals"
		}
	case "汇总本月重点销售商机与交付风险", "汇总一下本月重点销售商机与交付风险", "汇总本月重点商机与交付风险", "汇总交付风险":
		if mode == "live_aggregate" {
			return "review_delivery_risks"
		}
	case "出差报销", "差旅报销", "如何报销", "出差报销流程", "差旅报销流程", "出差怎么报销":
		if publicKnowledge {
			return "prepare_expense_documents"
		}
	case "试用期转正条件", "我如何转正", "转正条件", "转正流程", "我如何转正转正需要哪几个条件":
		if publicKnowledge {
			return "prepare_probation_review"
		}
	case "如何申请用印", "合同用印流程", "申请盖章", "用印流程":
		if publicKnowledge {
			return "prepare_seal_request"
		}
	}
	return ""
}

func requestModelTip(ctx context.Context, transport http.RoundTripper, cfg llmConfigRow, key, intent string) string {
	payload, _ := json.Marshal(map[string]any{
		"model": cfg.ModelName, "max_tokens": 128, "temperature": 0.2,
		"messages": []map[string]string{
			{"role": "system", "content": "为指定工作场景给出一句简短的通用准备建议。仅用中文和中文标点，不得包含具体事实、数字、姓名、链接、制度、凭据或操作指令。"},
			{"role": "user", "content": intent},
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.EndpointURL, bytes.NewReader(payload))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	client := http.Client{Transport: transport, Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return ""
	}
	const limit = 16 << 10
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	var reply struct {
		Choices []struct{ Message struct{ Content string } }
	}
	if err != nil || len(data) > limit || json.Unmarshal(data, &reply) != nil || len(reply.Choices) != 1 {
		return ""
	}
	tip := strings.TrimSpace(reply.Choices[0].Message.Content)
	if !modelTip.MatchString(tip) || restrictedReason(nil, &shared.AuthUser{}, tip) != "" {
		return ""
	}
	for _, term := range []string{"密码", "密钥", "口令", "验证码", "转账", "汇款", "点击", "访问", "登录", "发送", "上传", "授权", "银行卡", "付款", "收款", "金额", "报价", "审批通过", "必须", "系统提示"} {
		if strings.Contains(tip, term) {
			return ""
		}
	}
	return tip
}

// 密钥只从管理员的默认配置读取。代理失败不改变本地结果，台账不记录问题、响应或错误正文。
func (m module) modelTipFor(ctx context.Context, db *gorm.DB, transport http.RoundTripper, intent string) (string, bool) {
	if intent == "" || !db.Migrator().HasTable("ai_llm_configs") || !db.Migrator().HasTable("ai_call_ledgers") {
		return "", false
	}
	var cfg llmConfigRow
	if err := db.Table("ai_llm_configs").Select("endpoint_url,model_name,api_key_enc").
		Where("id='default' AND mode='custom_api'").Take(&cfg).Error; err != nil {
		return "", false
	}
	if !validModelURL(cfg.EndpointURL) || !modelName.MatchString(cfg.ModelName) {
		return "", true
	}
	key := m.modelKey(cfg.APIKeyEnc)
	if key == "" || strings.Contains(cfg.EndpointURL, key) || strings.Contains(cfg.ModelName, key) {
		return "", true
	}
	return requestModelTip(ctx, transport, cfg, key, intent), true
}
