package workflow

import (
	"bytes"
	"encoding/json"
	"math/big"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/modules/org"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type routeInput struct {
	OrgMode            string          `json:"-"`
	DiscountBelowPct   json.Number     `json:"discountBelowPct"`
	IsAbnormal         json.RawMessage `json:"isAbnormal"`
	InitiatorID        string          `json:"initiatorId"`
	Amount             json.Number     `json:"amount"`
	MarginBelowRedline json.RawMessage `json:"marginBelowRedline"`
	Urgency            string          `json:"urgency"`
	Urgent             json.RawMessage `json:"urgent"`
	SelectedApprovers  json.RawMessage `json:"selectedApprovers"`
	CCUserIDs          []string        `json:"ccUserIds"`
}

func booleanValue(raw json.RawMessage) (int, error) {
	switch strings.Trim(string(raw), `"`) {
	case "true", "1":
		return 1, nil
	case "false", "0":
		return 0, nil
	}
	return 0, errInvalid
}

func matches(cond *NodeCondition, in routeInput) (bool, error) {
	if cond == nil {
		return true, nil
	}
	var cmp int
	switch cond.Field {
	case "amount", "discountBelowPct":
		amount := in.Amount.String()
		if cond.Field == "discountBelowPct" {
			amount = in.DiscountBelowPct.String()
			if amount == "" {
				amount = "100"
			}
		}
		if amount == "" {
			amount = "0"
		}
		threshold := strings.Trim(string(cond.Value), `"`)
		if !amountPattern.MatchString(amount) || !amountPattern.MatchString(threshold) {
			return false, errInvalid
		}
		// 使用十进制精确比较，避免大额单据在分位上丢失精度。
		a, _ := new(big.Rat).SetString(amount)
		b, _ := new(big.Rat).SetString(threshold)
		if cond.Field == "discountBelowPct" && (a.Sign() < 0 || b.Sign() < 0 || a.Cmp(big.NewRat(100, 1)) > 0 || b.Cmp(big.NewRat(100, 1)) > 0) {
			return false, errInvalid
		}
		cmp = a.Cmp(b)
	case "marginBelowRedline", "urgent", "isAbnormal":
		raw := in.Urgent
		if cond.Field == "isAbnormal" {
			if cond.Operator != "==" {
				return false, errInvalid
			}
			raw = in.IsAbnormal
		} else if cond.Field == "marginBelowRedline" {
			raw = in.MarginBelowRedline
		} else if len(raw) == 0 && (in.Urgency == "加急" || in.Urgency == "特急") {
			raw = []byte("true")
		}
		if len(raw) == 0 {
			raw = []byte("false")
		}
		a, err := booleanValue(raw)
		if err != nil {
			return false, err
		}
		b, err := booleanValue(cond.Value)
		if err != nil {
			return false, err
		}
		cmp = a - b
	default:
		return false, errInvalid
	}
	switch cond.Operator {
	case ">=":
		return cmp >= 0, nil
	case ">":
		return cmp > 0, nil
	case "<=":
		return cmp <= 0, nil
	case "<":
		return cmp < 0, nil
	case "==":
		return cmp == 0, nil
	}
	return false, errInvalid
}

// 兼容整单选择和按节点 ID / 下标分别选择。姓名一律取自通讯录。
func selectedIDs(raw json.RawMessage, n Node, index int) []string {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 {
		return nil
	}
	if raw[0] == '{' {
		var groups map[string]json.RawMessage
		if json.Unmarshal(raw, &groups) != nil {
			return nil
		}
		raw = groups[n.ID]
		if raw == nil {
			raw = groups[strconv.Itoa(index)]
		}
	}
	var ids []string
	if json.Unmarshal(raw, &ids) == nil {
		return ids
	}
	var people []Person
	if json.Unmarshal(raw, &people) == nil {
		ids = nil
		for _, p := range people {
			ids = append(ids, p.ID)
		}
		return ids
	}
	var id string
	if json.Unmarshal(raw, &id) == nil {
		return []string{id}
	}
	return nil
}

func activePeople(q *gorm.DB) ([]Person, error) {
	var people []Person
	err := q.Select("u.id,u.name").Where("u.status='active'").Order("u.id").Find(&people).Error
	for j := range people {
		people[j].ID = canonicalUserID(people[j].ID)
	}
	return people, err
}

func peopleByID(db *gorm.DB, ids []string) ([]Person, error) {
	var aliases []string
	for _, id := range ids {
		aliases = append(aliases, idAliases(id)...)
	}
	if len(aliases) == 0 {
		return nil, nil
	}
	return activePeople(db.Table("sys_users u").Where("u.id IN ?", aliases))
}

func dynamicPeople(db *gorm.DB, n Node, index int, in routeInput) ([]Person, error) {
	q := db.Table("sys_users u")
	initiator := "sys_users a"
	usePostings := in.OrgMode != "" && db.Migrator().HasTable("sys_org_secondary_postings")
	if usePostings {
		q = db.Table("("+org.PostingRows+") u").Where("u.org_mode=?", in.OrgMode)
		initiator = "(" + org.PostingRows + ") a"
		if n.AssigneeType == "DIRECT_MANAGER" || n.AssigneeType == "DEPT_LEAD" {
			q = q.Where("a.org_mode=?", in.OrgMode)
		}
	}
	switch n.AssigneeType {
	case "ROLE":
		if len(n.RoleIDs) == 0 {
			return nil, nil
		}
		var linked bool
		if err := db.Raw("SELECT to_regclass('sys_user_roles') IS NOT NULL").Scan(&linked).Error; err != nil {
			return nil, err
		}
		if linked && !usePostings {
			q = q.Where("EXISTS (SELECT 1 FROM sys_user_roles r WHERE r.user_id=u.id AND r.role_id IN ?)", n.RoleIDs)
		} else {
			// 001 / 003 组织库使用用户行上的 JSONB 角色列表。
			q = q.Where("EXISTS (SELECT 1 FROM jsonb_array_elements_text(u.role_ids) r(id) WHERE r.id IN ?)", n.RoleIDs)
		}
	case "POST":
		q = q.Where("u.title<>'' AND u.title IN ?", n.PostNames)
	case "DIRECT_MANAGER":
		q = q.Joins("JOIN "+initiator+" ON a.id IN ?", idAliases(in.InitiatorID)).
			Where("a.manager_id<>'' AND (u.id=a.manager_id OR u.id='user:'||a.manager_id OR 'user:'||u.id=a.manager_id)")
	case "DEPT_LEAD":
		q = q.Joins("JOIN "+initiator+" ON a.id IN ? LEFT JOIN sys_depts d ON d.id=a.dept_id", idAliases(in.InitiatorID))
		const leader = "(u.id=d.leader_id OR u.id='user:'||d.leader_id OR 'user:'||u.id=d.leader_id)"
		q = q.Where("a.dept_id<>'' AND (" + leader + " OR (u.dept_id=a.dept_id AND u.is_dept_lead))").
			Order("CASE WHEN " + leader + " THEN 0 ELSE 1 END").Limit(1)
	case "INITIATOR_SELECT":
		return peopleByID(db, selectedIDs(in.SelectedApprovers, n, index))
	default:
		return nil, nil
	}
	return activePeople(q)
}

func resolvePeople(db *gorm.DB, n Node, index int, in routeInput) ([]Person, error) {
	people, err := dynamicPeople(db, n, index, in)
	if err != nil || len(people) > 0 {
		return people, err
	}
	seen := map[string]bool{}
	for _, p := range n.Assignees {
		p.ID = canonicalUserID(p.ID)
		if bareUserID(p.ID) != "" && !seen[p.ID] {
			people = append(people, p)
			seen[p.ID] = true
		}
	}
	if len(people) > 0 && (n.AssigneeType == "" || n.AssigneeType == "USER") {
		return people, nil
	}
	if len(people) > 0 {
		var ids []string
		for _, p := range people {
			ids = append(ids, p.ID)
		}
		people, err = peopleByID(db, ids)
		if err != nil || len(people) > 0 {
			return people, err
		}
	}
	people, err = activePeople(db.Table("sys_users u").Where("u.is_admin").Order("CASE WHEN u.id='user:admin' THEN 0 ELSE 1 END").Limit(1))
	if err != nil || len(people) > 0 {
		return people, err
	}
	return []Person{{ID: "user:admin", Name: "管理员"}}, nil
}

// 冻结发起时的拓扑和条件结果，人员在进入节点时按当时的通讯录解析。
func prepareRoute(t Template, initiator Person, in routeInput) ([]Node, error) {
	nodes, err := snapshot(t, initiator)
	if err != nil {
		return nil, err
	}
	for j := 2; j < len(nodes)-1; j++ {
		n := &nodes[j]
		matched, err := matches(n.Condition, in)
		if err != nil {
			return nil, err
		}
		if !matched {
			n.Status = "skipped"
			n.Assignees = nil
		}
	}
	return nodes, nil
}

func (m *Module) previewRoute(c *gin.Context) {
	var input routeInput
	if c.ShouldBindJSON(&input) != nil || bareUserID(input.InitiatorID) == "" {
		finish(c, nil, errInvalid)
		return
	}
	db := m.db(c)
	var t Template
	if err := visibleTemplates(db, c).Take(&t, "code=?", c.Param("code")).Error; err != nil {
		finish(c, nil, err)
		return
	}
	initiator, err := recipient(db, input.InitiatorID, "")
	if err != nil {
		finish(c, nil, err)
		return
	}
	input.InitiatorID = initiator.ID
	input.OrgMode = shared.ContextOrgMode(c.Request.Context())
	nodes, err := prepareRoute(t, initiator, input)
	if err != nil {
		finish(c, nil, err)
		return
	}
	rows := make([]gin.H, len(nodes))
	for j, n := range nodes {
		if n.Type == "APPROVE" && n.SignMode == "" {
			n.SignMode = "AND"
		}
		if (n.Type == "APPROVE" || n.Type == "CC") && n.Status != "skipped" {
			n.Assignees, err = resolvePeople(db, n, j, input)
			if err != nil {
				finish(c, nil, err)
				return
			}
		}
		people := []Person{}
		for _, p := range n.Assignees {
			if n.Type == "APPROVE" {
				p, _, err = delegatedPerson(db, t.Code, p)
				if err != nil {
					finish(c, nil, err)
					return
				}
			}
			people = append(people, p)
		}
		rows[j] = gin.H{"index": j, "label": n.Label, "type": n.Type, "signMode": n.SignMode, "skipped": n.Status == "skipped", "resolvedAssignees": people}
		if n.Status == "skipped" {
			rows[j]["skipReason"] = "未满足条件"
		}
	}
	response.OK(c, gin.H{"matchedNodes": rows})
}
