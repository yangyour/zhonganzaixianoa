package methodology

import (
	"bytes"
	"html/template"
	"mime"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/shared"
)

var sowDocument = template.Must(template.New("sow").Parse(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>{{.Name}} · 项目实施工作说明书</title>
<style>@page{size:A4;margin:20mm}body{max-width:800px;margin:auto;color:#0f172a;font:14px/1.7 "Microsoft YaHei",sans-serif}h1{font-size:23px;border-bottom:2px solid #2356d8}h2{font-size:17px;color:#1b44b0;break-after:avoid}table{width:100%;border-collapse:collapse}tr{break-inside:avoid}th,td{padding:6px;border:1px solid #cbd5e1;overflow-wrap:anywhere}th{background:#f3f6fa}</style></head>
<body><h1>项目实施工作说明书（SOW）</h1>
<p>项目名称　{{.Name}}<br>项目编号　{{.ProjectNo}}<br>客户名称　{{.CustomerName}}<br>编制日期　{{.Date}}</p>
<h2>一、交付范围</h2>
<table><thead><tr><th>品牌</th><th>设备名称</th><th>型号</th><th>规格与服务</th><th>数量</th></tr></thead><tbody>
{{range .Items}}<tr><td>{{.Brand}}</td><td>{{.ProductName}}</td><td>{{.Model}}</td><td>{{.Spec}}{{if .ServiceYears}} 服务 {{.ServiceYears}} 年{{end}}</td><td>{{.Qty}} {{.Unit}}</td></tr>{{else}}<tr><td colspan="5">设备清单待双方确认</td></tr>{{end}}</tbody></table>
<h2>二、实施安排与职责</h2>
<p>客户确认现场条件、接入权限和变更窗口。实施方核对到货清单，提交实施方案和回退步骤，经客户确认后完成安装、配置与联调。</p>
<h2>三、交付与验收</h2>
<p>双方按合同约定逐项核对设备、功能和测试结果。实施方提交配置清单与测试记录，双方记录遗留问题、责任人和完成日期，复验通过后签署验收单。</p>
<h2>四、服务与变更</h2><p>质保期限与服务标准以合同为准。范围或工期发生变化时，双方书面确认后执行。</p>
<p>客户代表　________________　　实施方代表　________________</p></body></html>`))

func (s service) sowExport(c *gin.Context) {
	db := s.deps.DB.WithContext(c.Request.Context())
	var doc struct {
		ProjectNo, Name, CustomerName, Date string
		Items                               []equipmentLine `gorm:"-"`
	}
	if err := s.projects(db, shared.CurrentUser(c)).Select("p.project_no,p.name,p.customer_name").Where("p.id=?", c.Param("id")).Take(&doc).Error; err != nil {
		reply(c, nil, err)
		return
	}
	doc.Date = time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)
	if err := db.Table("sal_project_products").Select("vendor_brand AS brand,product_name,product_model AS model,spec,quantity AS qty,unit,service_years").Where("project_id=?", c.Param("id")).Order("line_no,id").Find(&doc.Items).Error; err != nil {
		reply(c, nil, err)
		return
	}
	var buf bytes.Buffer
	if err := sowDocument.Execute(&buf, doc); err != nil {
		reply(c, nil, err)
		return
	}
	c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": doc.ProjectNo + "_SOW.html"}))
	c.Header("Cache-Control", "private, no-store")
	c.Data(http.StatusOK, "text/html; charset=utf-8", buf.Bytes())
}
