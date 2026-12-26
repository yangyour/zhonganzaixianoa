package org

import (
	"bytes"
	"encoding/csv"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"unicode"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

func auditFilter(c *gin.Context) auditQueryFilter {
	return auditQueryFilter{
		StartDate: c.Query("startDate"), EndDate: c.Query("endDate"), Module: c.Query("module"),
		Operator: c.Query("operator"), Keyword: c.Query("keyword"),
	}
}

// 表格软件可能忽略公式前的空白或不可见字符。保留原文，在危险单元格前标为文本。
func auditCSVCell(s string) string {
	for _, r := range s {
		if unicode.IsSpace(r) || unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			continue
		}
		if strings.ContainsRune("=+-@＝＋－＠", r) {
			return "'" + s
		}
		break
	}
	return s
}

func auditIdentifier(s string) string {
	r := []rune(s)
	switch {
	case len(r) == 0:
		return ""
	case len(r) == 1:
		return "*"
	case len(r) < 5:
		return string(r[:1]) + "***"
	default:
		return string(r[:2]) + "***" + string(r[len(r)-2:])
	}
}

func auditNetwork(s string) string {
	ip, err := netip.ParseAddr(s)
	if err != nil {
		return ""
	}
	ip = ip.Unmap()
	bits := 48
	if ip.Is4() {
		bits = 24
	}
	return netip.PrefixFrom(ip, bits).Masked().String()
}

func (m *Module) exportAudit(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	ctx := c.Request.Context()
	actor := shared.CurrentUser(c)
	if m.deps.Perm == nil || !m.deps.Perm.HasAction(ctx, actor, "data", "export") {
		response.Forbidden(c, "无权导出审计日志")
		return
	}

	var buf bytes.Buffer
	buf.WriteString("\ufeff")
	w := csv.NewWriter(&buf)
	w.UseCRLF = true
	err := m.deps.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := w.Write([]string{"序号", "时间", "操作人", "账号", "模块", "动作", "操作对象", "来源网段", "哈希校验", "前序哈希", "当前哈希"}); err != nil {
			return err
		}
		// 不导出自由文本、请求参数或变更前后快照，避免旧日志携带凭据与业务隐私。
		_, count, err := scanAudit(tx, auditFilter(c), func(l AuditLog, username, stamp string, verified bool, _ int) error {
			status := "异常"
			if verified {
				status = "通过"
			}
			row := []string{strconv.FormatInt(l.SeqNo, 10), stamp, auditIdentifier(l.UserName), auditIdentifier(username), l.Module, l.Action, auditIdentifier(l.TargetID), auditNetwork(l.IP), status, l.PrevHash, l.CurrHash}
			for i, v := range row {
				row[i] = auditCSVCell(v)
			}
			return w.Write(row)
		})
		if err != nil {
			return err
		}
		w.Flush()
		if err := w.Error(); err != nil {
			return err
		}
		// 先完成留痕再返回文件，不记录筛选文本或导出内容。
		return appendAudit(tx, actor, "audit-logs", "export", "sys_audit_logs", map[string]any{"summary": "导出操作审计", "count": count}, c.ClientIP())
	})
	if err != nil {
		respond(c, nil, err)
		return
	}
	c.Header("Content-Disposition", `attachment; filename="audit-logs.csv"`)
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buf.Bytes())
}
