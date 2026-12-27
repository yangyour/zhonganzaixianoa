package delivery

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/shared"
)

func TestPortalPrivacy(t *testing.T) {
	a, hash, e := newToken()
	b, _, _ := newToken()
	if e != nil || len(a) != 43 || a == b || hash != digest([]byte(a)) || len(hash) != 64 {
		t.Fatal("token generation")
	}
	raw, e := json.Marshal(portalDetail(portalToken{Scene: "pmp_accept", ContactPhoneTail: "9102", TokenHash: hash, CreatedBy: "staff"}, portalSource{CustomerName: "客户"}))
	for _, hidden := range []string{"9102", hash, "staff", "Amount", "cost", "expectedPhone", "phoneTailHint"} {
		if e != nil || strings.Contains(string(raw), hidden) {
			t.Fatal(hidden)
		}
	}
	if !needsSignature("outbound_sign") || !needsSignature("pmp_accept") || needsSignature("csat_review") {
		t.Fatal("signature requirement")
	}
}
func TestPortalReceipt(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 200, 60))
	encode := func() string {
		var b bytes.Buffer
		if e := png.Encode(&b, img); e != nil {
			t.Fatal(e)
		}
		return "data:image/png;base64," + base64.StdEncoding.EncodeToString(b.Bytes())
	}
	for _, s := range []string{"", encode(), "data:image/png;base64,AAAA"} {
		if _, e := receiptPDF(s, nil); e == nil {
			t.Fatal("invalid signature accepted")
		}
	}
	for i := 10; i < 60; i++ {
		img.Set(i, i, color.Black)
	}
	pdf, e := receiptPDF(encode(), []string{"签收", "SHA-256"})
	if e != nil || !bytes.HasPrefix(pdf, []byte("%PDF-")) || !bytes.Contains(pdf, []byte("/Subtype /Image")) || !bytes.Contains(pdf, []byte("005300480041002D003200350036")) || !bytes.HasSuffix(pdf, []byte("%%EOF\n")) {
		t.Fatal("invalid receipt", e)
	}
}
func TestPublicPortalRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	a, p := r.Group(""), r.Group("")
	deps := &shared.Deps{}
	RegisterRoutes(a, deps)
	RegisterPublicPortalRoutes(p, a, deps)
	for _, test := range []struct {
		method, path string
		want         int
	}{
		{"POST", "/public-tokens", 401}, {"GET", "/public/portal/bad", 404}, {"POST", "/public/portal/bad", 404}, {"PUT", "/delivery/orders/p/poc-loans", 401},
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(test.method, test.path, nil))
		if w.Code != test.want {
			t.Fatal(test.path, w.Code)
		}
	}
	if validLoan(loanItem{ExpiryDate: "2026-01-01"}) || !validLoan(loanItem{LicenseKey: "test", ExpiryDate: "2026-01-01"}) || validLoan(loanItem{SNCode: "s", ExpiryDate: "2026-02-29"}) {
		t.Fatal("loan validation")
	}
}
