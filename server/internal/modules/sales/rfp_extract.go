package sales

import (
	"archive/zip"
	"bufio"
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"
)

const maxRFPFile = 25 << 20
const maxRFPChars = 120000
const rfpTooLarge = invalid("招标文件不能超过 25 MiB")

type rfpSource struct {
	name string
	text string
	file *os.File
	size int64
}

func (src *rfpSource) close() {
	if src.file != nil {
		src.file.Close()
		os.Remove(src.file.Name())
	}
}

func (src *rfpSource) read(c *gin.Context) error {
	if c.ContentType() != "multipart/form-data" {
		var in struct{ RawText, FileName string }
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
		if json.NewDecoder(c.Request.Body).Decode(&in) != nil {
			return invalid("请检查招标文本")
		}
		src.name, src.text = first(in.FileName, "招标要求.txt"), in.RawText
	} else {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxRFPFile+(1<<20))
		mr, err := c.Request.MultipartReader()
		if err != nil {
			return invalid("请选择招标文件")
		}
		for {
			part, err := mr.NextPart()
			if err != nil {
				return invalid("请上传招标文件")
			}
			if part.FormName() != "file" {
				continue
			}
			src.name = filepath.Base(strings.ReplaceAll(part.FileName(), "\\", "/"))
			src.file, err = os.CreateTemp("", "rfp-*")
			if err != nil {
				return err
			}
			src.size, err = io.Copy(src.file, io.LimitReader(part, maxRFPFile+1))
			if src.size > maxRFPFile {
				return rfpTooLarge
			}
			if err != nil {
				return invalid("文件读取失败")
			}
			src.text, err = extractRFP(src.file, src.size, src.name)
			if err != nil {
				return err
			}
			break
		}
	}
	src.text = strings.TrimSpace(strings.TrimPrefix(src.text, "\uFEFF"))
	if src.text == "" || !utf8.ValidString(src.text) || strings.ContainsRune(src.text, 0) {
		return invalid("未读到有效文字，请粘贴招标要求")
	}
	if utf8.RuneCountInString(src.text) > maxRFPChars {
		return invalid("请分段提交，每次不超过 12 万字")
	}
	return nil
}

func (s service) archiveRFP(c *gin.Context, src *rfpSource, r *rfpReview) error {
	if s.deps.MinIO == nil || src.file == nil {
		return nil
	}
	if _, err := src.file.Seek(0, io.SeekStart); err != nil {
		return err
	}
	r.FileKey = "sales/rfp/" + r.ProjectID + "/" + r.ID + strings.ToLower(filepath.Ext(src.name))
	_, err := s.deps.MinIO.PutObject(c.Request.Context(), "zhonganoa-files", r.FileKey, src.file, src.size, minio.PutObjectOptions{DisableMultipart: true})
	return err
}

func extractRFP(f io.ReaderAt, size int64, name string) (string, error) {
	if size > maxRFPFile {
		return "", rfpTooLarge
	}
	r := io.NewSectionReader(f, 0, size)
	switch strings.ToLower(filepath.Ext(name)) {
	case ".txt":
		data, err := io.ReadAll(io.LimitReader(r, maxRFPChars*4+1))
		return string(data), err
	case ".docx":
		return extractDocx(r, size)
	case ".pdf":
		return extractPDF(r)
	}
	return "", invalid("仅支持 DOCX、PDF 和 TXT 文件")
}

func extractDocx(f io.ReaderAt, size int64) (string, error) {
	// 标准库会先加载 ZIP 目录。限制目录大小与条目数量，避免小文件膨胀为大量元数据。
	tail := make([]byte, min(size, 65557))
	if _, err := f.ReadAt(tail, size-int64(len(tail))); err != nil {
		return "", invalid("无法打开 Word 文档")
	}
	pos := bytes.LastIndex(tail, []byte("PK\x05\x06"))
	if pos < 0 || pos+22 > len(tail) {
		return "", invalid("无法打开 Word 文档")
	}
	if binary.LittleEndian.Uint16(tail[pos+10:]) > 4096 || binary.LittleEndian.Uint32(tail[pos+12:]) > 2<<20 {
		return "", invalid("Word 附件过多，请分章提交")
	}
	z, err := zip.NewReader(f, size)
	if err != nil && !errors.Is(err, zip.ErrInsecurePath) {
		return "", invalid("无法打开 Word 文档")
	}
	for _, part := range z.File {
		if strings.ReplaceAll(part.Name, "\\", "/") != "word/document.xml" {
			continue
		}
		rc, err := part.Open()
		if err != nil {
			return "", invalid("无法读取 Word 正文")
		}
		defer rc.Close()
		limited := &io.LimitedReader{R: rc, N: maxRFPFile + 1}
		d := xml.NewDecoder(limited)
		var out strings.Builder
		text := false
		for out.Len() <= maxRFPChars*4 {
			tok, err := d.Token()
			if limited.N == 0 {
				return "", invalid("Word 正文过长，请分章提交")
			}
			if err == io.EOF {
				return out.String(), nil
			}
			if err != nil {
				return "", invalid("Word 正文损坏或过长")
			}
			switch v := tok.(type) {
			case xml.StartElement:
				switch v.Name.Local {
				case "t":
					text = true
				case "br", "cr":
					out.WriteByte('\n')
				case "tab":
					out.WriteByte(' ')
				}
			case xml.EndElement:
				switch v.Name.Local {
				case "t":
					text = false
				case "p":
					out.WriteByte('\n')
				}
			case xml.CharData:
				if text {
					out.Write(v)
				}
			}
		}
		return "", invalid("请分段提交招标要求")
	}
	return "", invalid("未找到 Word 正文")
}

// PDF 文本对象可能将同一条款拆成多个 TJ 字串。仅在换行或结束文本对象时分段。
func pdfString(data []byte) string {
	bom := bytes.HasPrefix(data, []byte{0xfe, 0xff})
	if !bom && !bytes.Contains(data, []byte{0}) && utf8.Valid(data) {
		return string(data)
	}
	if bom {
		data = data[2:]
	}
	if len(data)%2 != 0 {
		return ""
	}
	codes := make([]uint16, len(data)/2)
	for i := range codes {
		codes[i] = uint16(data[2*i])<<8 | uint16(data[2*i+1])
	}
	return string(utf16.Decode(codes))
}

func pdfLiteral(r *bufio.Reader, hexMode bool) string {
	buf := make([]byte, 0, 128)
	depth := 1
	for len(buf) < maxRFPChars*4 {
		b, err := r.ReadByte()
		if err != nil {
			break
		}
		if hexMode {
			if b == '>' {
				n, err := hex.Decode(buf, buf)
				if err == nil {
					return pdfString(buf[:n])
				}
				return ""
			}
			if b > ' ' {
				buf = append(buf, b)
			}
			continue
		}
		switch b {
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				return pdfString(buf)
			}
		case '\\':
			b, err = r.ReadByte()
			if err != nil {
				return ""
			}
			switch b {
			case 'n', 'r':
				b = '\n'
			case 't':
				b = '\t'
			case '\r', '\n':
				continue
			default:
				if b >= '0' && b <= '7' {
					b -= '0'
					for range 2 {
						digit, err := r.Peek(1)
						if err != nil || digit[0] < '0' || digit[0] > '7' {
							break
						}
						b = b*8 + digit[0] - '0'
						r.Discard(1)
					}
				}
			}
		}
		buf = append(buf, b)
	}
	return ""
}

func pdfContent(src io.Reader, out *strings.Builder) {
	r := bufio.NewReader(src)
	var op []byte
	active := false
	for out.Len() <= maxRFPChars*4 {
		b, err := r.ReadByte()
		if err != nil {
			break
		}
		if b > ' ' && !strings.ContainsRune("[]()<>/", rune(b)) {
			if len(op) < 16 {
				op = append(op, b)
			}
			continue
		}
		switch string(op) {
		case "endstream":
			return
		case "BT":
			active = true
		case "ET", "T*", "Td", "TD", "Tm", "'", "\"":
			if active {
				out.WriteByte('\n')
			}
			if string(op) == "ET" {
				active = false
			}
		}
		op = op[:0]
		if active && (b == '(' || b == '<') {
			out.WriteString(pdfLiteral(r, b == '<'))
		}
	}
}

// 逐个读流，共享解压预算。无压缩流按 endstream 截止，避免把后续对象当正文。
func extractPDF(src io.Reader) (string, error) {
	r := bufio.NewReaderSize(src, 64<<10)
	if h, _ := r.Peek(5); string(h) != "%PDF-" {
		return "", invalid("无法打开 PDF")
	}
	var out strings.Builder
	budget := int64(maxRFPFile)
	var dict strings.Builder
	for out.Len() <= maxRFPChars*4 {
		line, err := r.ReadSlice('\n')
		if err != nil && err != bufio.ErrBufferFull {
			break
		}
		trimmed := bytes.TrimSpace(line)
		if !bytes.HasSuffix(trimmed, []byte("stream")) || bytes.HasSuffix(trimmed, []byte("endstream")) {
			if len(trimmed) > 2048 {
				trimmed = trimmed[len(trimmed)-2048:]
			}
			if bytes.HasSuffix(trimmed, []byte("endobj")) || bytes.HasSuffix(trimmed, []byte("endstream")) || dict.Len() > 4096 {
				dict.Reset()
			}
			dict.Write(trimmed)
			continue
		}
		dict.Write(trimmed)
		header := dict.String()
		flate := strings.Contains(header, "/FlateDecode")
		skip := strings.Contains(header, "/Subtype /Image") || strings.Contains(header, "/Subtype/Image") || strings.Contains(header, "/Filter") && !flate
		dict.Reset()
		if skip {
			continue
		}
		if flate {
			z, err := zlib.NewReader(r)
			if err != nil {
				continue
			}
			limited := &io.LimitedReader{R: z, N: budget}
			pdfContent(limited, &out)
			z.Close()
			budget = limited.N
			if budget == 0 {
				return "", invalid("PDF 解压内容过长，请分段提交")
			}
		} else {
			pdfContent(r, &out)
		}
		out.WriteByte('\n')
	}
	return out.String(), nil
}
