package methodology

import (
	"archive/zip"
	"encoding/json"
	"encoding/xml"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

const xlsxLimit = 10 << 20
const badSheet invalid = "请检查配置表格式、数量和单价"

type excelText struct {
	Text string   `xml:"t"`
	Runs []string `xml:"r>t"`
}

func (t excelText) value() string { return strings.TrimSpace(t.Text + strings.Join(t.Runs, "")) }

type excelRow struct {
	Cells []struct {
		Ref    string    `xml:"r,attr"`
		Type   string    `xml:"t,attr"`
		Value  string    `xml:"v"`
		Inline excelText `xml:"is"`
	} `xml:"c"`
}

var quoteHeaders = map[string]string{
	"产品型号": "model", "设备型号": "model", "规格型号": "model", "型号": "model", "model": "model", "物料编码": "model", "产品编码": "model", "编码": "model", "型号/编码": "model",
	"品牌": "brand", "厂商": "brand", "厂家": "brand", "brand": "brand", "产品名称": "name", "设备名称": "name", "名称": "name", "品名": "name", "productname": "name",
	"数量": "qty", "qty": "qty", "quantity": "qty", "单位": "unit", "unit": "unit", "规格": "spec", "规格配置": "spec", "配置描述": "spec", "产品描述": "spec", "spec": "spec",
	"目录价": "list", "目录单价": "list", "标准价": "list", "市场价": "list", "listprice": "list", "单价": "price", "销售单价": "price", "含税单价": "price", "报价": "price", "unitprice": "price",
	"成本价": "cost", "采购单价": "cost", "含税成本价": "cost", "采购价": "cost", "成本单价": "cost", "costprice": "cost", "税率": "tax", "taxrate": "tax",
}

func (r excelRow) values(shared []string, budget *int) (map[int]string, error) {
	vals := map[int]string{}
	col := 0
	for _, c := range r.Cells {
		col++
		if c.Ref != "" {
			col = 0
			for _, ch := range c.Ref {
				if ch < 'A' || ch > 'Z' {
					break
				}
				col = col*26 + int(ch-'A'+1)
				if col > 16384 {
					return nil, badSheet
				}
			}
			if col == 0 {
				return nil, badSheet
			}
		}
		v := strings.TrimSpace(c.Value)
		switch c.Type {
		case "s":
			n, err := strconv.Atoi(v)
			if err != nil || n < 0 || n >= len(shared) {
				return nil, badSheet
			}
			v = shared[n]
		case "inlineStr":
			v = c.Inline.value()
		}
		*budget -= len(v)
		if *budget < 0 {
			return nil, badSheet
		}
		if v != "" {
			vals[col] = v
		}
	}
	return vals, nil
}

func excelLine(fields map[string]string) (equipmentLine, error) {
	var i equipmentLine
	qty, err := strconv.ParseInt(strings.TrimSuffix(fields["qty"], ".0"), 10, 32)
	if err != nil || qty <= 0 {
		return i, badSheet
	}
	i = equipmentLine{ID: uuid.NewString(), Brand: fields["brand"], ProductName: fields["name"], Model: fields["model"], Spec: fields["spec"], Unit: fields["unit"], Qty: int(qty)}
	for k, dest := range map[string]*json.Number{"price": &i.UnitPrice, "cost": &i.CostPrice, "list": &i.ListPrice, "tax": &i.TaxRate} {
		v := strings.TrimSuffix(strings.TrimLeft(fields[k], "￥¥$"), "%")
		if v == "" {
			continue
		}
		v = strings.ReplaceAll(v, ",", "")
		if !amountPattern.MatchString(v) {
			return i, badSheet
		}
		*dest = json.Number(v)
	}
	if i.TaxRate != "" && !validPercent(i.TaxRate) {
		return i, badSheet
	}
	return i, nil
}

func readQuoteXLSX(f io.ReaderAt, size int64) ([]equipmentLine, error) {
	if size <= 0 || size > xlsxLimit {
		return nil, badSheet
	}
	z, err := zip.NewReader(f, size)
	if err != nil || len(z.File) > 512 {
		return nil, badSheet
	}
	// 先限制声明的总大小，再按实际解压字节限流，另计共享字符串展开后的总量。
	var total uint64
	var shared []string
	var lines []equipmentLine
	budget := xlsxLimit
	for _, part := range z.File {
		if part.UncompressedSize64 > xlsxLimit-total {
			return nil, badSheet
		}
		total += part.UncompressedSize64
	}
	for _, part := range z.File {
		if part.Name != "xl/sharedStrings.xml" {
			continue
		}
		r, err := part.Open()
		if err != nil {
			return nil, badSheet
		}
		data, err := io.ReadAll(io.LimitReader(r, int64(part.UncompressedSize64)+1))
		r.Close()
		if err != nil || uint64(len(data)) != part.UncompressedSize64 {
			return nil, badSheet
		}
		var table struct {
			Items []excelText `xml:"si"`
		}
		if xml.Unmarshal(data, &table) != nil {
			return nil, badSheet
		}
		for _, item := range table.Items {
			shared = append(shared, item.value())
		}
	}
	for _, part := range z.File {
		if !strings.HasPrefix(part.Name, "xl/worksheets/sheet") || !strings.HasSuffix(part.Name, ".xml") {
			continue
		}
		r, err := part.Open()
		if err != nil {
			return nil, badSheet
		}
		d := xml.NewDecoder(io.LimitReader(r, int64(part.UncompressedSize64)+1))
		err = readQuoteRows(d, shared, &budget, &lines)
		r.Close()
		if err != nil {
			return nil, err
		}
	}
	if len(lines) == 0 {
		return nil, invalid("未找到包含型号或产品名称、数量的设备清单")
	}
	return lines, nil
}

func readQuoteRows(d *xml.Decoder, shared []string, budget *int, lines *[]equipmentLine) error {
	var header map[string]int
	for {
		tok, err := d.Token()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return badSheet
		}
		start, ok := tok.(xml.StartElement)
		if !ok || start.Name.Local != "row" {
			continue
		}
		var row excelRow
		if d.DecodeElement(&row, &start) != nil {
			return badSheet
		}
		cols, err := row.values(shared, budget)
		if err != nil {
			return err
		}
		if header == nil {
			h := map[string]int{}
			for col, v := range cols {
				key := quoteHeaders[strings.ToLower(strings.TrimSuffix(strings.TrimSuffix(v, "（元）"), "(元)"))]
				if key != "" && (h[key] == 0 || col < h[key]) {
					h[key] = col
				}
			}
			if h["qty"] != 0 && (h["name"] != 0 || h["model"] != 0) {
				header = h
			}
			continue
		}
		fields := map[string]string{}
		for k, col := range header {
			fields[k] = cols[col]
		}
		if fields["model"] == "" && fields["name"] == "" {
			continue
		}
		if fields["name"] == "合计" || fields["name"] == "小计" || fields["model"] == "合计" {
			continue
		}
		item, err := excelLine(fields)
		if err != nil || len(*lines) >= 5000 {
			return badSheet
		}
		*lines = append(*lines, item)
	}
}

func (s service) matchCatalog(db *gorm.DB, u *shared.AuthUser, lines []equipmentLine) error {
	var models, names []string
	for _, i := range lines {
		if i.Model != "" {
			models = append(models, strings.ToLower(i.Model))
		} else {
			names = append(names, strings.ToLower(i.ProductName))
		}
	}
	var catalog []struct {
		Brand, Code, Model, Name, InvoiceName, Unit, Spec string
		ListPrice                                         json.Number
		IsStrategic                                       bool
	}
	// 007 版产品主数据名为 bas_products。
	table := "bas_products"
	var hasAST bool
	if err := db.Raw("SELECT to_regclass('ast_products') IS NOT NULL").Row().Scan(&hasAST); err != nil {
		return err
	}
	if hasAST {
		table = "ast_products"
	}
	q := s.deps.Perm.ApplyDataScope(db.Table(table), u, shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators"})
	if err := q.Select("vendor_brand AS brand,code,model,name,invoice_name,unit,spec,list_price,is_strategic").Where("status='在售' AND (lower(model) IN ? OR lower(code) IN ? OR lower(name) IN ?)", models, models, names).Find(&catalog).Error; err != nil {
		return err
	}
	byCode := map[string][]int{}
	byName := map[string][]int{}
	for n, p := range catalog {
		key := strings.ToLower(p.Model)
		byCode[key] = append(byCode[key], n)
		if code := strings.ToLower(p.Code); code != key {
			byCode[code] = append(byCode[code], n)
		}
		key = strings.ToLower(p.Name)
		byName[key] = append(byName[key], n)
	}
	for j := range lines {
		i := &lines[j]
		matches := byCode[strings.ToLower(i.Model)]
		if i.Model == "" {
			matches = byName[strings.ToLower(i.ProductName)]
		}
		match := -1
		for _, n := range matches {
			p := catalog[n]
			if i.Brand != "" && !strings.EqualFold(p.Brand, i.Brand) {
				continue
			}
			if match >= 0 {
				match = -1
				break
			}
			match = n
		}
		if match >= 0 {
			p := catalog[match]
			i.Brand, i.Model, i.ProductName, i.InvoiceName, i.IsStrategic = p.Brand, p.Model, p.Name, p.InvoiceName, p.IsStrategic
			if i.Spec == "" {
				i.Spec = p.Spec
			}
			if i.Unit == "" {
				i.Unit = p.Unit
			}
			if i.ListPrice == "" {
				i.ListPrice = p.ListPrice
			}
		}
		if i.ProductName == "" {
			i.ProductName = i.Model
		}
		if i.InvoiceName == "" {
			i.InvoiceName = i.ProductName
		}
		if i.Unit == "" {
			i.Unit = "台"
		}
		if i.UnitPrice == "" {
			i.UnitPrice = "0"
		}
		if i.TaxRate == "" {
			i.TaxRate = "0"
		}
	}
	return nil
}

func (s service) parseQuote(c *gin.Context) {
	db, u := s.deps.DB.WithContext(c.Request.Context()), shared.CurrentUser(c)
	var p project
	if err := s.projects(db, u).Select("p.id").Where("p.id=?", c.Param("id")).Take(&p).Error; err != nil {
		reply(c, nil, err)
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, xlsxLimit+(1<<16))
	if c.Request.ParseMultipartForm(xlsxLimit) != nil || len(c.Request.MultipartForm.File["file"]) != 1 {
		reply(c, nil, invalid("请上传一份 10 MB 以内的 xlsx 文件"))
		return
	}
	file := c.Request.MultipartForm.File["file"][0]
	if !strings.EqualFold(filepath.Ext(file.Filename), ".xlsx") || file.Size > xlsxLimit {
		reply(c, nil, badSheet)
		return
	}
	r, err := file.Open()
	if err != nil {
		reply(c, nil, err)
		return
	}
	defer r.Close()
	lines, err := readQuoteXLSX(r, file.Size)
	if err == nil {
		err = s.matchCatalog(db, u, lines)
	}
	reply(c, lines, err)
}
