package docparse

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"strings"
)

func (d *document) docx(raw []byte) error {
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil && !errors.Is(err, zip.ErrInsecurePath) {
		return err
	}
	for _, f := range z.File {
		if strings.ReplaceAll(f.Name, "\\", "/") != "word/document.xml" {
			continue
		}
		if f.UncompressedSize64 > maxInput {
			return errLarge
		}
		stream, err := f.Open()
		if err != nil {
			return err
		}
		defer stream.Close()
		dec := xml.NewDecoder(io.LimitReader(stream, maxInput+1))
		var b strings.Builder
		n := 0
		inText := false
		for d.left > 0 {
			tok, e := dec.Token()
			if e == io.EOF {
				return nil
			}
			if e != nil {
				return e
			}
			switch t := tok.(type) {
			case xml.StartElement:
				switch t.Name.Local {
				case "p":
					n++
					b.Reset()
				case "t":
					inText = true
				case "tab":
					b.WriteByte('\t')
				case "br", "cr":
					b.WriteByte('\n')
				}
			case xml.EndElement:
				switch t.Name.Local {
				case "t":
					inText = false
				case "p":
					d.add(n, false, b.String())
					b.Reset()
				}
			case xml.CharData:
				if inText && b.Len() < 4*maxChars {
					b.Write(t[:min(len(t), 4*maxChars)])
				}
			}
		}
		return nil
	}
	return errors.New("文档缺少正文")
}
