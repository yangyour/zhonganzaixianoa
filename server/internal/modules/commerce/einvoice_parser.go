package commerce

import (
	"bytes"
	"compress/zlib"
	"encoding/hex"
	"encoding/xml"
	"io"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type parsedInvoice struct {
	InvoiceNo     string  `json:"invoiceNo"`
	IssueDate     string  `json:"issueDate"`
	BuyerName     string  `json:"buyerName"`
	BuyerTaxNo    string  `json:"buyerTaxNo"`
	SellerName    string  `json:"sellerName"`
	TaxRate       float64 `json:"taxRate"`
	AmountExclTax money   `json:"amountExclTax"`
	TaxAmount     money   `json:"taxAmount"`
	TotalAmount   money   `json:"totalAmount"`
}

func (m module) parseEinvoice(c *gin.Context) {
	name, data, err := uploadedFile(c)
	if err != nil {
		reply(c, nil, err)
		return
	}
	inv, err := parseInvoice(strings.ToLower(filepath.Ext(name)), data)
	reply(c, inv, err)
}

var invoiceNoRE = regexp.MustCompile(`(?:^|[^0-9])([0-9]{20})(?:[^0-9]|$)`)
var issueDateRE = regexp.MustCompile(`(20[0-9]{2})[-年/]?([01]?[0-9])[-月/]?([0-3]?[0-9])`)
var totalRE = regexp.MustCompile(`(?:合计|合 計)[\s￥¥:：]*([0-9,.]+)[\s￥¥]+([0-9,.]+)`)
var rateRE = regexp.MustCompile(`([0-9]+(?:\.[0-9]+)?)\s*%`)

func field(s, pattern string) string {
	re := regexp.MustCompile(pattern)
	m := re.FindStringSubmatch(s)
	if len(m) < 2 {
		return ""
	}
	return strings.TrimSpace(m[1])
}

func xmlFields(data []byte) (map[string]string, error) {
	d := xml.NewDecoder(bytes.NewReader(data))
	out := map[string]string{}
	var stack []string
	for {
		tok, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, badRequest("发票 XML 格式错误")
		}
		switch v := tok.(type) {
		case xml.StartElement:
			if len(stack) > 128 {
				return nil, badRequest("发票 XML 层级过多")
			}
			stack = append(stack, strings.ToLower(v.Name.Local))
		case xml.EndElement:
			stack = stack[:len(stack)-1]
		case xml.CharData:
			val := strings.TrimSpace(string(v))
			if len(stack) == 0 || val == "" {
				continue
			}
			key := stack[len(stack)-1]
			if len(stack) > 1 && (key == "name" || key == "taxno" || key == "idnum") {
				parent := stack[len(stack)-2]
				if strings.Contains(parent, "buyer") {
					key = "buyer" + key
				} else if strings.Contains(parent, "seller") {
					key = "seller" + key
				}
			}
			if out[key] == "" {
				out[key] = val
			}
		}
	}
	return out, nil
}

func parseInvoice(ext string, data []byte) (parsedInvoice, error) {
	var inv parsedInvoice
	var number, date, rate, net, tax, total string
	switch ext {
	case ".xml":
		fields, err := xmlFields(data)
		if err != nil {
			return inv, err
		}
		get := func(names ...string) string {
			for _, key := range names {
				if v := fields[key]; v != "" {
					return v
				}
			}
			return ""
		}
		number = get("eiid", "einvoiceno", "invoicenumber", "invoiceno", "fphm", "发票号码")
		date = get("issuetime", "issuedate", "invoicedate", "kprq", "开票日期")
		inv.BuyerName = get("buyername", "purchasername", "gfmc", "购买方名称")
		inv.BuyerTaxNo = get("buyeridnum", "buyertaxno", "buyertaxid", "buyertaxpayerid", "gfsh", "购买方纳税人识别号")
		inv.SellerName = get("sellername", "xfmc", "销售方名称")
		rate = get("taxrate", "sl", "税率")
		net = get("totalam", "totalamountwithouttax", "amountexcltax", "hjje", "合计金额", "amount")
		tax = get("totaltaxam", "totaltaxamount", "taxamount", "hjse", "合计税额")
		total = get("totaltax-includedamount", "totaltaxincludedamount", "totalamountwithtax", "totalamount", "jshj", "价税合计")
	case ".pdf":
		if !validPDF(data) {
			return inv, badRequest("请上传有效 PDF")
		}
		text, err := pdfText(data)
		if err != nil {
			return inv, err
		}
		number = field(text, `(?:发票号码|发票号|InvoiceNo)[\s:：]*([0-9]{20})(?:[^0-9]|$)`)
		if number == "" {
			number = field(text, invoiceNoRE.String())
		}
		date = field(text, `(?:开票日期|开票时间|IssueDate)[\s:：]*([0-9年月日/-]+)`)
		if date == "" {
			date = text
		}
		inv.BuyerName = field(text, `(?:购买方(?:信息)?\s*(?:名称)?|购方名称|名称)[\s:：]*([^\s:：]+)`)
		inv.SellerName = field(text, `(?:销售方(?:信息)?\s*(?:名称)?|销方名称)[\s:：]*([^\s:：]+)`)
		inv.BuyerTaxNo = field(text, `(?:识别号|信用代码|税号)[\s:：]*([A-Z0-9]{15,20})`)
		if inv.BuyerTaxNo == "" {
			inv.BuyerTaxNo = field(text, `\b([0-9A-Z]{18})\b`)
		}
		rate = rateRE.FindString(text)
		if pair := totalRE.FindStringSubmatch(text); len(pair) > 0 {
			net, tax = pair[1], pair[2]
		} else {
			net = field(text, `(?:不含税金额|合计金额|金额)[\s:：￥¥]*([0-9,.]+)`)
			tax = field(text, `(?:合计税额|税额)[\s:：￥¥]*([0-9,.]+)`)
		}
		total = field(text, `(?:小写[）)]?|价税合计)[\s:：￥¥]*([0-9,.]+)`)
	default:
		return inv, badRequest("仅支持 XML 或含文字的 PDF 发票")
	}
	if m := invoiceNoRE.FindStringSubmatch(number); len(m) > 0 {
		inv.InvoiceNo = m[1]
	}
	if m := issueDateRE.FindStringSubmatch(date); len(m) > 0 {
		if d, err := time.Parse("2006-1-2", m[1]+"-"+m[2]+"-"+m[3]); err == nil {
			inv.IssueDate = d.Format(time.DateOnly)
		}
	}
	if rate != "" {
		r, err := strconv.ParseFloat(strings.TrimSpace(strings.TrimSuffix(rate, "%")), 64)
		if err != nil || !(r >= 0 && r <= 100) {
			return inv, badRequest("请核对发票税率")
		}
		if !strings.Contains(rate, "%") && r <= 1 {
			r *= 100
		}
		inv.TaxRate = r
	}
	parse := func(s string, v *money) bool {
		return s != "" && v.Scan(strings.ReplaceAll(strings.TrimLeft(s, "￥¥ "), ",", "")) == nil
	}
	hasNet, hasTax, hasTotal := parse(net, &inv.AmountExclTax), parse(tax, &inv.TaxAmount), parse(total, &inv.TotalAmount)
	if net == "" && hasTotal && hasTax && inv.TotalAmount >= inv.TaxAmount {
		inv.AmountExclTax = inv.TotalAmount - inv.TaxAmount
		hasNet = true
	}
	if total == "" && hasNet && hasTax {
		inv.TotalAmount = inv.AmountExclTax + inv.TaxAmount
		hasTotal = true
	}
	if inv.InvoiceNo == "" || !hasNet || !hasTax || !hasTotal || inv.TotalAmount != inv.AmountExclTax+inv.TaxAmount || inv.TotalAmount <= 0 {
		return inv, badRequest("未识别完整票号或价税合计不符，请上传数电发票 XML 或文字版 PDF")
	}
	return inv, nil
}

var pdfToken = regexp.MustCompile(`(?s)\((?:\\.|[^\\()])*\)|<[0-9a-fA-F\s]+>|\bT[jJ]\b|\bET\b`)

func pdfString(token []byte) string {
	b := token[1 : len(token)-1]
	if token[0] == '<' {
		raw, err := hex.DecodeString(strings.Join(strings.Fields(string(b)), ""))
		if err != nil {
			return ""
		}
		b = raw
	} else {
		b = bytes.ReplaceAll(b, []byte(`\(`), []byte("("))
		b = bytes.ReplaceAll(b, []byte(`\)`), []byte(")"))
	}
	if len(b)%2 == 0 && (bytes.HasPrefix(b, []byte{0xfe, 0xff}) || bytes.Contains(b, []byte{0}) || !utf8.Valid(b)) {
		units := make([]uint16, 0, len(b)/2)
		for i := 0; i < len(b); i += 2 {
			units = append(units, uint16(b[i])<<8|uint16(b[i+1]))
		}
		return strings.TrimPrefix(string(utf16.Decode(units)), "\ufeff")
	}
	return string(b)
}

// 仅提取文字操作符，逐流限制解压总量。扫描件不会被猜测为有效发票。
func pdfText(data []byte) (string, error) {
	var text strings.Builder
	left := 32 << 20
	for {
		start := bytes.Index(data, []byte("stream"))
		if start < 0 {
			break
		}
		head := data[:start]
		if i := bytes.LastIndex(head, []byte("<<")); i >= 0 {
			head = head[i:]
		}
		data = bytes.TrimLeft(data[start+6:], "\r\n")
		end := bytes.Index(data, []byte("endstream"))
		if end < 0 {
			break
		}
		stream := data[:end]
		data = data[end+9:]
		if bytes.Contains(head, []byte("/FlateDecode")) {
			z, err := zlib.NewReader(bytes.NewReader(stream))
			if err != nil {
				continue
			}
			stream, err = io.ReadAll(io.LimitReader(z, int64(left)+1))
			z.Close()
			if err != nil {
				continue
			}
		}
		left -= len(stream)
		if left < 0 {
			return "", badRequest("PDF 文字流过大")
		}
		if !bytes.Contains(stream, []byte("BT")) {
			continue
		}
		for len(stream) > 0 {
			loc := pdfToken.FindIndex(stream)
			if loc == nil {
				break
			}
			token := stream[loc[0]:loc[1]]
			stream = stream[loc[1]:]
			if token[0] == '(' || token[0] == '<' {
				text.WriteString(pdfString(token))
			} else if string(token) == "ET" {
				text.WriteByte('\n')
			} else {
				text.WriteByte(' ')
			}
		}
	}
	return text.String(), nil
}
