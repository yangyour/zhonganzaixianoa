package docparse

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestExtractText(t *testing.T) {
	for _, path := range []string{"word/document.xml", `word\document.xml`} {
		var b bytes.Buffer
		z := zip.NewWriter(&b)
		w, _ := z.Create(path)
		w.Write([]byte(`<w:document><w:p><w:t>合</w:t><w:t>同</w:t></w:p><w:p><w:t>付款</w:t></w:p></w:document>`))
		z.Close()
		d, e := ExtractText("样本.DOCX", b.Bytes())
		if e != nil || d.FullText != "合同\n付款" || d.Segments[1].Locator != "第2段" {
			t.Fatal(d, e)
		}
	}
	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n1 0 obj <</Type/Page /Contents [3 0 R 4 0 R]>>endobj\n2 0 obj <</Type/Page /Contents 5 0 R>>endobj\n3 0 obj <</Filter/FlateDecode>>stream\n")
	z := zlib.NewWriter(&b)
	z.Write([]byte("BT <FEFF5408540C> Tj ET"))
	z.Close()
	b.WriteString("\nendstream endobj\n4 0 obj <<>>stream\nBT (条款) Tj ET\nendstream endobj\n5 0 obj <<>>stream\nBT [<0001><0002>] TJ ET\nendstream endobj\n6 0 obj <<>>stream\n2 beginbfchar <0001><4ED8> <0002><6B3E> endbfchar\nendstream endobj")
	d, e := ExtractText("合同.pdf", b.Bytes())
	if e != nil || d.TotalSegments != 2 || d.Segments[1].Text != "付款" || !strings.Contains(d.FullText, "合同") || !strings.Contains(d.FullText, "条款") {
		t.Fatal(d, e)
	}
	for _, ext := range []string{".txt", ".md"} {
		d, e = ExtractText("a"+ext, []byte("一\n"+strings.Repeat("甲", maxChars)))
		if e != nil || utf8.RuneCountInString(d.FullText) != maxChars || d.TotalSegments != 2 {
			t.Fatal(e)
		}
	}
	for name, data := range map[string][]byte{"a.doc": {1}, "a.pdf": []byte("%PDF-1.4"), "a.docx": {1}, "a.txt": make([]byte, maxInput+1)} {
		if _, err := ExtractText(name, data); err == nil {
			t.Fatal(name)
		}
	}
}

func TestReviewTextLimit(t *testing.T) {
	body := strings.Repeat("甲", maxChars)
	if text, err := ReviewText("a.txt", []byte(body)); err != nil || text != body {
		t.Fatal("exact limit", err)
	}
	for _, suffix := range []string{"乙", "\n乙"} {
		if _, err := ReviewText("a.txt", []byte(body+suffix)); err == nil {
			t.Fatal("truncated review accepted")
		}
	}
}
