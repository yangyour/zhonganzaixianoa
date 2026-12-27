package synergy

import (
	"context"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/rbac"
	"zhonganoa-server/internal/shared"
)

func (m *Module) canRead(ctx context.Context, u *shared.AuthUser, key string) bool {
	if m.deps.Perm == nil || m.deps.Features == nil || !m.deps.Features.IsEnabled(ctx, key) {
		return false
	}
	switch key {
	case "basics.customer":
		return !rbac.MenuDenied(m.deps.Perm, u, "basics", "bas-crm", "clientArchive")
	case "sales.projects":
		return !rbac.MenuDenied(m.deps.Perm, u, "sales", "sales-core", "projectManage") && m.deps.Perm.HasAction(ctx, u, key, "view")
	case "commerce.salesContract":
		return !rbac.MenuDenied(m.deps.Perm, u, "commerce", "com-contracts", "contractsOverview")
	case "consign.ticket400":
		return !rbac.MenuDenied(m.deps.Perm, u, "consign", "serviceManagementOverview")
	}
	return false
}

func (m *Module) visible(db *gorm.DB, u *shared.AuthUser, table string) *gorm.DB {
	cols := shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators"}
	if table == "com_sales_contracts" {
		cols.PreSalesCol, cols.AfterSalesCol = "owner_id", "owner_id"
	}
	return m.deps.Perm.ApplyDataScope(db.Table(table), u, cols)
}

func (m *Module) palette(c *gin.Context) {
	ctx, u := c.Request.Context(), shared.CurrentUser(c)
	kw := strings.TrimSpace(c.Query("q"))
	limit, err := strconv.Atoi(c.DefaultQuery("limit", "5"))
	if err != nil || limit < 1 || limit > 50 {
		finish(c, nil, errInvalid)
		return
	}
	out := gin.H{"customers": []fact{}, "projects": []fact{}, "contracts": []fact{}, "tickets": []fact{}}
	if m.deps.Perm == nil || m.deps.Features == nil {
		finish(c, nil, errDenied)
		return
	}
	if kw == "" {
		finish(c, out, nil)
		return
	}
	db := m.db(ctx)
	expected, total := "0", "0"
	if m.deps.Perm.HasAction(ctx, u, "field", "unmaskAmount") {
		expected, total = "expected_amount", "total_amount"
	}
	for _, s := range []struct{ key, feature, table, fields, search string }{
		{"customers", "basics.customer", "crm_customers", `id,code,name,tier,owner_name AS "salesOwner"`, "code,name,short_name"},
		{"projects", "sales.projects", "sal_projects", `id,project_no AS code,name,customer_name AS "customerName",win_status AS "winStatus",` + expected + ` AS "expectedAmount",stage`, "project_no,name,customer_name"},
		{"contracts", "commerce.salesContract", "com_sales_contracts", `id,contract_no AS "contractNo",title,customer_name AS "customerName",` + total + ` AS "totalAmount"`, "contract_no,title,customer_name"},
		{"tickets", "consign.ticket400", "srv_tickets_400", `id,ticket_no AS "ticketNo",title,customer_name AS "customerName",status`, "ticket_no,title,customer_name"},
	} {
		if !m.canRead(ctx, u, s.feature) {
			continue
		}
		var q *gorm.DB
		if s.key == "tickets" {
			// 与工单模块一致，工单按所属客户的四层权限过滤。
			if !m.canRead(ctx, u, "basics.customer") {
				continue
			}
			q = db.Table(s.table).Where("customer_id IN (?)", m.visible(db, u, "crm_customers").Select("id"))
		} else {
			q = m.visible(db, u, s.table)
		}
		q = q.Where("strpos(lower(concat_ws(' ',"+s.search+")),lower(?))>0", kw).Order("created_at DESC,id").Limit(limit)
		rows, err := queryFactRows(db, q, []string{s.fields})
		if err != nil {
			finish(c, nil, err)
			return
		}
		out[s.key] = rows
	}
	finish(c, out, nil)
}
