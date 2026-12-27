package docparse

import (
	"bytes"
	"compress/zlib"
	"encoding/hex"
	"io"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

var (
	objectRE   = regexp.MustCompile(`(\d+)\s+\d+\s+obj\b`)
	pageRE     = regexp.MustCompile(`/Type\s*/Page\b`)
	contentsRE = regexp.MustCompile(`/Contents\s*(\[[^]]*\]|\d+\s+\d+\s+R)`)
	refRE      = regexp.MustCompile(`(\d+)\s+\d+\s+R`)
	tokenRE    = regexp.MustCompile(`(?s)\((?:\\.|[^\\()])*\)|<[0-9a-fA-F\s]+>|\b(?:BT|ET|T[jJ])\b|T\*`)
	cmapRE     = regexp.MustCompile(`(?s)beginbf(char|range)(.*?)endbf(?:char|range)`)
	pairRE     = regexp.MustCompile(`<([a-fA-F0-9]{2,4})>\s*<([a-fA-F0-9]{2,4})>`)
	rangeRE    = regexp.MustCompile(`<([a-fA-F0-9]{2,4})>\s*<([a-fA-F0-9]{2,4})>\s*<([a-fA-F0-9]{4})>`)
)

type glyphs map[uint16]uint16

func number(v []byte) uint16 { n, _ := strconv.ParseUint(string(v), 16, 16); return uint16(n) }
func (g glyphs) load(data []byte) {
	for _, block := range cmapRE.FindAllSubmatch(data, 128) {
		if string(block[1]) == "char" {
			for _, p := range pairRE.FindAllSubmatch(block[2], 8192) {
				g[number(p[1])] = number(p[2])
			}
		} else {
			for _, p := range rangeRE.FindAllSubmatch(block[2], 512) {
				a, b, start := number(p[1]), number(p[2]), number(p[3])
				for i := int(a); i <= int(b) && i < int(a)+4096; i++ {
					g[uint16(i)] = start + uint16(i) - a
				}
			}
		}
	}
}
func (g glyphs) decode(token []byte) string {
	b := token[1 : len(token)-1]
	if token[0] == '<' {
		raw, e := hex.DecodeString(strings.Join(strings.Fields(string(b)), ""))
		if e != nil {
			return ""
		}
		b = raw
	} else if bytes.Contains(b, []byte("\\")) {
		b = []byte(strings.NewReplacer(`\(`, "(", `\)`, ")", `\\`, "\\", `\n`, "\n", `\r`, "\r", `\t`, "\t").Replace(string(b)))
	}
	if len(b) >= 2 && len(b)%2 == 0 {
		first := uint16(b[0])<<8 | uint16(b[1])
		_, mapped := g[first]
		if first == 0xfeff || mapped || bytes.IndexFunc(b, func(r rune) bool { return r < 32 }) >= 0 || !utf8.Valid(b) {
			units := make([]uint16, 0, len(b)/2)
			for i := 0; i < len(b); i += 2 {
				v := uint16(b[i])<<8 | uint16(b[i+1])
				if ch, ok := g[v]; mapped && ok {
					v = ch
				}
				units = append(units, v)
			}
			return strings.TrimPrefix(string(utf16.Decode(units)), "\ufeff")
		}
	}
	if !utf8.Valid(b) {
		return ""
	}
	return string(b)
}
func (g glyphs) text(data []byte) string {
	var b strings.Builder
	active := false
	for len(data) > 0 && b.Len() < 4*maxChars {
		loc := tokenRE.FindIndex(data)
		if loc == nil {
			break
		}
		tok := data[loc[0]:loc[1]]
		data = data[loc[1]:]
		if len(tok) > 8*maxChars {
			continue
		}
		switch string(tok) {
		case "BT":
			active = true
		case "ET":
			active = false
			b.WriteByte('\n')
		case "T*", "Tj", "TJ":
			if !strings.HasSuffix(b.String(), "\n") {
				b.WriteByte('\n')
			}
		default:
			if active && len(tok) <= 8*maxChars {
				b.WriteString(g.decode(tok))
			}
		}
	}
	return b.String()
}

type pdfStream struct {
	raw   []byte
	flate bool
}

func (s pdfStream) read(left *int) ([]byte, error) {
	buf := s.raw
	if s.flate {
		z, e := zlib.NewReader(bytes.NewReader(buf))
		if e != nil {
			return nil, e
		}
		defer z.Close()
		buf, e = io.ReadAll(io.LimitReader(z, int64(min(*left, 3<<20))+1))
		if e != nil {
			return nil, e
		}
		if len(buf) > 3<<20 {
			return nil, errLarge
		}
	}
	*left -= len(buf)
	if *left < 0 {
		return nil, errLarge
	}
	return buf, nil
}

// 由页字典的 Contents 引用归并多个内容流。无页字典的简化 PDF 按文字流定位。
func (d *document) pdf(raw []byte) error {
	streams := map[string]pdfStream{}
	var order []string
	var pages, fallback [][]string
	g := glyphs{}
	left := maxInput
	for len(raw) > 0 {
		if len(streams)+len(pages) > 20000 {
			return errLarge
		}
		head, tail, ok := bytes.Cut(raw, []byte("stream"))
		for objects := head; len(objects) > 0; {
			obj, remaining, _ := bytes.Cut(objects, []byte("endobj"))
			objects = remaining
			if len(pages) >= 20000 {
				return errLarge
			}
			if !pageRE.Match(obj) {
				continue
			}
			var refs []string
			if m := contentsRE.FindSubmatch(obj); m != nil {
				for _, ref := range refRE.FindAllSubmatch(m[1], 512) {
					refs = append(refs, string(ref[1]))
				}
			}
			pages = append(pages, refs)
		}
		if !ok {
			break
		}
		if idx := bytes.LastIndex(head, []byte("endobj")); idx >= 0 {
			head = head[idx+6:]
		}
		data, rest, ok := bytes.Cut(tail, []byte("endstream"))
		if !ok {
			break
		}
		raw = rest
		if bytes.Contains(head, []byte("/Image")) {
			continue
		}
		id := "s" + strconv.Itoa(len(order))
		if m := objectRE.FindSubmatch(head); m != nil {
			id = string(m[1])
		}
		stream := pdfStream{bytes.TrimPrefix(bytes.TrimPrefix(data, []byte("\r")), []byte("\n")), bytes.Contains(head, []byte("/FlateDecode"))}
		streams[id] = stream
		order = append(order, id)
	}
	// CMap 常出现在正文之后，先解析字体映射再解码正文。
	for _, id := range order {
		s := streams[id]
		buf, err := s.read(&left)
		if err == errLarge {
			return err
		}
		if err != nil {
			continue
		}
		if bytes.Contains(buf, []byte("beginbf")) {
			g.load(buf)
		}
		if len(pages) == 0 && bytes.Contains(buf, []byte("BT")) {
			fallback = append(fallback, []string{id})
		}
	}
	if len(pages) == 0 {
		pages = fallback
	}
	left = maxInput
	for i, refs := range pages {
		if d.left <= 0 {
			break
		}
		var page strings.Builder
		for _, id := range refs {
			buf, e := streams[id].read(&left)
			if e != nil {
				return e
			}
			page.WriteString(g.text(buf))
			page.WriteByte('\n')
			if page.Len() > 4*maxChars {
				break
			}
		}
		d.add(i+1, true, page.String())
	}
	return nil
}
