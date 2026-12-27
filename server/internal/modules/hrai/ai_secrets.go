package hrai

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"os"
	"regexp"
	"strings"
)

const maskedKey = "sk-****"

var (
	secretPattern  = regexp.MustCompile(`(?i)\bsk-[a-z0-9_.*-]+|(?:api[_ -]?key|appsecret|clientsecret|bearer)["' :=]+[^\s"'，。;]+`)
	maskedKeyRegex = regexp.MustCompile(`^sk-\*{4,}$`)
)

func isMaskedInput(s string) bool {
	t := strings.TrimSpace(s)
	return t == maskedKey || maskedKeyRegex.MatchString(t)
}

func redact(s string) string {
	s = secretPattern.ReplaceAllString(s, maskedKey)
	if key := os.Getenv("EMBEDDING_API_KEY"); key != "" {
		s = strings.ReplaceAll(s, key, maskedKey)
	}
	return s
}

func resolveAESKey(fallbackSecret string) ([]byte, error) {
	if envKey := strings.TrimSpace(os.Getenv("AI_KEY_ENCRYPTION_KEY")); envKey != "" {
		raw, err := base64.StdEncoding.DecodeString(envKey)
		if err != nil || len(raw) != 32 {
			return nil, errors.New("key storage not configured")
		}
		return raw, nil
	}
	material := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	if material == "" {
		material = strings.TrimSpace(fallbackSecret)
	}
	if material == "" {
		return nil, errors.New("key storage not configured")
	}
	digest := sha256.Sum256([]byte("zhonganoa/ai-key/v1\x00" + material))
	return digest[:], nil
}

// Credentials never enter the prompt, model response, or ledger.
func sealKey(key string) (string, error) {
	return sealKeyWithFallback(key, "")
}

func sealKeyWithFallback(key, fallbackSecret string) (string, error) {
	raw, err := resolveAESKey(fallbackSecret)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return "", err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(aead.Seal(nonce, nonce, []byte(key), nil)), nil
}

func (m module) sealSecret(key string) (string, error) {
	fallback := ""
	if m.Cfg != nil {
		fallback = m.Cfg.JWTSecret
	}
	return sealKeyWithFallback(key, fallback)
}
