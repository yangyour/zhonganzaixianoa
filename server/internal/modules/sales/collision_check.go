package sales

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"zhonganoa-server/internal/modules/customer"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var locationPrefix = regexp.MustCompile(`^([^省市]{2,8}省)?[^省市]{2,8}市|^[^省市]{2,8}省`)
var companySuffix = regexp.MustCompile(`(股份|集团|有限责任公司|有限公司|公司|省|市)+$`)

func companyRoot(name string) string {
	name = customer.NormalizeName(name)
	return companySuffix.ReplaceAllString(locationPrefix.ReplaceAllString(name, ""), "")
}

func collisionReason(root, code, name, credit string) string {
	credit = customer.NormalizeName(credit)
	if len(code) >= 6 && len(credit) >= 6 && (strings.Contains(credit, code) || strings.Contains(code, credit)) {
		return "creditCode"
	}
	other := companyRoot(name)
	if utf8.RuneCountInString(root) >= 2 && utf8.RuneCountInString(other) >= 2 && (strings.Contains(other, root) || strings.Contains(root, other)) {
		return "companyName"
	}
	return ""
}

type collisionHit struct {
	ID          string `json:"id"`
	Type        string `json:"type"`
	CompanyName string `json:"companyName"`
	OwnerName   string `json:"ownerName"`
	MatchBy     string `json:"matchBy"`
}

func (s service) collisionCheck(c *gin.Context) {
	var in struct{ CompanyName, CreditCode string }
	if c.ShouldBindJSON(&in) != nil || first(in.CompanyName) == "" {
		failed(c, invalid("请填写公司名称"))
		return
	}
	root, code := companyRoot(in.CompanyName), customer.NormalizeName(in.CreditCode)
	if utf8.RuneCountInString(root) < 2 && len(code) < 6 {
		failed(c, invalid("请补全公司名称或信用代码"))
		return
	}
	db, u := s.db(c), shared.CurrentUser(c)
	customers := s.deps.Perm.ApplyDataScope(db.Table("crm_customers"), u, shared.ScopeColumns{
		OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "pre_sales_owner_id", AfterSalesCol: "delivery_owner_id", CollabArrayCol: "collaborators",
	}).Select("id,name,credit_code,owner_name")
	projects := s.projects(db, u).Select("id,customer_id,customer_name,owner_name")
	leads := db.Table("sal_leads").Select("id,customer_id,customer_name,owner_name")
	if !u.IsAdmin {
		leads = leads.Where("owner_id=? OR (status='公海待认领' AND coalesce(owner_id,'')='')", u.ID)
	}
	// 只用可见客户的信用代码匹配，结果不返回信用代码、联系方式或商机金额。
	rows, err := db.Raw(`WITH customers AS (?), candidates AS (
 SELECT 'customer' kind,id,name,owner_name,credit_code FROM customers
 UNION ALL SELECT 'project',p.id,p.customer_name,p.owner_name,c.credit_code FROM (?) p LEFT JOIN customers c ON c.id=p.customer_id
 UNION ALL SELECT 'lead',l.id,l.customer_name,l.owner_name,c.credit_code FROM (?) l LEFT JOIN customers c ON c.id=l.customer_id)
 SELECT kind,id,name,owner_name,coalesce(credit_code,'') FROM candidates ORDER BY kind,id`, customers, projects, leads).Rows()
	if failed(c, err) {
		return
	}
	defer rows.Close()
	hits := []collisionHit{}
	for rows.Next() {
		var h collisionHit
		var credit string
		if failed(c, rows.Scan(&h.Type, &h.ID, &h.CompanyName, &h.OwnerName, &credit)) {
			return
		}
		h.MatchBy = collisionReason(root, code, h.CompanyName, credit)
		if h.MatchBy != "" {
			hits = append(hits, h)
		}
	}
	if !failed(c, rows.Err()) {
		response.OK(c, gin.H{"hasCollision": len(hits) > 0, "matches": hits})
	}
}
