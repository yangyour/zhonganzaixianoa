package org

import (
	"context"
	"crypto/tls"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
)

// 使用已保存的 SMTP 配置，复用探测时的公网地址、端口和凭据校验。
// 不返回 SMTP 响应内容，避免把账号、地址或认证信息写入投递日志。
func SendNotificationMail(ctx context.Context, settings Settings, to, subject string) error {
	cfg, _ := settings.General["mail"].(map[string]any)
	host, _ := cfg["smtpHost"].(string)
	port, _ := cfg["smtpPort"].(float64)
	ssl, ok := cfg["useSsl"].(bool)
	sender, _ := cfg["sender"].(string)
	enc, _ := cfg["authSecretEnc"].(string)
	if !ok || !validMailServer(host, port, ssl) || strings.ContainsAny(subject, "\r\n") {
		return errGateway
	}
	for _, addr := range []string{sender, to} {
		parsed, err := mail.ParseAddress(addr)
		if err != nil || parsed.Address != addr || strings.ContainsAny(addr, "\r\n") {
			return errGateway
		}
	}
	secret, err := openExternal("settings:mail:authSecret", enc)
	if err != nil || secret == "" {
		return errGateway
	}
	target, err := publicTarget(ctx, host, uint16(port), net.DefaultResolver.LookupNetIP)
	if err != nil {
		return errGateway
	}
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", target)
	if err != nil {
		return errGateway
	}
	defer conn.Close()
	deadline, ok := ctx.Deadline()
	if !ok || conn.SetDeadline(deadline) != nil {
		return errGateway
	}
	config := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	if ssl {
		conn = tls.Client(conn, config)
	}
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return errGateway
	}
	defer client.Close()
	if !ssl && client.StartTLS(config) != nil {
		return errGateway
	}
	if client.Auth(smtp.PlainAuth("", sender, secret, host)) != nil || client.Mail(sender) != nil || client.Rcpt(to) != nil {
		return errGateway
	}
	w, err := client.Data()
	if err != nil {
		return errGateway
	}
	message := "From: " + sender + "\r\nTo: " + to + "\r\nSubject: " + mime.BEncoding.Encode("UTF-8", subject) + "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n" + subject + "\r\n"
	if _, err = w.Write([]byte(message)); err != nil || w.Close() != nil {
		return errGateway
	}
	return nil
}
