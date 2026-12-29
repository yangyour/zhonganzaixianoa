package auth

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"testing"
	"time"
)

func signedTestLicense(t *testing.T, fp string) (string, string) {
	t.Helper()
	pub, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	payload, err := json.Marshal(licenseClaims{LicenseID: "test", EditionID: "distributor", MaxSeats: 100, IssuedAt: now.AddDate(0, 0, -1).Format(time.DateOnly), ExpiresAt: now.AddDate(1, 0, 0).Format(time.DateOnly), CustomerName: "测试", InstanceFingerprint: fp})
	if err != nil {
		t.Fatal(err)
	}
	header := "ZAOA-DISTRIBUTOR-" + base64.RawURLEncoding.EncodeToString(payload)
	return base64.StdEncoding.EncodeToString(pub), header + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(key, []byte(header)))
}
func TestLicenseStagesAndBinding(t *testing.T) {
	now := time.Now()
	pub, token := signedTestLicense(t, "one")
	for _, tc := range []struct {
		token, line, fp string
		valid           bool
	}{{token, "dmp", "one", true}, {token, "ecp", "one", false}, {token, "dmp", "other", false}, {"ZAOA-PRO-2027-ANNUAL", "dmp", "one", false}, {token + "a", "dmp", "one", false}} {
		if _, err := verifyLicense(tc.token, pub, tc.fp, tc.line, now); (err == nil) != tc.valid {
			t.Fatal(tc.line, tc.fp, err)
		}
	}
	for n, stage := range map[int]int{31: 0, 30: 1, 0: 1, -1: 2, -15: 2, -16: 3, -60: 3, -61: 4} {
		v := licenseView{Valid: true}
		v.ExpiresAt = now.In(time.FixedZone("CST", 8*3600)).AddDate(0, 0, n).Format(time.DateOnly)
		v.applyStage(now)
		if v.Stage != stage || v.Upgrade != (stage < 2) || v.Export != (stage < 3) || v.Create != (stage < 4) {
			t.Fatal(n, v.Stage)
		}
	}
}
