package commerce

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"strings"
	"unicode/utf8"
)

func draftText(ext string, data []byte) (string, error) {
	switch ext {
	case ".txt":
		if utf8.Valid(data) {
			return strings.TrimPrefix(string(data), "\ufeff"), nil
		}
	case ".pdf":
		if validPDF(data) {
			return pdfText(data)
		}
	case ".docx":
		doc, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if err != nil {
			break
		}
		for _, f := range doc.File {
			if strings.ReplaceAll(f.Name, `\`, "/") != "word/document.xml" {
				continue
			}
			if f.UncompressedSize64 > maxUpload {
				return "", badRequest("文档正文过大")
			}
			src, err := f.Open()
			if err != nil {
				break
			}
			defer src.Close()
			decoder := xml.NewDecoder(io.LimitReader(src, maxUpload+1))
			var out strings.Builder
			for {
				token, err := decoder.Token()
				if err == io.EOF {
					return strings.TrimSuffix(out.String(), "\n"), nil
				}
				if err != nil {
					break
				}
				switch t := token.(type) {
				case xml.StartElement:
					if t.Name.Local == "t" {
						var run string
						if decoder.DecodeElement(&run, &t) != nil {
							return "", badRequest("无法读取文档正文")
						}
						out.WriteString(run)
					}
				case xml.EndElement:
					if t.Name.Local == "p" {
						out.WriteByte('\n')
					}
				}
				if out.Len() > 480000 {
					return "", badRequest("文档正文过长")
				}
			}
			break
		}
	}
	return "", badRequest("请上传有效的 DOCX、文字版 PDF 或 UTF-8 TXT 文件")
}
