// Package docparse extracts searchable text and stable source locations without CGo.
package docparse

import (
	"bytes"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

const maxInput = 25 << 20
const maxChars = 120000

var errLarge = errors.New("文档内容过大")

type DocSegment struct {
	No      int    `json:"no"`
	Locator string `json:"locator"`
	Text    string `json:"text"`
}
type PlainDoc struct {
	Title         string       `json:"title"`
	TotalSegments int          `json:"totalSegments"`
	FullText      string       `json:"fullText"`
	Segments      []DocSegment `json:"segments"`
}
type document struct {
	PlainDoc
	text strings.Builder
	left int
}

func (d *document) add(n int, page bool, s string) {
	s = strings.TrimSpace(s)
	if s == "" || d.left <= 0 {
		return
	}
	if len(d.Segments) > 0 {
		if d.left <= 1 {
			d.text.WriteByte('\n')
			d.left = 0
			return
		}
		d.text.WriteByte('\n')
		d.left--
	}
	for i := range s {
		if d.left == 0 {
			s = s[:i]
			break
		}
		d.left--
	}
	d.text.WriteString(s)
	kind := "段"
	if page {
		kind = "页"
	}
	d.Segments = append(d.Segments, DocSegment{n, fmt.Sprintf("第%d%s", n, kind), strings.Clone(s)})
}
func ExtractText(filename string, raw []byte) (PlainDoc, error) {
	if len(raw) > maxInput {
		return PlainDoc{}, errLarge
	}
	return extract(filename, raw, maxChars)
}

// 审阅须覆盖全文，多读一个字符用于区分达到上限和实际超限。
func ReviewText(filename string, raw []byte) (string, error) {
	if len(raw) > maxInput {
		return "", errLarge
	}
	doc, err := extract(filename, raw, maxChars+1)
	if err != nil {
		return "", err
	}
	if utf8.RuneCountInString(doc.FullText) > maxChars {
		return "", errors.New("正文超过 12 万字，请分段提交")
	}
	return doc.FullText, nil
}

func extract(filename string, raw []byte, limit int) (PlainDoc, error) {
	base := filepath.Base(strings.ReplaceAll(filename, "\\", "/"))
	ext := filepath.Ext(base)
	d := document{left: limit}
	d.Title = strings.TrimSuffix(base, ext)
	var err error
	switch strings.ToLower(ext) {
	case ".docx":
		err = d.docx(raw)
	case ".pdf":
		err = d.pdf(raw)
	case ".md", ".txt":
		raw = bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf"))
		if !utf8.Valid(raw) || bytes.IndexByte(raw, 0) >= 0 {
			return PlainDoc{}, errors.New("请使用 UTF-8 文本")
		}
		for i := 1; len(raw) > 0 && d.left > 0; i++ {
			line, rest, _ := bytes.Cut(raw, []byte("\n"))
			raw = rest
			if len(line) > 4*maxChars {
				line = line[:4*maxChars]
				for !utf8.Valid(line) {
					line = line[:len(line)-1]
				}
			}
			d.add(i, false, string(line))
		}
	default:
		err = errors.New("不支持的文件类型")
	}
	if err != nil {
		return PlainDoc{}, err
	}
	if len(d.Segments) == 0 {
		return PlainDoc{}, errors.New("未提取到文字，请提供可复制文字的文档")
	}
	d.TotalSegments = len(d.Segments)
	d.FullText = d.text.String()
	return d.PlainDoc, nil
}
