package hrai

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"zhonganoa-server/internal/config"
	"zhonganoa-server/internal/shared"
)

type embeddingTransport func(*http.Request) (*http.Response, error)

func (f embeddingTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestKnowledgeBackfill(t *testing.T) {
	db := newSQLiteHRAIDB(t)
	t.Setenv("EMBEDDING_API_URL", "https://invalid.example/other")
	t.Setenv("EMBEDDING_API_KEY", "")
	m := module{&shared.Deps{DB: db, Cfg: &config.Config{EmbeddingBaseURL: "https://invalid.example/other", EmbeddingModel: "other"}}}
	exec := func(sql string, args ...any) {
		t.Helper()
		if e := db.Exec(sql, args...).Error; e != nil {
			t.Fatal(e)
		}
	}
	seen := map[string]bool{}
	vec := make([]float64, 1024)
	vec[0] = 1
	vector := asJSON(vec)
	client := &http.Client{Transport: embeddingTransport(func(r *http.Request) (*http.Response, error) {
		var in struct{ Input, Model string }
		if r.URL.String() != "http://127.0.0.1:11434/v1/embeddings" || r.Method != "POST" ||
			json.NewDecoder(r.Body).Decode(&in) != nil || in.Model != "qwen3-embedding:0.6b" {
			t.Fatal("non-local embedding request")
		}
		if seen[in.Input] {
			t.Fatal("duplicate embedding attempt")
		}
		seen[in.Input] = true
		code, body := 200, `{"data":[{"embedding":`+vector+`}]}`
		switch in.Input {
		case "t01 text":
			exec("UPDATE ai_knowledge_entries SET title='changed' WHERE id='01'")
		case "t02 text":
			exec("UPDATE ai_knowledge_entries SET content='edited' WHERE id='02'")
		case "t03 text":
			exec("UPDATE ai_knowledge_entries SET embedding='newer' WHERE id='03'")
		case "t04 text":
			exec("DELETE FROM ai_knowledge_entries WHERE id='04'")
		case "t05 text":
			code = 503
		case "t06 text":
			body = `{"data":[{"embedding":[1]}]}`
		}
		return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})}
	if n, _, e := m.fillMissingEmbeddings(context.Background(), client); e != nil || n != 0 {
		t.Fatal("missing vector column")
	}
	exec("ALTER TABLE ai_knowledge_entries ADD COLUMN embedding text")
	for i := 0; i <= knowledgeBackfillLimit+1; i++ {
		id := fmt.Sprintf("%02d", i)
		exec("INSERT INTO ai_knowledge_entries(id,agent_id,owner_id,title,content,created_at) VALUES(?, 'agent-personal','user:admin',?,'text','2026-01-01')", id, "t"+id)
	}
	exec("UPDATE ai_knowledge_entries SET embedding='existing' WHERE id='00'")
	n, updated, err := m.fillMissingEmbeddings(context.Background(), client)
	if err != nil || n != knowledgeBackfillLimit || len(seen) != n || updated != n-6 || seen["t00 text"] || seen["t17 text"] {
		t.Fatalf("batch=%d wrote=%d calls=%d err=%v", n, updated, len(seen), err)
	}
	for id, want := range map[string]string{"00": "existing", "01": "", "02": "", "03": "newer", "05": "", "06": "", "07": vector, "17": ""} {
		var got string
		if e := db.Raw("SELECT coalesce(embedding,'') FROM ai_knowledge_entries WHERE id=?", id).Row().Scan(&got); e != nil || got != want {
			t.Fatal("invalid vector state", id)
		}
	}
	var deleted int64
	if e := db.Table("ai_knowledge_entries").Where("id='04'").Count(&deleted).Error; e != nil || deleted != 0 {
		t.Fatal("deleted knowledge recreated")
	}
}
