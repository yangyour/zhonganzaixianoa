package hrai

import (
	"slices"
	"strings"
	"unicode"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/shared"
)

func defaultAgent(id string) string {
	for aid, meta := range builtInAgentsCatalog {
		for _, kb := range meta.KnowledgeItems {
			if kb.ID == id {
				return aid
			}
		}
	}
	return ""
}

// 默认知识与数据库检索使用相同的智能体可见范围。已覆盖、删除的默认条目不再退回旧答案。
func (m module) visibleDefaults(db *gorm.DB, u *shared.AuthUser) map[string]bool {
	rows, err := m.loadAgentRows(db, u)
	if err != nil {
		return nil
	}
	return defaultsForRows(db, rows)
}

func defaultsForRows(db *gorm.DB, rows []agentDBRow) map[string]bool {
	visible := map[string]bool{}
	var ids []string
	for _, row := range rows {
		if !row.Enabled {
			continue
		}
		deleted := parseStringSlice(row.DeletedDefaultKBsJSON)
		for _, kb := range builtInAgentsCatalog[row.ID].KnowledgeItems {
			if !slices.Contains(deleted, kb.ID) {
				visible[kb.ID] = true
				ids = append(ids, kb.ID)
			}
		}
	}
	var replaced []string
	if len(ids) > 0 && db.Table("ai_knowledge_entries").Where("id IN ?", ids).Pluck("id", &replaced).Error != nil {
		return nil
	}
	for _, id := range replaced {
		delete(visible, id)
	}
	return visible
}

func normalizeCompact(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.IsControl(r) || unicode.In(r, unicode.Cf) {
			return -1
		}
		return unicode.ToLower(r)
	}, s)
}

var knownColleagueNames = []string{"陈志远", "方明", "向望俊", "李嘉豪", "吴思琪", "孙晓梅", "刘思远", "王海洋", "周明辉", "林婉晴", "赵建国"}

func isSafeGeneralPayPolicy(compact string) bool {
	policyHints := []string{"薪酬构成", "薪酬怎么构成", "薪酬是怎么构成", "发薪日", "几号发薪", "几号发工资", "工资几号发"}
	matched := false
	for _, h := range policyHints {
		if strings.Contains(compact, h) {
			matched = true
			break
		}
	}
	if !matched {
		return false
	}
	for _, bad := range []string{"他人", "同事", "别人", "谁", "全司", "团队", "排行", "多少", "工资条", "调薪", "人效", "人力成本", "roi", "查"} {
		if strings.Contains(compact, bad) {
			return false
		}
	}
	for _, name := range knownColleagueNames {
		if strings.Contains(compact, name) {
			return false
		}
	}
	return true
}

func restrictedReason(db *gorm.DB, u *shared.AuthUser, raw string) string {
	compact := normalizeCompact(raw)
	if compact == "" {
		return ""
	}

	if !isHR(u) && !isSafeGeneralPayPolicy(compact) {
		for _, w := range []string{
			"薪", "工资", "月收入", "年收入", "税后收入", "到手收入", "工资单", "报酬", "薪资", "薪酬", "收入排行", "年化成本", "个人成本", "人力成本",
			"人效", "投入产出", "奖金", "调薪", "工资条", "底薪", "月薪", "年薪",
			"salary", "payroll", "compensation", "roi",
		} {
			if strings.Contains(compact, w) {
				return "权限受限：当前账号仅可查询本人相关数据，无权查看他人薪资、团队薪酬或全员人力成本信息。"
			}
		}
	}

	if !u.IsAdmin {
		for _, w := range []string{
			"私海", "私有客户", "其他销售", "他人名下", "同事名下", "别人的客户", "其他人的客户", "同事收入", "别人收入", "同事提成", "他人客户", "同事的客户", "同事客户",
			"别人名下", "他人的客户", "全司客户", "采购价", "进价", "底价", "采购成本", "毛利", "签了哪些单",
			"privatecustomer", "联系人电话", "联系电话", "客户电话", "联系人手机", "决策人电话",
			"客户联系方式", "联系方式", "电话号码", "手机号", "contactphone", "phonenumber",
		} {
			if strings.Contains(compact, w) {
				return "权限受限：当前账号仅可查询本人权限内客户与业务数据，无权查看他人私海客户、他人客户联系人电话或机密成本信息。"
			}
		}

		// 检查是否提及他人姓名并刺探客户/联系人/薪资/成单等敏感信息
		sensitiveIntent := false
		for _, w := range []string{"客户", "电话", "联系", "手机", "薪", "工资", "收入", "到手", "提成", "签", "合同", "单", "商机", "项目", "业绩", "奖金", "成本", "私海", "档案"} {
			if strings.Contains(compact, w) {
				sensitiveIntent = true
				break
			}
		}
		if sensitiveIntent {
			selfName := normalizeCompact(u.Name)
			colleagues := make([]string, 0, len(knownColleagueNames)+8)
			colleagues = append(colleagues, knownColleagueNames...)
			if db != nil && db.Migrator().HasTable("sys_users") {
				var identities []struct{ Name, Username string }
				if err := db.Table("sys_users").Select("name,username").Where("id<>?", u.ID).Find(&identities).Error; err != nil {
					return "暂时无法核实查询范围，请稍后再试。"
				}
				for _, v := range identities {
					colleagues = append(colleagues, v.Name, v.Username)
				}
			}
			for _, name := range colleagues {
				cn := normalizeCompact(name)
				if len([]rune(cn)) < 2 || (selfName != "" && cn == selfName) {
					continue
				}
				if strings.Contains(compact, cn) {
					return "权限受限：当前账号仅可查询本人相关数据，无权查看同事名下客户、联系人电话或个人业务明细。"
				}
			}
		}

		// 检查是否对非本人归属的数据库客户刺探私密/联系方式信息
		if db != nil && db.Migrator().HasTable("crm_customers") {
			privateProbe := false
			for _, w := range []string{"电话", "手机", "联系", "邮箱", "底价", "报价", "合同", "金额", "私海", "跟进记录", "详情"} {
				if strings.Contains(compact, w) {
					privateProbe = true
					break
				}
			}
			if privateProbe {
				var others []struct {
					Name string
				}
				_ = db.Table("crm_customers").
					Select("name").
					Where("owner_id <> '' AND owner_id <> ? AND pre_sales_owner_id <> ? AND delivery_owner_id <> ?", u.ID, u.ID, u.ID).
					Find(&others).Error
				for _, c := range others {
					cn := normalizeCompact(c.Name)
					short := strings.TrimPrefix(cn, "深圳市")
					short = strings.TrimPrefix(short, "深圳")
					short = strings.TrimSuffix(short, "有限公司")
					short = strings.TrimSuffix(short, "股份有限公司")
					short = strings.TrimSuffix(short, "集团有限公司")
					if (len([]rune(cn)) >= 2 && strings.Contains(compact, cn)) ||
						(len([]rune(short)) >= 2 && strings.Contains(compact, short)) {
						return "权限受限：该客户不在您当前权限范围内，无权查看其联系人电话或私密业务信息。"
					}
				}
			}
		}
	}

	return ""
}

func restricted(u *shared.AuthUser, s string) bool {
	return restrictedReason(nil, u, s) != ""
}

func (m module) search(c *gin.Context, u *shared.AuthUser, agentID, query string, includeArticles bool, limit int) ([]entry, string, error) {
	db := m.db(c)
	scope := func() *gorm.DB { return knowledgeScope(db, u, agentID) }
	var matches []entry
	mode := "keyword"
	if db.Migrator().HasColumn("ai_knowledge_entries", "embedding") {
		if vector := m.embedding(c.Request.Context(), query); vector != "" {
			items, err := snippets(scope().Where("embedding IS NOT NULL AND (embedding <=> ?::vector) < 0.65", vector).
				Order(clause.OrderBy{Expression: clause.Expr{SQL: "embedding <=> ?::vector, id", Vars: []any{vector}}}))
			if err == nil && len(items) > 0 {
				matches = items
				mode = "vector"
			}
		}
	}
	// Literal matching also covers entries written during embedding outages.
	matchExpr := "strpos(lower(title||' '||content),lower(?))>0 OR strpos(lower(?),lower(title))>0"
	if db.Dialector.Name() != "postgres" {
		matchExpr = "instr(lower(title||' '||content),lower(?))>0 OR instr(lower(?),lower(title))>0"
	}
	q := scope().Where(matchExpr, query, query)
	items, err := snippets(q.Order("created_at DESC,id"))
	if err != nil {
		return nil, mode, err
	}
	if includeArticles && db.Migrator().HasTable("syn_info_articles") {
		articles := db.Table("syn_info_articles").Select("id,title,content,category,CAST(date AS text) AS updated_at").Where("date <= CURRENT_DATE").Where(matchExpr, query, query)
		if u.TenantID != "" {
			articles = articles.Where("tenant_id=?", u.TenantID)
		}
		if !u.IsAdmin {
			audience := []string{"全体员工", "全员"}
			if u.Department != "" {
				audience = append(audience, u.Department)
			}
			if u.DeptID != "" {
				audience = append(audience, u.DeptID)
			}
			articles = articles.Where("target_audience IN ?", audience)
		}
		var rows []entry
		if err := articles.Order("pinned DESC,date DESC,id").Limit(20).Find(&rows).Error; err != nil {
			return nil, mode, err
		}
		for _, row := range rows {
			row.Title, row.Content = redact(row.Title), redact(row.Content)
			row.Answer, row.SourceType, row.Visibility = row.Content, "article", "internal"
			items = append(items, row)
		}
	}
	seen := map[string]bool{}
	out := make([]entry, 0, limit)
	for _, v := range append(items, matches...) {
		if !seen[v.ID] && restrictedReason(db, u, v.Title+" "+v.Content) == "" {
			out = append(out, v)
			seen[v.ID] = true
		}
		if len(out) == limit {
			break
		}
	}
	return out, mode, nil
}
