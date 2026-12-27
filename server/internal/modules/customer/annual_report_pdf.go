package customer

import (
	"bytes"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

type inspectionRow struct{ Date, Title, Status string }
type serviceYear struct {
	Name, Start, End                          string
	Assets, Service, MSP                      bool
	Covered, Active, Brands                   int64
	Tickets, Closed, Responded, Timed, OnTime int64
	Minutes                                   float64
	Alerts, Resolved, Visits, Completed       int64
	Inspections                               []inspectionRow
}

func (h handler) annualReport(c *gin.Context) {
	u, id := shared.CurrentUser(c), c.Param("id")
	now := time.Now().In(time.FixedZone("CST", 8*3600))
	end := time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, now.Location())
	start := end.AddDate(-1, 0, 0)
	a := serviceYear{Start: start.Format(time.DateOnly), End: now.Format(time.DateOnly)}
	// 子表与服务中心共用客户数据范围，汇总期间锁住归属，避免交接后继续读取。
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		var row customer
		err := h.scoped(tx, u).Select("id,name").Where("id=?", id).Clauses(clause.Locking{Strength: "SHARE"}).Take(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return denied
		}
		if err != nil {
			return err
		}
		a.Name = row.Name
		a.Assets = h.enabled(c, "basics.asset") && !rbac.MenuDenied(h.Perm, u, "lx_client_property")
		a.Service = h.enabled(c, "consign.ticket400") && !rbac.MenuDenied(h.Perm, u, "consign", "serviceManagementOverview")
		a.MSP = a.Service && h.enabled(c, "integration.msp")
		if a.Assets {
			err = tx.Raw(`SELECT coalesce(sum(quantity),0),coalesce(sum(quantity) FILTER(WHERE service_end>=?),0),
 count(DISTINCT vendor_brand) FROM crm_customer_assets WHERE customer_id=? AND service_start<=? AND service_end>=?`, a.End, id, a.End, a.Start).Row().Scan(&a.Covered, &a.Active, &a.Brands)
			if err != nil {
				return err
			}
		}
		if !a.Service {
			return nil
		}
		err = tx.Raw(`SELECT count(*),count(*) FILTER(WHERE status='已关闭'),
 count(*) FILTER(WHERE first_responded_at>=created_at),
 count(*) FILTER(WHERE response_deadline_at IS NOT NULL AND (response_deadline_at<=? OR first_responded_at IS NOT NULL)),
 count(*) FILTER(WHERE first_responded_at BETWEEN created_at AND response_deadline_at),
 coalesce(avg(extract(epoch FROM first_responded_at-created_at)/60) FILTER(WHERE first_responded_at>=created_at),0)
 FROM srv_tickets_400 WHERE customer_id=? AND created_at>=? AND created_at<=?`, now, id, start, now).Row().Scan(&a.Tickets, &a.Closed, &a.Responded, &a.Timed, &a.OnTime, &a.Minutes)
		if err != nil {
			return err
		}
		if a.MSP {
			err = tx.Raw(`SELECT count(*),count(*) FILTER(WHERE status IN ('已完成','已关闭','已处置','已解决','已闭环','closed','CLOSED'))
 FROM srv_msp_synced_tickets WHERE customer_id=? AND synced_at>=? AND synced_at<=?`, id, start, now).Row().Scan(&a.Alerts, &a.Resolved)
			if err != nil {
				return err
			}
		}
		q := tx.Table("srv_inspections").Where("customer_id=? AND scheduled_date BETWEEN ? AND ?", id, a.Start, a.End)
		if err := q.Session(&gorm.Session{}).Select("count(*),count(*) FILTER(WHERE status='已完成')").Row().Scan(&a.Visits, &a.Completed); err != nil {
			return err
		}
		return q.Select("scheduled_date::text AS date,title,status").Order("scheduled_date DESC,id").Limit(5).Find(&a.Inspections).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Disposition", `attachment; filename="annual-service-report.pdf"`)
	c.Data(200, "application/pdf", annualPDF(a))
}

func pdfLabel(v string, n int) string {
	chars := []rune(strings.Join(strings.Fields(v), " "))
	if len(chars) > n {
		return string(chars[:n-1]) + "…"
	}
	return string(chars)
}

func annualPDF(a serviceYear) []byte {
	const (
		navy = "0.055 0.126 0.235"
		blue = "0.137 0.337 0.847"
		grey = "0.285 0.36 0.46"
		pale = "0.948 0.963 0.982"
		line = "0.875 0.902 0.937"
	)
	var b strings.Builder
	rect := func(x, y, w, h int, color string) { fmt.Fprintf(&b, "%s rg %d %d %d %d re f\n", color, x, y, w, h) }
	text := func(x, y, size int, color, value string) {
		fmt.Fprintf(&b, "%s rg BT /F1 %d Tf %d %d Td <", color, size, x, y)
		for _, ch := range utf16.Encode([]rune(value)) {
			fmt.Fprintf(&b, "%04X", ch)
		}
		b.WriteString("> Tj ET\n")
	}
	rect(0, 836, 595, 6, blue)
	text(44, 789, 11, blue, "智企协同 OA    /    客户服务")
	text(44, 744, 25, navy, "年度安全运维履约价值报告")
	text(44, 710, 14, navy, pdfLabel(a.Name, 35))
	text(44, 683, 11, grey, "报告周期    "+a.Start+"  至  "+a.End)
	rect(44, 657, 507, 1, line)
	metric := func(x, y int, enabled bool, label string, value int64, unit, detail string) {
		text(x, y, 13, navy, label)
		if !enabled {
			text(x, y-42, 15, grey, "未提供数据")
			return
		}
		text(x, y-43, 27, blue, fmt.Sprint(value))
		text(x+len(fmt.Sprint(value))*17+9, y-41, 11, grey, unit)
		text(x, y-70, 10, grey, detail)
	}
	metric(44, 625, a.Assets, "期末在保资产", a.Active, "台", fmt.Sprintf("年内覆盖 %d 台资产，涉及 %d 个品牌", a.Covered, a.Brands))
	response := "暂无首次响应记录"
	if a.Responded > 0 {
		response = fmt.Sprintf("已关闭 %d 单，平均首次响应 %.1f 分钟", a.Closed, a.Minutes)
	}
	metric(312, 625, a.Service, "400 服务工单", a.Tickets, "单", response)
	rect(44, 532, 507, 1, line)
	metric(44, 503, a.MSP, "MSP 告警处置", a.Resolved, "单", fmt.Sprintf("共收到 %d 单，待处置 %d 单", a.Alerts, a.Alerts-a.Resolved))
	metric(312, 503, a.Service, "已完成巡检", a.Completed, "次", fmt.Sprintf("计划 %d 次，未完成 %d 次", a.Visits, a.Visits-a.Completed))
	rect(44, 357, 507, 48, pale)
	text(57, 376, 11, navy, "400 首次响应达标率")
	sla := "暂无可核算记录"
	if !a.Service {
		sla = "未提供数据"
	} else if a.Timed > 0 {
		sla = fmt.Sprintf("%.1f%%     %d 单按时响应，共 %d 单纳入统计", 100*float64(a.OnTime)/float64(a.Timed), a.OnTime, a.Timed)
	}
	text(206, 376, 11, blue, sla)
	text(44, 319, 15, navy, "近期巡检记录")
	for i, label := range []string{"巡检日期", "巡检事项", "状态"} {
		text([]int{44, 156, 491}[i], 288, 10, grey, label)
	}
	rect(44, 275, 507, 1, line)
	if len(a.Inspections) == 0 {
		label := "本期没有巡检记录"
		if !a.Service {
			label = "未提供巡检数据"
		}
		text(44, 247, 11, grey, label)
	}
	for i, r := range a.Inspections {
		y := 249 - i*35
		text(44, y, 11, grey, r.Date)
		text(156, y, 11, navy, pdfLabel(r.Title, 28))
		text(491, y, 11, blue, pdfLabel(r.Status, 5))
		rect(44, y-12, 507, 1, line)
	}
	rect(44, 73, 507, 1, line)
	text(44, 48, 10, grey, "数据截至    "+a.End)
	text(510, 48, 10, grey, "1 / 1")
	// 与合同 PDF 使用相同的简体中文 CID 字体，文本以十六进制写入。
	objects := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R >>",
		"<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [5 0 R] >>",
		"<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 /W [1 95 600] /FontDescriptor 6 0 R >>",
		"<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] /Ascent 880 /Descent -120 /CapHeight 700 /ItalicAngle 0 /StemV 93 >>",
		fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", b.Len(), b.String()),
	}
	var pdf bytes.Buffer
	pdf.WriteString("%PDF-1.4\n")
	offsets := []int{}
	for i, obj := range objects {
		offsets = append(offsets, pdf.Len())
		fmt.Fprintf(&pdf, "%d 0 obj\n%s\nendobj\n", i+1, obj)
	}
	start := pdf.Len()
	fmt.Fprintf(&pdf, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, n := range offsets {
		fmt.Fprintf(&pdf, "%010d 00000 n \n", n)
	}
	fmt.Fprintf(&pdf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, start)
	return pdf.Bytes()
}
