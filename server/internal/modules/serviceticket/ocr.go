package serviceticket

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
)

func classify(text string, x extraction) (string, string) {
	switch {
	case strings.Contains(text, "规则库") || strings.Contains(text, "特征库") || strings.Contains(text, "病毒库"):
		return "规则库异常", "规则库更新"
	case strings.Contains(text, "软件升级") || strings.Contains(text, "固件升级") || strings.Contains(text, "版本升级") || strings.Contains(text, "补丁安装"):
		return "软件升级", "版本更新"
	case strings.Contains(text, "配置调整") || strings.Contains(text, "策略调整") || strings.Contains(text, "策略配置") || strings.Contains(text, "增加策略"):
		return "配置调整", "配置变更"
	}
	switch strings.ToLower(x.Fault) {
	case "deny rule", "拒绝访问":
		return "故障处理", "访问被拒绝"
	case "无法登录":
		return "故障处理", "登录异常"
	case "连接超时", "无法连接", "无法上网", "断网", "掉线", "丢包", "timeout":
		return "故障处理", "网络连接异常"
	case "offline", "离线", "宕机":
		return "故障处理", "设备不可用"
	}
	if x.ErrorCode != "" || x.Fault != "" {
		return "故障处理", "设备告警"
	}
	return "", ""
}

// 文件名和群聊附言经常与图片同时提交，只有识别服务返回的文字才算截图识别结果。
func (s service) recognize(db *gorm.DB, in screenshot, prefix string) (extraction, string, string, error) {
	ctx := db.Statement.Context
	var x extraction
	if len(in.Image) > 0 {
		kind := http.DetectContentType(in.Image)
		if kind != "image/png" && kind != "image/jpeg" && kind != "image/webp" {
			return x, "", "", inputError("请上传 PNG、JPEG 或 WebP 图片")
		}
		if s.deps.MinIO == nil {
			return x, "", "", errIntegration
		}
		var result struct{ Text string }
		ep, err := integration(db, ocrService)
		if err != nil || ep == nil {
			return x, "", "", errIntegration
		}
		if err := ep.post(ctx, kind, "", in.Image, &result); err != nil {
			return x, "", "", err
		}
		text := strings.TrimSpace(result.Text)
		if text == "" {
			return x, "", "", inputError("未识别到文字，请更换截图或手动填写")
		}
		x = extract(text)
		x.Source = "截图辅助识别"
		return x, text, kind, nil
	}
	text := strings.TrimSpace(in.OCRText)
	if text == "" {
		text = strings.TrimSpace(in.Text)
	}
	if text == "" {
		text = strings.TrimSpace(in.Description)
	}
	if in.ScreenshotKey != "" {
		if !strings.HasPrefix(in.ScreenshotKey, prefix) || !validHash.MatchString(strings.TrimPrefix(in.ScreenshotKey, prefix)) {
			return x, "", "", inputError("截图标识无效")
		}
		if s.deps.MinIO == nil {
			return x, "", "", errIntegration
		}
		info, err := s.deps.MinIO.StatObject(ctx, "zhonganoa-files", in.ScreenshotKey, minio.StatObjectOptions{})
		if err != nil {
			return x, "", "", errIntegration
		}
		// 预览确认只信任对象随附的识别字段。历史原图无元数据时保留文字录入途径。
		if raw := info.Metadata.Get("X-Amz-Meta-Ocr-Fields"); raw != "" {
			data, err := base64.StdEncoding.DecodeString(raw)
			if err != nil || json.Unmarshal(data, &x) != nil {
				return extraction{}, "", "", errIntegration
			}
			if text == "" {
				text = x.Summary
			}
			return x, text, "", nil
		}
	}
	if text == "" {
		return x, "", "", inputError("请提供截图或故障文字")
	}
	return extract(text), text, "", nil
}

func (s service) saveScreenshot(ctx context.Context, key string, image []byte, kind string, x extraction) error {
	fields, err := json.Marshal(x)
	if err != nil {
		return err
	}
	_, err = s.deps.MinIO.PutObject(ctx, "zhonganoa-files", key, bytes.NewReader(image), int64(len(image)), minio.PutObjectOptions{
		ContentType: kind, UserMetadata: map[string]string{"Ocr-Fields": base64.StdEncoding.EncodeToString(fields)},
	})
	if err != nil {
		return errIntegration
	}
	return nil
}
