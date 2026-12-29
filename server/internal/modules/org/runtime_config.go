package org

import (
	"encoding/json"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

type StaffOptionItem struct {
	ID         string `json:"id"`
	Username   string `json:"username"`
	Name       string `json:"name"`
	DeptID     string `json:"deptId"`
	DeptName   string `json:"deptName"`
	Title      string `json:"title"`
	RoleName   string `json:"roleName"`
	IsDeptLead bool   `json:"isDeptLead"`
	Active     bool   `json:"active"`
}

func staffOptions(db *gorm.DB, c *gin.Context) (any, error) {
	active, err := strconv.ParseBool(c.DefaultQuery("onlyActive", "true"))
	if err != nil {
		return nil, bad("在职筛选无效")
	}
	q := db.Table("sys_users u")
	if shared.ProductLine(c) == "dmp" && db.Migrator().HasTable("sys_org_secondary_postings") {
		q = db.Table("("+PostingRows+") u").Where("u.org_mode=?", shared.OrgMode(c))
	}
	q = q.Joins("LEFT JOIN sys_depts d ON d.id=u.dept_id").
		Joins("LEFT JOIN sys_roles r ON r.id=u.role_ids->>0").
		Select(`u.id,u.username,u.name,u.dept_id,coalesce(nullif(d.name,''),u.dept_name) dept_name,
 u.title,coalesce(r.name,u.role_name) role_name,u.is_dept_lead,u.status='active' AS active`)
	if active {
		q = q.Where("u.status='active'")
	}
	if dept := strings.TrimSpace(c.Query("deptId")); dept != "" {
		q = q.Where("u.dept_id=?", dept)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		q = q.Where("strpos(lower(concat_ws(' ',u.name,u.username,u.title,coalesce(d.name,u.dept_name),coalesce(r.name,u.role_name))),lower(?))>0", kw)
	}
	rows := []StaffOptionItem{}
	err = q.Order("u.name,u.id").Scan(&rows).Error
	return rows, err
}

type RuntimeDictItem struct {
	Code      string `json:"code"`
	Label     string `json:"label"`
	Value     string `json:"value"`
	SortOrder int    `json:"sortOrder"`
}

func visibleDictionaries(db *gorm.DB, c *gin.Context) *gorm.DB {
	if shared.ProductLine(c) == "ecp" {
		return db.Where("category NOT IN ? AND left(code,4)<>'chn_' AND left(code,7)<>'channel'", []string{"渠道档案", "渠道申请", "销售借测"})
	}
	return db
}

func runtimeDictionaries(db *gorm.DB, c *gin.Context) (any, error) {
	db = visibleDictionaries(db, c)
	q := db.Where("status IN ('有效','active','enabled')")
	codes := strings.FieldsFunc(c.Query("codes"), func(r rune) bool { return r == ',' || r == ' ' })
	if len(codes) > 0 {
		q = q.Where("code IN ?", codes)
	}
	var dicts []Dictionary
	err := q.Select("code").Preload("Items", func(db *gorm.DB) *gorm.DB {
		return db.Where("status IN ('有效','active','enabled')").Order("sort_order,code")
	}).Find(&dicts).Error
	if err != nil {
		return nil, err
	}
	out := map[string][]RuntimeDictItem{}
	for _, d := range dicts {
		items := make([]RuntimeDictItem, 0, len(d.Items))
		for _, i := range d.Items {
			items = append(items, RuntimeDictItem{i.Code, i.Label, i.Label, i.SortOrder})
		}
		out[d.Code] = items
	}
	return out, nil
}

type RuntimeMenuItem struct {
	ID        string  `json:"id"`
	ParentID  *string `json:"parentId"`
	MenuKey   string  `json:"menuKey"`
	Name      string  `json:"name"`
	Path      string  `json:"path"`
	Icon      string  `json:"icon"`
	SortOrder int     `json:"sortOrder"`
	Visible   bool    `json:"visible"`
	MenuType  string  `json:"menuType"`
}

func runtimeMenus(db *gorm.DB, _ *gin.Context) (any, error) {
	rows := []RuntimeMenuItem{}
	// 019 使用 menu_key、title 和 active。兼容旧菜单的标识字段。
	err := db.Table("sys_menus m").Select(`id,parent_id,coalesce(to_jsonb(m)->>'menu_key',to_jsonb(m)->>'menu_code',to_jsonb(m)->>'code',perms) menu_key,
 title AS name,path,icon,sort_order,visible,menu_type`).Where("status IN ('active','enabled')").Order("sort_order,id").Scan(&rows).Error
	return rows, err
}

type RuntimePublicSettings struct {
	WatermarkEnabled        bool     `json:"watermarkEnabled"`
	CompanyName             string   `json:"companyName"`
	MaxFileSizeMb           int      `json:"maxFileSizeMb"`
	RenewalNoticeDays       int      `json:"renewalNoticeDays"`
	DefaultMarginRedlinePct float64  `json:"defaultMarginRedlinePct"`
	KcpRequiredGrades       []string `json:"kcpRequiredGrades"`
	ContractPrefix          string   `json:"contractPrefix"`
	DefaultWorkflowSlaHours int      `json:"defaultWorkflowSlaHours"`
	PoolRecycleDays         int      `json:"poolRecycleDays"`
}

func runtimeSettings(db *gorm.DB, _ *gin.Context) (any, error) {
	var name, size string
	var watermark bool
	err := db.Raw(`SELECT company_name,watermark_enabled,coalesce(general#>>'{storage,maxFileSizeMb}','') FROM sys_settings WHERE id=1`).Row().Scan(&name, &watermark, &size)
	if err != nil {
		return nil, err
	}
	mb, _ := strconv.Atoi(size)
	if mb <= 0 {
		mb = 50
	}
	out := RuntimePublicSettings{
		WatermarkEnabled: watermark, CompanyName: name, MaxFileSizeMb: mb,
		RenewalNoticeDays: 90, DefaultMarginRedlinePct: 18, KcpRequiredGrades: []string{"SS", "S", "A"},
		ContractPrefix: "ZA-XS", DefaultWorkflowSlaHours: 24, PoolRecycleDays: 30,
	}
	var rows []sysConfig
	if err := db.Select("config_key,config_value,is_builtin").Where("is_builtin").Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, v := range rows {
		out.apply(v)
	}
	return out, nil
}

// 与绑定状态共用白名单。自定义参数、模型名和未识别的值不进入全员响应。
func (p *RuntimePublicSettings) apply(v sysConfig) []string {
	if !v.IsBuiltin {
		return []string{}
	}
	raw := strings.TrimSpace(v.ConfigValue)
	n, err := strconv.Atoi(raw)
	switch v.ConfigKey {
	case "sales.margin.redline_pct":
		var pct float64
		if raw != "null" && json.Unmarshal([]byte(raw), &pct) == nil && pct >= 0 && pct <= 100 {
			p.DefaultMarginRedlinePct = pct
			return []string{"运行时配置", "报价毛利红线"}
		}
	case "sales.pool.recycle_days":
		if err == nil && n > 0 {
			p.PoolRecycleDays = n
			return []string{"运行时配置", "线索公海规则"}
		}
	case "operation.renewal.notice_days":
		if err == nil && n > 0 && n <= 365 {
			p.RenewalNoticeDays = n
			return []string{"运行时配置", "续费提醒"}
		}
	case "workflow.default_sla_hours":
		if err == nil && n > 0 {
			p.DefaultWorkflowSlaHours = n
			return []string{"运行时配置", "流程中心默认审批时限"}
		}
	case "commerce.contract.prefix":
		if raw != "" {
			p.ContractPrefix = raw
			return []string{"运行时配置", "销售合同编号"}
		}
	case "consign.kcp.required_grades":
		var grades []string
		if json.Unmarshal([]byte(raw), &grades) == nil && grades != nil {
			p.KcpRequiredGrades = grades
			return []string{"运行时配置", "交付 KCP 规则"}
		}
	case "security.watermark.enabled":
		if raw == "true" || raw == "false" {
			return []string{"安全设置", "登录与个人资料", "运行时配置"}
		}
	case "security.session.timeout_minutes":
		if err == nil && n > 0 && n <= 480 {
			return []string{"登录会话", "安全设置"}
		}
	}
	return []string{}
}

func bindingStatus(db *gorm.DB, _ *gin.Context) (any, error) {
	var rows []sysConfig
	if err := db.Select("config_key,is_builtin,config_value").Order("config_key").Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]gin.H, 0, len(rows))
	var p RuntimePublicSettings
	for _, v := range rows {
		consumers := p.apply(v)
		out = append(out, gin.H{"configKey": v.ConfigKey, "bound": len(consumers) > 0, "consumers": consumers})
	}
	return out, nil
}
