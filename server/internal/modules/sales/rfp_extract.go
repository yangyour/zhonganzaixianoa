package sales

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"
	"zhonganoa-server/internal/docparse"
	"zhonganoa-server/internal/shared"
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
	r.FileKey = shared.TenantObjectKey(r.TenantID, "sales/rfp/"+r.ProjectID+"/"+r.ID+strings.ToLower(filepath.Ext(src.name)))
	_, err := s.deps.MinIO.PutObject(c.Request.Context(), "zhonganoa-files", r.FileKey, src.file, src.size, minio.PutObjectOptions{DisableMultipart: true})
	return err
}

func extractRFP(f io.ReaderAt, size int64, name string) (string, error) {
	if size > maxRFPFile {
		return "", rfpTooLarge
	}
	switch strings.ToLower(filepath.Ext(name)) {
	case ".txt", ".docx", ".pdf":
	default:
		return "", invalid("仅支持 DOCX、PDF 和 TXT 文件")
	}
	raw, err := io.ReadAll(io.NewSectionReader(f, 0, size))
	if err != nil {
		return "", invalid("文件读取失败")
	}
	doc, err := docparse.ExtractText(name, raw)
	if err != nil {
		return "", invalid(err.Error())
	}
	return doc.FullText, nil
}
