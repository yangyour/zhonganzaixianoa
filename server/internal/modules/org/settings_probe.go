package org

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"io"
	"net"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/response"
)

func (m *Module) testSettings(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	channel := c.Query("channel")
	switch channel {
	case "storage", "preview", "mail", "notify":
	default:
		response.BadRequest(c, "请选择要测试的服务")
		return
	}
	// 不允许请求临时指定目标、端口或凭据。
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 128))
	raw = bytes.TrimSpace(raw)
	if err != nil || (len(raw) > 0 && !bytes.Equal(raw, []byte("{}"))) || len(c.Request.URL.Query()) != 1 || len(c.QueryArray("channel")) != 1 {
		response.BadRequest(c, "请先保存设置再测试")
		return
	}
	start := time.Now()
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	var settings Settings
	if err := m.deps.DB.WithContext(ctx).Select("general").First(&settings, 1).Error; err != nil {
		respond(c, nil, err)
		return
	}
	saved, _ := settings.General[channel].(map[string]any)
	ok, message := m.testSavedChannel(ctx, channel, saved)
	if ctx.Err() != nil {
		ok, message = false, "连接超时，请稍后重试"
	}
	response.OK(c, gin.H{"ok": ok, "message": message, "checkedAt": time.Now().In(chinaZone).Format("2006-01-02 15:04:05"), "latencyMs": max(1, time.Since(start).Milliseconds())})
}

func (m *Module) testSavedChannel(ctx context.Context, channel string, saved map[string]any) (bool, string) {
	d := m.deps
	switch channel {
	case "storage":
		// 只检查部署时创建的 OA 客户端和专用桶，绝不按页面地址创建新连接。
		if saved["endpoint"] == nil || saved["bucket"] == nil {
			return false, "请先配置存储地址和存储桶"
		}
		if d.Cfg == nil || d.MinIO == nil || d.Cfg.MinioBucket != "zhonganoa-files" || d.Cfg.MinioEndpoint != "127.0.0.1:19000" {
			return false, "OA 存储服务不可用"
		}
		endpoint := d.MinIO.EndpointURL()
		if saved["protocol"] != "MinIO / S3" || saved["endpoint"] != d.Cfg.MinioEndpoint || saved["bucket"] != d.Cfg.MinioBucket ||
			saved["useSSL"] != d.Cfg.MinioUseSSL || endpoint.Host != d.Cfg.MinioEndpoint || (endpoint.Scheme == "https") != d.Cfg.MinioUseSSL {
			return false, "存储设置与当前 OA 存储服务不一致"
		}
		if exists, err := d.MinIO.BucketExists(ctx, d.Cfg.MinioBucket); err != nil || !exists {
			return false, "无法访问 OA 存储桶"
		}
		return true, "已使用 OA 服务凭据访问存储桶"
	case "preview":
		if saved["enabled"] != true {
			return false, "请先启用在线预览"
		}
		endpoint, _ := saved["serviceUrl"].(string)
		if endpoint == "" {
			return false, "请先配置预览服务地址"
		}
		if err := probeExternal(ctx, endpoint); err != nil {
			return false, "预览服务连接失败，请检查公网 HTTPS 地址"
		}
		return true, "预览服务已响应，未测试文件预览"
	case "mail":
		host, _ := saved["smtpHost"].(string)
		port, _ := saved["smtpPort"].(float64)
		ssl, configured := saved["useSsl"].(bool)
		if host == "" || port == 0 || !configured {
			return false, "请先配置邮件服务器、端口和加密方式"
		}
		if !validMailServer(host, port, ssl) {
			return false, "请使用公网邮件服务器，SSL 端口 465，普通端口 25 或 587"
		}
		if !smtpReady(ctx, host, uint16(port), ssl) {
			return false, "邮件服务器连接失败"
		}
		return true, "邮件服务器已响应，未登录或发送邮件"
	case "notify":
		if saved["inApp"] != true && saved["dingtalk"] != true && saved["wecom"] != true && saved["email"] != true && saved["sms"] != true && saved["smsUrge"] != true {
			return false, "请先启用通知通道"
		}
		if d.Cfg == nil || d.Cfg.RabbitMQVHost != "/zhonganoa" || d.RabbitMQ == nil || d.RabbitMQ.IsClosed() {
			return false, "通知队列不可用"
		}
		// 仅向现有 OA 虚拟主机申请并关闭 AMQP 通道，不声明队列、不发布消息。
		if !queueReady(ctx, func() error {
			ch, err := d.RabbitMQ.Channel()
			if err != nil {
				return err
			}
			return ch.Close()
		}) {
			return false, "通知队列连接失败"
		}
		return true, "通知通道已启用，消息队列已连接，未验证送达"
	}
	return false, "请选择要测试的服务"
}

func queueReady(ctx context.Context, openAndClose func() error) bool {
	if ctx.Err() != nil {
		return false
	}
	result := make(chan error, 1)
	go func() { result <- openAndClose() }()
	select {
	case <-ctx.Done():
		return false
	case err := <-result:
		return err == nil && ctx.Err() == nil
	}
}

func validMailServer(host string, port float64, ssl bool) bool {
	if (ssl && port != 465) || (!ssl && port != 25 && port != 587) {
		return false
	}
	u, err := externalURL("https://" + host)
	return err == nil && u.Hostname() == host && u.Host == host
}

func smtpReady(ctx context.Context, host string, port uint16, ssl bool) bool {
	target, err := publicTarget(ctx, host, port, net.DefaultResolver.LookupNetIP)
	if err != nil {
		return false
	}
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", target)
	if err != nil {
		return false
	}
	defer conn.Close()
	deadline, ok := ctx.Deadline()
	if !ok || conn.SetDeadline(deadline) != nil {
		return false
	}
	if ssl {
		secured := tls.Client(conn, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
		if secured.HandshakeContext(ctx) != nil {
			return false
		}
		conn = secured
	}
	return smtpGreeting(conn)
}

// 仅读取有界的 SMTP 欢迎语，不发送任何 SMTP 命令，也不读取账号或解密口令。
func smtpGreeting(r io.Reader) bool {
	reader := bufio.NewReaderSize(io.LimitReader(r, 4096), 512)
	for {
		line, err := reader.ReadSlice('\n')
		if err != nil || !bytes.HasSuffix(line, []byte("\r\n")) {
			return false
		}
		if bytes.HasPrefix(line, []byte("220 ")) || bytes.Equal(line, []byte("220\r\n")) {
			return true
		}
		if !bytes.HasPrefix(line, []byte("220-")) {
			return false
		}
	}
}
