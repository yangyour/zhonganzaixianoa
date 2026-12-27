package commerce

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func monthRange(month string) (time.Time, time.Time, error) {
	from, err := time.ParseInLocation("2006-01", month, beijing)
	if err != nil || from.Year() == 0 {
		return from, from, badRequest("月份格式应为 YYYY-MM")
	}
	return from, from.AddDate(0, 1, 0), nil
}
func (m module) ledger(c *gin.Context) {
	dir := c.Query("direction")
	if dir != "" && dir != "sales" && dir != "purchase" {
		response.BadRequest(c, "请选择发票方向")
		return
	}
	purchase := m.flags(c.Request.Context()).purchase && m.unmasked(c) && !m.purchaseDenied(c)
	if dir == "purchase" && !purchase {
		response.Forbidden(c, "无权查看采购发票")
		return
	}
	q := m.scoped(m.db(c), shared.CurrentUser(c)).Joins("JOIN fin_invoices i ON i.contract_id=c.id").
		Joins("LEFT JOIN com_purchase_orders p ON p.id=i.purchase_order_id AND p.contract_id=c.id").
		Joins("LEFT JOIN crm_customers b ON b.id=c.customer_id").
		Joins("LEFT JOIN sys_contract_templates t ON t.is_default AND t.enabled AND t.template_type='sales'")
	if dir == "sales" || !purchase {
		q = q.Where("i.purchase_order_id IS NULL")
	} else if dir == "purchase" {
		q = q.Where("p.id IS NOT NULL")
	}
	if month := c.Query("month"); month != "" {
		from, to, err := monthRange(month)
		if err != nil {
			reply(c, nil, err)
			return
		}
		q = q.Where("i.created_at>=? AND i.created_at<?", from, to)
	}
	rows, err := records(q.Order("i.created_at DESC,i.id"), `jsonb_build_object('id',i.id,'invoiceNo',i.invoice_no,'contractNo',coalesce(p.order_no,c.contract_no),
 'direction',CASE WHEN p.id IS NULL THEN 'sales' ELSE 'purchase' END,'issueDate',(i.created_at AT TIME ZONE 'Asia/Shanghai')::date,
 'counterpartyName',coalesce(p.supplier_name,c.customer_name),'buyerName',CASE WHEN p.id IS NULL THEN c.customer_name ELSE t.company_name END,
 'buyerTaxNo',CASE WHEN p.id IS NULL THEN b.tax_no ELSE t.tax_no END,'sellerName',coalesce(p.supplier_name,t.company_name),
 'taxRate',i.tax_rate,'amountExclTax',round(i.amount*100/(100+i.tax_rate),2),'taxAmount',i.amount-round(i.amount*100/(100+i.tax_rate),2),
 'totalAmount',i.amount,'status','已开票')`)
	reply(c, rows, err)
}

func (m module) receivables(c *gin.Context) *gorm.DB {
	return m.scoped(m.db(c), shared.CurrentUser(c)).Where("c.status IN ('已审批','履约中','已完成') AND c.received_amount<c.total_amount")
}
func (m module) aging(c *gin.Context) {
	// 未触发及未到期的余额单独统计，不能将整份合同都算作逾期。
	q := m.receivables(c).Joins(`JOIN LATERAL (
 SELECT coalesce(sum(amt) FILTER(WHERE days<=0),0) AS future,
 coalesce(sum(amt) FILTER(WHERE days BETWEEN 1 AND 30),0) AS d30,
 coalesce(sum(amt) FILTER(WHERE days BETWEEN 31 AND 60),0) AS d60,
 coalesce(sum(amt) FILTER(WHERE days BETWEEN 61 AND 90),0) AS d90,
 coalesce(sum(amt) FILTER(WHERE days>90),0) AS older FROM (
 SELECT planned_amount-verified_amount AS amt,coalesce(` + chinaToday + `-due_date,0) AS days FROM com_contract_payment_milestones WHERE contract_id=c.id
 UNION ALL SELECT c.total_amount-c.received_amount,coalesce(` + chinaToday + `-c.due_date,0) WHERE NOT EXISTS(SELECT 1 FROM com_contract_payment_milestones WHERE contract_id=c.id)
 ) b) a ON true`)
	rows, err := records(q.Order("c.due_date NULLS LAST,c.id"), `jsonb_build_object('contractId',c.id,'contractNo',c.contract_no,'contractTitle',c.title,'customerName',c.customer_name,'salesOwner',c.owner_name,
 'totalAmount',c.total_amount,'receivedAmount',c.received_amount,'unpaidAmount',c.total_amount-c.received_amount,'dueDate',c.due_date,'overdueDays',greatest(0,`+chinaToday+`-c.due_date),
 'bucket',CASE WHEN older>0 THEN 'd90Plus' WHEN d90>0 THEN 'd61_90' WHEN d60>0 THEN 'd31_60' WHEN d30>0 THEN 'd1_30' ELSE 'notDue' END,
 'notDue',future,'d1_30',d30,'d31_60',d60,'d61_90',d90,'d90Plus',older)`)
	reply(c, rows, err)
}

func (m module) dunning(c *gin.Context) {
	var row struct {
		ContractNo, CustomerName, OwnerName, Due string
		Balance, DueAmount                       money
	}
	err := m.receivables(c).Where("c.id=?", c.Param("contractId")).Select(`c.contract_no,c.customer_name,c.owner_name,c.due_date::text AS due,c.total_amount-c.received_amount AS balance,
 coalesce((SELECT sum(CASE WHEN due_date<=` + chinaToday + ` THEN planned_amount-verified_amount ELSE 0 END) FROM com_contract_payment_milestones WHERE contract_id=c.id),
 CASE WHEN c.due_date<=` + chinaToday + ` THEN c.total_amount-c.received_amount ELSE 0 END) AS due_amount`).Take(&row).Error
	if err != nil {
		reply(c, nil, err)
		return
	}
	lines := []string{row.CustomerName + "：", "贵司与我方签订的合同编号为 " + row.ContractNo + "。", "截至 " + formatDateOnly(time.Now()) + "，该合同尚未收款 " + row.Balance.String() + " 元。"}
	if row.Due != "" {
		lines = append(lines, "最近一期应付日为 "+row.Due+"。")
	}
	lines = append(lines, "其中已到期金额为 "+row.DueAmount.String()+" 元。", "请按合同约定安排付款。如已支付，请提供银行回单以便核对。", "经办人    "+row.OwnerName, formatDateOnly(time.Now()))
	c.Header("Content-Disposition", `attachment; filename="dunning.pdf"`)
	c.Header("Cache-Control", "private, no-store")
	c.Data(200, "application/pdf", dunningPDF(lines))
}
func dunningPDF(lines []string) []byte {
	var stream bytes.Buffer
	write := func(y, size int, s string) {
		fmt.Fprintf(&stream, "BT /F1 %d Tf 56 %d Td <", size, y)
		for _, v := range utf16.Encode([]rune(s)) {
			fmt.Fprintf(&stream, "%04X", v)
		}
		stream.WriteString("> Tj ET\n")
	}
	stream.WriteString("0.10 0.18 0.29 rg 0.14 0.34 0.85 RG 2 w 56 735 m 540 735 l S\n")
	write(760, 22, "催款函")
	y := 688
	for _, line := range lines {
		r := []rune(line)
		for len(r) > 0 {
			n := min(36, len(r))
			write(y, 13, string(r[:n]))
			r = r[n:]
			y -= 24
		}
		y -= 14
	}
	objects := []string{"<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>",
		"<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [5 0 R] >>",
		"<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> >>",
		fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", stream.Len(), stream.String())}
	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n")
	var xref strings.Builder
	for i, obj := range objects {
		fmt.Fprintf(&xref, "%010d 00000 n \n", b.Len())
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, obj)
	}
	fmt.Fprintf(&b, "xref\n0 7\n0000000000 65535 f \n%strailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", xref.String(), b.Len())
	return b.Bytes()
}

func csvSafe(v string) string {
	clean := strings.TrimLeft(v, " \t\n\r\v\f\ufeff\u00a0\u3000")
	if clean != "" && strings.ContainsAny(clean[:1], "=+-@") || strings.HasPrefix(v, "\t") || strings.HasPrefix(v, "\r") || strings.HasPrefix(v, "\n") {
		return "'" + v
	}
	return v
}

func (m module) vouchers(c *gin.Context) {
	month := c.Query("month")
	from, to, err := monthRange(month)
	if err != nil {
		reply(c, nil, err)
		return
	}
	vendor := c.Query("template")
	header := []string{"日期", "凭证字", "凭证号", "摘要", "科目代码", "科目名称", "核算项目", "借方金额", "贷方金额", "制单人"}
	if vendor == "yonyou" {
		header = []string{"制单日期", "凭证类别", "凭证编号", "摘要", "科目编码", "科目名称", "客商辅助核算", "借方本币", "贷方本币", "制单员"}
	} else if vendor != "kingdee" {
		response.BadRequest(c, "请选择金蝶或用友模板")
		return
	}
	var rows []struct {
		Day, Party, Code, Operator, Kind string
		Amount                           money
	}
	tx, u := m.db(c), shared.CurrentUser(c)
	visible := m.scoped(tx, u).Select("c.id")
	q := tx.Table("fin_receipt_verifications v").Joins("JOIN com_sales_contracts c ON v.contract_id=c.id").Where("c.id IN (?)", visible).
		Select("v.id,v.created_at,v.amount,c.customer_name AS party,c.contract_no AS code,v.operator_id AS operator,'收' AS kind")
	union := "(?)"
	args := []any{q}
	if m.flags(c.Request.Context()).purchase && !m.purchaseDenied(c) {
		pay := tx.Table("fin_payment_verifications v").Joins("JOIN com_purchase_orders p ON p.id=v.purchase_order_id").Where("p.contract_id IN (?)", visible).Select("v.id,v.created_at,v.amount,p.supplier_name AS party,p.order_no AS code,v.operator_id AS operator,'付' AS kind")
		union += " UNION ALL (?)"
		args = append(args, pay)
	}
	err = tx.Table("("+union+") entries", args...).Where("created_at>=? AND created_at<?", from, to).Select("*,to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day").Order("created_at,id").Scan(&rows).Error
	if err != nil {
		reply(c, nil, err)
		return
	}
	var b bytes.Buffer
	b.WriteString("\ufeff")
	w := csv.NewWriter(&b)
	w.UseCRLF = true
	w.Write(header)
	for i, row := range rows {
		debit, credit := []string{"1002", "银行存款", ""}, []string{"1122", "应收账款", csvSafe(row.Party)}
		if row.Kind == "付" {
			debit, credit = []string{"2202", "应付账款", csvSafe(row.Party)}, debit
		}
		for j, entry := range [][]string{debit, credit} {
			dr, cr := row.Amount.String(), "0.00"
			if j == 1 {
				dr, cr = cr, dr
			}
			w.Write([]string{row.Day, row.Kind, fmt.Sprintf("%04d", i+1), row.Kind + row.Party + "货款 " + row.Code, entry[0], entry[1], entry[2], dr, cr, csvSafe(row.Operator)})
		}
	}
	w.Flush()
	if err = w.Error(); err != nil {
		reply(c, nil, err)
		return
	}
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-%s.csv"`, vendor, month))
	c.Data(200, "text/csv; charset=utf-8", b.Bytes())
}
