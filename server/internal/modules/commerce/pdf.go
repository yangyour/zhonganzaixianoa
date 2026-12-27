package commerce

import (
	"bytes"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type sealInput struct {
	TemplateUpdatedAt                      *time.Time `json:"templateUpdatedAt"`
	TemplateType, TemplateID, TemplateCode string
	IncludePerforationSeal                 *bool
}

func sealTemplate(tx *gorm.DB, in sealInput) (contractTemplate, error) {
	code := in.TemplateType
	var t contractTemplate
	ok, err := exists(tx, "sys_contract_templates")
	if err != nil {
		return t, err
	}
	if !ok {
		if in.TemplateID != "" || in.TemplateCode != "" {
			return t, badRequest("合同模板无效")
		}
		if code == "" {
			code = "sales"
		}
		if code != "sales" && code != "service" {
			return t, badRequest("合同模板无效")
		}
		t.Code = code
		return t, nil
	}
	q := tx.Where("enabled")
	if in.TemplateID != "" {
		q = q.Where("id=?", in.TemplateID)
	} else if in.TemplateCode != "" {
		q = q.Where("code=?", in.TemplateCode)
	} else if code != "" {
		if code == "sales" || code == "service" {
			q = q.Where("template_type=?", code).Order("is_default DESC,code")
		} else {
			q = q.Where("code=?", code)
		}
	} else {
		q = q.Where("template_type='sales'").Order("is_default DESC,code")
	}
	result := q.Limit(1).Find(&t)
	if result.Error != nil {
		return t, result.Error
	}
	if result.RowsAffected == 0 {
		return t, badRequest("请选择可用的合同模板")
	}
	if (in.TemplateCode != "" && t.Code != in.TemplateCode) || (in.TemplateUpdatedAt != nil && !t.UpdatedAt.Equal(*in.TemplateUpdatedAt)) {
		return t, badRequest("模板已更新，请重新预览后签章")
	}
	return t, nil
}

// Use the standard Simplified Chinese CID font. Hex strings keep user text out of PDF operators.
func contractPDF(s contract, lines []item, t contractTemplate) []byte {
	title := "销售合同"
	if s.SealTemplate == "service" {
		title = "服务合同"
	}
	if t.Name != "" {
		title = t.Name
	}
	var rows []string
	add := func(v string) {
		text := []rune(strings.Join(strings.Fields(v), " "))
		start, width := 0, 0
		for i, r := range text {
			units := 20
			if r >= 32 && r <= 126 {
				units = 12
			}
			if width+units > 800 {
				rows = append(rows, string(text[start:i]))
				start = i
				width = 0
			}
			width += units
		}
		rows = append(rows, string(text[start:]))
	}
	add("合同编号    " + s.ContractNo)
	add("合同名称    " + s.Title)
	add("客户名称    " + s.CustomerName)
	if t.CompanyName != "" {
		add("我方主体 " + t.CompanyName)
	}
	if t.TaxNo != "" {
		add("税号 " + t.TaxNo)
	}
	if t.BankName != "" {
		add("开户行 " + t.BankName)
	}
	if t.BankAccount != "" {
		add("账号 " + t.BankAccount)
	}
	add(fmt.Sprintf("账期    %d 天", s.PaymentTermDays))
	add("产品明细")
	for i, l := range lines {
		add(fmt.Sprintf("%d.  %s    %d 件    含税单价 %s 元", i+1, l.ProductName, l.Quantity, l.UnitPrice))
	}
	add("含税总额    " + s.TotalAmount.String() + " 元")
	for _, p := range t.PaymentMilestones {
		add(fmt.Sprintf("%s %g%% %s", p.Name, p.Ratio, p.Trigger))
	}
	for _, v := range t.Clauses {
		add(v.Title + " " + v.Content)
	}
	if t.SealText != "" {
		add("印章 " + t.SealText)
	}
	if t.SealCode != "" {
		add("防伪码 " + t.SealCode)
	}
	add("签章人    " + s.SignerName + "    " + formatDateTime(s.SealedAt))
	add("核验编号    " + sealCode(s))

	objects := []string{"<< /Type /Catalog /Pages 2 0 R >>", "",
		"<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [4 0 R] >>",
		"<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 /W [1 95 600] /FontDescriptor 5 0 R >>",
		"<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] /Ascent 880 /Descent -120 /CapHeight 700 /ItalicAngle 0 /StemV 93 >>"}
	var kids strings.Builder
	const perPage = 24
	pages := (len(rows) + perPage - 1) / perPage
	for i := 0; i < pages; i++ {
		var b strings.Builder
		text := func(x, y, size int, v string) {
			fmt.Fprintf(&b, "BT /F1 %d Tf %d %d Td <", size, x, y)
			for _, ch := range utf16.Encode([]rune(v)) {
				fmt.Fprintf(&b, "%04X", ch)
			}
			b.WriteString("> Tj ET\n")
		}
		b.WriteString("0.08 0.17 0.30 rg 0.12 0.29 0.61 RG 2 w 52 750 m 543 750 l S\n")
		text(52, 772, 22, title)
		for n, line := range rows[i*perPage : min(len(rows), (i+1)*perPage)] {
			text(52, 714-24*n, 12, line)
		}
		text(52, 56, 10, fmt.Sprintf("第 %d / %d 页", i+1, pages))
		b.WriteString("0.74 0.10 0.13 RG 0.74 0.10 0.13 rg 1.5 w\n")
		if i == pages-1 {
			b.WriteString("420 52 120 42 re S 423 55 114 36 re S\n")
			text(448, 67, 16, "电子签章")
		}
		if s.PerforationSeal && pages > 1 {
			b.WriteString("554 385 40 78 re S\n")
			for j, r := range "骑缝章" {
				text(568, 438-17*j, 12, string(r))
			}
		}
		n := len(objects) + 1
		fmt.Fprintf(&kids, "%d 0 R ", n)
		objects = append(objects, fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>", n+1), fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", b.Len(), b.String()))
	}
	objects[1] = fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>", kids.String(), pages)
	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
	var offsets []int
	for i, obj := range objects {
		offsets = append(offsets, b.Len())
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, obj)
	}
	pos := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, off := range offsets {
		fmt.Fprintf(&b, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, pos)
	return b.Bytes()
}

func sealCode(s contract) string {
	return "ESIGN-" + strings.TrimSuffix(strings.TrimPrefix(s.SealedPDFKey, "commerce/seals/"), ".pdf")
}

func (m module) pdf(c *gin.Context) {
	var s contract
	if err := m.scoped(m.db(c), shared.CurrentUser(c)).Where("c.id=?", c.Param("id")).Take(&s).Error; err != nil {
		reply(c, nil, err)
		return
	}
	if !s.Sealed || !strings.HasPrefix(s.SealedPDFKey, "commerce/seals/") || !strings.HasSuffix(s.SealedPDFKey, ".pdf") {
		response.NotFound(c, "未找到已签章的 PDF")
		return
	}
	if m.deps.MinIO == nil {
		response.ServerError(c, "签章文件服务不可用")
		return
	}
	obj, err := m.deps.MinIO.GetObject(c.Request.Context(), "zhonganoa-files", s.SealedPDFKey, minio.GetObjectOptions{})
	if err != nil {
		reply(c, nil, err)
		return
	}
	defer obj.Close()
	info, err := obj.Stat()
	if err != nil {
		reply(c, nil, err)
		return
	}
	if info.ContentType != "application/pdf" {
		response.ServerError(c, "签章文件格式有误")
		return
	}
	c.Header("Content-Disposition", `attachment; filename="contract.pdf"`)
	c.Header("Cache-Control", "private, no-store")
	c.DataFromReader(http.StatusOK, info.Size, "application/pdf", obj, nil)
}
