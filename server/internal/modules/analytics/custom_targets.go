package analytics

import (
	"math"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type customLine struct {
	ID        string `json:"id"`
	TenantID  string `json:"-"`
	OrgMode   string `json:"-"`
	Code      string `json:"code" binding:"required,max=80"`
	Name      string `json:"name" binding:"required,max=100"`
	Unit      string `json:"unit"`
	SortOrder int    `json:"sortOrder"`
	Enabled   bool   `json:"enabled"`
}

func scopedTable(db *gorm.DB, c *gin.Context, table string) *gorm.DB {
	return db.Table(table).Where("tenant_id=? AND org_mode=?", shared.TenantOf(c), shared.OrgMode(c))
}

func listLines(db *gorm.DB, c *gin.Context) ([]customLine, error) {
	lines := []customLine{}
	err := scopedTable(db, c, "tgt_custom_lines").Order("sort_order,code").Find(&lines).Error
	return lines, err
}

func changed(c *gin.Context, r *gorm.DB, data any) {
	if r.Error != nil {
		fail(c, r.Error)
		return
	}
	if r.RowsAffected != 1 {
		fail(c, gorm.ErrRecordNotFound)
		return
	}
	response.OK(c, data)
}

func (m module) productLines(c *gin.Context) {
	db := m.db(c)
	q := scopedTable(db, c, "tgt_custom_lines")
	id := c.Param("id")
	switch c.Request.Method {
	case "GET":
		lines, err := listLines(db, c)
		if err != nil {
			fail(c, err)
			return
		}
		response.OK(c, lines)
		return
	case "DELETE":
		changed(c, q.Where("id=?", id).Delete(&customLine{}), true)
		return
	}
	var v customLine
	if c.ShouldBindJSON(&v) != nil || strings.TrimSpace(v.Name) == "" || strings.TrimSpace(v.Code) == "" {
		response.BadRequest(c, "请填写产品线名称和编码")
		return
	}
	v.Code = strings.ToUpper(strings.TrimSpace(v.Code))
	v.Name = strings.TrimSpace(v.Name)
	v.ID = id
	v.TenantID = shared.TenantOf(c)
	v.OrgMode = shared.OrgMode(c)
	if id == "" {
		v.ID = uuid.NewString()
		changed(c, q.Create(&v), v)
	} else {
		changed(c, q.Where("id=?", id).Select("code", "name", "unit", "sort_order", "enabled").Updates(&v), v)
	}
}

func (m module) reorderLines(c *gin.Context) {
	var ids []string
	if c.ShouldBindJSON(&ids) != nil || len(ids) == 0 {
		response.BadRequest(c, "请检查产品线顺序")
		return
	}
	var result []customLine
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		seen := map[string]bool{}
		for i, id := range ids {
			if seen[id] {
				return errInvalid
			}
			seen[id] = true
			r := scopedTable(tx, c, "tgt_custom_lines").Where("id=?", id).Update("sort_order", i+1)
			if r.Error != nil {
				return r.Error
			}
			if r.RowsAffected != 1 {
				return gorm.ErrRecordNotFound
			}
		}
		var err error
		result, err = listLines(tx, c)
		if len(result) != len(ids) && err == nil {
			return errInvalid
		}
		return err
	})
	if err != nil {
		fail(c, err)
		return
	}
	response.OK(c, result)
}

type targetNode struct {
	ID       string             `json:"id"`
	Name     string             `json:"name"`
	ParentID string             `json:"parentId,omitempty"`
	Level    string             `json:"level"`
	Role     string             `json:"roleLabel"`
	Target   float64            `json:"totalTarget"`
	Actual   float64            `json:"totalActual"`
	Gap      float64            `json:"totalGap"`
	Pct      float64            `json:"completionPct"`
	Targets  map[string]float64 `json:"lineTargets"`
	Actuals  map[string]float64 `json:"lineActuals"`
	Gaps     map[string]float64 `json:"lineGaps"`
	Children []*targetNode      `json:"children,omitempty"`
}

func newTargetNode(id, name, parent, level, role string) *targetNode {
	return &targetNode{ID: id, Name: name, ParentID: parent, Level: level, Role: role, Targets: map[string]float64{}, Actuals: map[string]float64{}, Gaps: map[string]float64{}}
}
func (n *targetNode) add(code string, target, actual float64) {
	n.Targets[code] += target
	n.Actuals[code] += actual
	n.Gaps[code] = roundWan(n.Actuals[code] - n.Targets[code])
	n.Target += target
	n.Actual += actual
	n.Gap = roundWan(n.Actual - n.Target)
	if n.Target > 0 {
		n.Pct = math.Round(1000*n.Actual/n.Target) / 10
	}
}

func (m module) targetTree(c *gin.Context) {
	var in struct {
		Year        int `form:"year" binding:"required,min=1900,max=9999"`
		NodeID      string
		DeptID      string `form:"deptId"`
		OwnerID     string `form:"ownerId"`
		LineTargets map[string]float64
	}
	if c.ShouldBind(&in) != nil {
		response.BadRequest(c, "请检查年份和目标")
		return
	}
	db := m.db(c)
	u := shared.CurrentUser(c)
	people := m.people(db, u).Where("u.status='active'")
	if in.DeptID != "" {
		people = people.Where("(u.dept_id=? OR u.dept_name=?)", in.DeptID, in.DeptID)
	}
	if in.OwnerID != "" {
		people = people.Where("u.id=?", in.OwnerID)
	}
	lines, err := listLines(db, c)
	if err != nil {
		fail(c, err)
		return
	}
	if c.Request.Method == "PUT" {
		var count int64
		if err = people.Session(&gorm.Session{}).Where("u.id=?", in.NodeID).Count(&count).Error; err != nil {
			fail(c, err)
			return
		}
		if count != 1 || len(in.LineTargets) == 0 {
			fail(c, gorm.ErrRecordNotFound)
			return
		}
		err = db.Transaction(func(tx *gorm.DB) error {
			for code, amt := range in.LineTargets {
				if amt < 0 {
					return errInvalid
				}
				r := tx.Exec(`INSERT INTO tgt_custom_values(tenant_id,org_mode,year,owner_id,line_id,amount)
     SELECT tenant_id,org_mode,?,?,id,? FROM tgt_custom_lines WHERE tenant_id=? AND org_mode=? AND code=? AND enabled
     ON CONFLICT(tenant_id,org_mode,year,owner_id,line_id) DO UPDATE SET amount=excluded.amount`, in.Year, in.NodeID, amt, shared.TenantOf(c), shared.OrgMode(c), code)
				if r.Error != nil {
					return r.Error
				}
				if r.RowsAffected != 1 {
					return errInvalid
				}
			}
			return nil
		})
		if err != nil {
			fail(c, err)
			return
		}
	}
	var rows []struct {
		ID, Name, DeptID, DeptName, RoleName, Code string
		Target, Actual                             float64
	}
	actual := `SELECT '' owner_id,'' brand,0 amount WHERE false`
	if m.enabled(c.Request.Context(), "commerce.salesContract") {
		actual = `SELECT s.owner_id,coalesce(nullif(p.product_line,''),s.brand) brand,sum(s.total_amount)/10000 amount
 FROM com_sales_contracts s LEFT JOIN sal_projects p ON p.id=s.project_id
 WHERE (s.sealed OR s.status IN ('已签约','已生效','履约中','已完成'))
 AND extract(year from coalesce(s.sealed_at,s.created_at) AT TIME ZONE 'Asia/Shanghai')=(SELECT yr FROM cfg) GROUP BY 1,2`
	}
	err = db.Raw(`WITH cfg AS (SELECT ?::int yr),actual AS (`+actual+`)
 SELECT u.id,u.name,u.dept_id,u.dept_name,u.role_name,l.code,v.amount target,a.amount actual FROM (?) u
 LEFT JOIN tgt_custom_lines l ON l.tenant_id=? AND l.org_mode=? AND l.enabled
 LEFT JOIN tgt_custom_values v ON v.owner_id=u.id AND v.line_id=l.id AND v.year=(SELECT yr FROM cfg)
 LEFT JOIN actual a ON a.owner_id=u.id AND a.brand=l.name ORDER BY u.dept_id,u.id,l.sort_order`,
		in.Year, people.Select("u.id,u.name,u.dept_id,u.dept_name,u.role_name"), shared.TenantOf(c), shared.OrgMode(c)).Scan(&rows).Error
	if err != nil {
		fail(c, err)
		return
	}
	root := newTargetNode("org:"+shared.TenantOf(c), u.TenantName, "", "org", "企业")
	if root.Name == "" {
		root.Name = "全公司"
	}
	depts := map[string]*targetNode{}
	persons := map[string]*targetNode{}
	for _, r := range rows {
		d := depts[r.DeptID]
		if d == nil {
			d = newTargetNode("group:"+r.DeptID, r.DeptName, root.ID, "dept", "部门")
			depts[r.DeptID] = d
			root.Children = append(root.Children, d)
		}
		p := persons[r.ID]
		if p == nil {
			p = newTargetNode(r.ID, r.Name, d.ID, "person", r.RoleName)
			persons[r.ID] = p
			d.Children = append(d.Children, p)
		}
		if r.Code != "" {
			for _, n := range []*targetNode{p, d, root} {
				n.add(r.Code, r.Target, r.Actual)
			}
		}
	}
	response.OK(c, gin.H{"year": in.Year, "lines": lines, "roots": []*targetNode{root}})
}
