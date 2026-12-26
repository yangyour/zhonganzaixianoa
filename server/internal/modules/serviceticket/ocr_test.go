package serviceticket

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"zhonganoa-server/internal/shared"
)

// 进程内替身不监听端口，也不连接配置中的外部地址。
type testTransport http.HandlerFunc

func (f testTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	w := httptest.NewRecorder()
	f(w, r)
	return w.Result(), nil
}

func mockGateway(t *testing.T, handler http.HandlerFunc) {
	old := gateway.Transport
	gateway.Transport = testTransport(handler)
	t.Cleanup(func() { gateway.Transport = old })
}
func mockRecognition(t *testing.T) {
	token := uuid.NewString()
	t.Setenv("WECOM_OCR_URL", "https://ocr.invalid/read")
	t.Setenv("WECOM_OCR_TOKEN", token)
	mockGateway(t, func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil || r.Method != "POST" || r.URL.Host != "ocr.invalid" || r.Header.Get("Content-Type") != "image/png" || r.Header.Get("Authorization") != "Bearer "+token || !strings.HasPrefix(string(body), "\x89PNG\r\n\x1a\n") {
			t.Error("OCR 调用参数错误")
		}
		fmt.Fprint(w, `{"text":"型号：USG6500 断网"}`)
	})
}
func mockOCR(t *testing.T, d *shared.Deps) {
	mockRecognition(t)
	var meta string
	var err error
	d.MinIO, err = minio.New("storage.invalid", &minio.Options{Region: "us-east-1", Transport: testTransport(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/zhonganoa-files/wecom/") {
			t.Error("错误的上传目标")
		}
		w.Header().Set("ETag", `"test"`)
		switch r.Method {
		case "PUT":
			meta = r.Header.Get("X-Amz-Meta-Ocr-Fields")
		case "HEAD":
			w.Header().Set("X-Amz-Meta-Ocr-Fields", meta)
			w.Header().Set("Last-Modified", "Wed, 01 Jan 2020 00:00:00 GMT")
			w.Header().Set("Content-Length", "8")
		default:
			t.Error("不支持的存储调用")
		}
	})})
	must(t, err)
}
func TestOCRSource(t *testing.T) {
	d := fixture(t)
	r := router(d)
	mockOCR(t, d)
	const path = "/wecom/parse-screenshot"
	const image = `{"chatId":"chat","imageBase64":"iVBORw0KGgo=","text":"截图.png","ocrText":"SN: FAKE-123 设备离线"}`
	t.Setenv("WECOM_OCR_URL", "")
	if w := request(r, "POST", path, image, ""); w.Code != 503 || strings.Contains(w.Body.String(), "截图辅助识别") {
		t.Fatal("缺少识别服务时不应把文件名或手填文字当作识别结果")
	}
	plain := result[Ticket](t, request(r, "POST", path, `{"chatId":"chat","text":"AC-1234 规则库更新异常"}`, ""))
	if plain.OCRExtractedJSON.Source != "文字提取" || plain.OCRExtractedJSON.Category != "规则库异常" {
		t.Fatal("文字来源或分类错误")
	}
	t.Setenv("WECOM_OCR_URL", "https://ocr.invalid/read")
	for _, test := range []struct {
		response string
		status   int
	}{{`{"text":""}`, 400}, {"invalid", 503}} {
		t.Run(fmt.Sprint(test.status), func(t *testing.T) {
			mockGateway(t, func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, test.response) })
			if request(r, "POST", path, image, "").Code != test.status {
				t.Fatal("无效识别结果未拒绝")
			}
		})
	}
	for _, test := range []struct{ text, category string }{{"软件升级", "软件升级"}, {"策略调整", "配置调整"}, {"Deny rule #4081", "故障处理"}, {"帮忙看看", ""}} {
		if extract(test.text).Category != test.category {
			t.Fatal("分类错误", test.text)
		}
	}
	token := uuid.NewString()
	t.Setenv("WECOM_WEBHOOK_SECRET", token)
	msg := uuid.NewString()
	if d.Redis != nil {
		t.Cleanup(func() { d.Redis.Del(context.Background(), d.RedisKey("wecom_msg:"+msg)) })
	}
	callback := strings.Replace(image, "{", fmt.Sprintf(`{"msg_id":%q,"category":"伪造分类",`, msg), 1)
	first := result[Ticket](t, request(r, "POST", "/wecom/webhook", callback, token))
	if first.OCRExtractedJSON.Source != "截图辅助识别" || first.OCRExtractedJSON.Category != "故障处理" || first.OCRExtractedJSON.Model != "USG6500" || first.SNCode != "" {
		t.Fatal("图片回调被客户端附言覆盖")
	}
	t.Setenv("WECOM_OCR_URL", "")
	if result[Ticket](t, request(r, "POST", "/wecom/webhook", callback, token)).ID != first.ID {
		t.Fatal("回调重试应直接复用原工单")
	}
	t.Setenv("WECOM_OCR_URL", "https://ocr.invalid/read")
	body := strings.Replace(image, "{", `{"source":"企微群截图","category":"配置调整","issueType":"策略放行",`, 1)
	row := result[Ticket](t, request(r, "POST", "/400", body, ""))
	saved := result[Ticket](t, request(r, "GET", "/400/"+row.ID, "", ""))
	x := saved.OCRExtractedJSON
	if x.Source != "截图辅助识别" || x.Model != "USG6500" || x.Fault != "断网" || x.SNCode != "" || x.Category != "配置调整" || x.IssueType != "策略放行" || x.Summary != "USG6500 断网" {
		t.Fatal("人工分类与识别字段未持久化")
	}
}
