package org

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

const invalidEndpoint = bad("请填写不含凭据和查询参数的公网 HTTPS 地址，仅支持 443 端口")

// IsGlobalUnicast also includes private, documentation and special-use ranges.
var externalReserved = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"),
	netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("3fff::/20"),
}
var externalIPv6 = netip.MustParsePrefix("2000::/3")

func publicExternalIP(ip netip.Addr) bool {
	if ip.Zone() != "" {
		return false
	}
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.Is6() && !externalIPv6.Contains(ip) {
		return false
	}
	for _, prefix := range externalReserved {
		if prefix.Contains(ip) {
			return false
		}
	}
	return true
}

func externalURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" ||
		strings.HasSuffix(u.Host, ":") || (u.Port() != "" && u.Port() != "443") {
		return nil, invalidEndpoint
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if ip, err := netip.ParseAddr(host); err == nil {
		if !publicExternalIP(ip) {
			return nil, invalidEndpoint
		}
	} else {
		if !strings.Contains(host, ".") || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
			return nil, invalidEndpoint
		}
		for _, part := range strings.Split(host, ".") {
			if len(part) == 0 || len(part) > 63 || part[0] == '-' || part[len(part)-1] == '-' {
				return nil, invalidEndpoint
			}
			for _, r := range part {
				if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
					return nil, invalidEndpoint
				}
			}
		}
	}
	return u, nil
}

func probeExternal(ctx context.Context, endpoint string) error {
	u, err := externalURL(endpoint)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	target, err := publicTarget(ctx, u.Hostname(), 443, net.DefaultResolver.LookupNetIP)
	if err != nil {
		return err
	}
	// Pin the validated address while preserving the host for TLS verification.
	// A fresh transport has no environment proxy, cookies or cached connections.
	transport := &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, target)
	}}
	return externalHead(ctx, u, transport)
}

func externalHead(ctx context.Context, u *url.URL, transport http.RoundTripper) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, u.String(), nil)
	if err != nil {
		return invalidEndpoint
	}
	// RoundTrip performs exactly one request and never follows redirects.
	res, err := transport.RoundTrip(req)
	if err != nil {
		return bad("无法连接外部服务")
	}
	defer res.Body.Close()
	if res.StatusCode >= 200 && res.StatusCode < 300 || res.StatusCode == 401 || res.StatusCode == 403 || res.StatusCode == 405 {
		return nil
	}
	return bad("外部服务未通过连通性测试")
}

// 校验全部解析结果后只连接选定的数字地址，避免建立连接时再次解析域名。
func publicTarget(ctx context.Context, host string, port uint16, lookup func(context.Context, string, string) ([]netip.Addr, error)) (string, error) {
	ips, err := lookup(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return "", bad("无法解析服务地址")
	}
	for _, ip := range ips {
		if !publicExternalIP(ip) {
			return "", invalidEndpoint
		}
	}
	return netip.AddrPortFrom(ips[0].Unmap(), port).String(), nil
}
