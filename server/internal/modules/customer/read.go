package customer

import (
	"encoding/json"
	"errors"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"zhonganoa-server/internal/modules/operation"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

var tiers = []string{"明星客户", "金牛客户", "潜力客户", "常规客户"}

// Deliberately separate from the private model, including the SELECT projection.
type directoryEntry struct {
	IsSilent           bool   `json:"-" gorm:"->"`
	Code               string `json:"code,omitempty"`
	CreditCode         string `json:"creditCode,omitempty"`
	CanViewDetail      *bool  `json:"canViewDetail,omitempty"`
	OwnerResigned      *bool  `json:"ownerResigned,omitempty"`
	ID                 string `json:"id"`
	Name               string `json:"name"`
	Industry           string `json:"industry"`
	Tier               string `json:"tier"`
	OwnerID            string `json:"ownerId"`
	OwnerName          string `json:"ownerName"`
	DeptName           string `json:"deptName"`
	FollowStatus       string `json:"followStatus"`
	CanRequestTransfer bool   `json:"canRequestTransfer"`
}

type customer struct {
	IsSilent          bool   `json:"isSilent" gorm:"->"`
	UnfollowedDays    int    `json:"unfollowedDays" gorm:"->"`
	ActiveStatus      string `json:"activeStatus" gorm:"-"`
	CoopCount         int    `json:"coopCount" gorm:"-"`
	ProjectCount      int    `json:"projectCount" gorm:"-"`
	TransferableCount int    `json:"transferableCount" gorm:"-"`
	WonCount          int    `json:"wonCount" gorm:"-"`
	LostCount         int    `json:"lostCount" gorm:"-"`
	RenewalCount      int    `json:"renewalCount" gorm:"-"`

	PreSalesOwner   string       `json:"preSalesOwner" gorm:"->"`
	AfterSalesOwner string       `json:"afterSalesOwner" gorm:"->"`
	Followed        bool         `json:"followed" gorm:"->"`
	Performance     *performance `json:"performance,omitempty" gorm:"-"`

	ShortName                 string      `json:"shortName" gorm:"column:short_name"`
	Industry2                 string      `json:"industry2" gorm:"column:industry2"`
	Address                   string      `json:"address" gorm:"column:address"`
	Source                    string      `json:"source" gorm:"column:source"`
	Scale                     string      `json:"scale" gorm:"column:scale"`
	IsListed                  string      `json:"isListed" gorm:"column:is_listed"`
	WorkPlanSummary           string      `json:"workPlanSummary" gorm:"column:work_plan_summary"`
	RelationshipLevel         string      `json:"relationshipLevel" gorm:"column:relationship_level"`
	LifecycleStatus           string      `json:"lifecycleStatus" gorm:"column:lifecycle_status"`
	IronTriangleAdmissionNote string      `json:"ironTriangleAdmissionNote"`
	ID                        string      `json:"id"`
	Code                      string      `json:"code"`
	Name                      string      `json:"name"`
	CreditCode                *string     `json:"creditCode"`
	Industry                  string      `json:"industry"`
	Tier                      string      `json:"tier"`
	OwnerID                   string      `json:"ownerId"`
	OwnerName                 string      `json:"ownerName"`
	DeptID                    string      `json:"deptId"`
	DeptName                  string      `json:"deptName"`
	PreSalesOwnerID           string      `json:"preSalesOwnerId"`
	DeliveryOwnerID           string      `json:"deliveryOwnerId"`
	IsIronTriangle            bool        `json:"isIronTriangle"`
	AnnualTarget              json.Number `json:"annualTarget,omitempty"`
	OutputY1                  json.Number `json:"outputY1,omitempty"`
	OutputY2                  json.Number `json:"outputY2,omitempty"`
	OutputY3                  json.Number `json:"outputY3,omitempty"`
	FollowStatus              string      `json:"followStatus"`
	LastFollowAt              *time.Time  `json:"lastFollowAt"`
	CreatedAt                 time.Time   `json:"createdAt"`
	UpdatedAt                 time.Time   `json:"updatedAt"`
}

func (row *customer) hideAmounts() {
	row.Performance = nil
	row.AnnualTarget, row.OutputY1, row.OutputY2, row.OutputY3 = "", "", "", ""
}

func search(q *gorm.DB, c *gin.Context, code string) *gorm.DB {
	for key, col := range map[string]string{"dept": "dept_name", "owner": "owner_name"} {
		if v := strings.TrimSpace(c.Query(key)); v != "" {
			q = q.Where(col+" = ?", v)
		}
	}
	// The duplicate check submits both keys. A match on either must be returned.
	kw := strings.TrimSpace(c.Query("keyword"))
	if code != "" && normalize(kw) != "" {
		q = q.Where("(credit_code=? OR normalized_name=?)", code, normalize(kw))
	} else if code != "" {
		q = q.Where("credit_code=?", code)
	} else if kw != "" {
		q = q.Where("(strpos(normalized_name,?)>0 OR strpos(lower(code),lower(?))>0 OR strpos(lower(owner_name),lower(?))>0)", normalize(kw), kw, kw)
	}
	return q
}

const silenceDaysSQL = `greatest(0,(now() AT TIME ZONE 'Asia/Shanghai')::date-
 (coalesce(last_follow_at,created_at) AT TIME ZONE 'Asia/Shanghai')::date)`

func (row *customer) activity() {
	switch {
	case row.IsSilent || row.FollowStatus == "低活跃" || row.FollowStatus == "待跟进":
		row.ActiveStatus = "低活跃"
	case row.FollowStatus == "高活跃":
		row.ActiveStatus = "高活跃"
	default:
		row.ActiveStatus = "正常"
	}
}

func (h handler) directory(c *gin.Context) {
	rules, err := operation.ReadCRM(h.db(c))
	if err != nil {
		fail(c, err)
		return
	}
	u := shared.CurrentUser(c)
	rows := []directoryEntry{}
	code := strings.ToUpper(normalize(c.Query("creditCode")))
	q := search(h.db(c).Table("crm_customers"), c, code)
	switch c.Query("scope") {
	case "mine":
		q = q.Where("owner_id=?", u.ID)
	case "others":
		q = q.Where("owner_id<>?", u.ID)
	case "pendingHandover":
		q = q.Where("owner_id='' OR NOT EXISTS (SELECT 1 FROM sys_users WHERE id=crm_customers.owner_id AND status='active')")
	}
	visible := h.scoped(h.db(c), u).Select("id")
	q = q.Select(`id,code,name,industry,tier,owner_id,owner_name,dept_name,follow_status,`+silenceDaysSQL+`>=? AS is_silent,
    CASE WHEN credit_code=? THEN credit_code ELSE '' END AS credit_code,
    id IN (?) AS can_view_detail,
    NOT EXISTS (SELECT 1 FROM sys_users WHERE id=crm_customers.owner_id AND status='active') AS owner_resigned,
  owner_id <> ? AND NOT EXISTS (SELECT 1 FROM crm_customer_claim_requests r
   WHERE r.customer_id=crm_customers.id AND r.applicant_id=? AND r.status='pending') AS can_request_transfer`, rules.CustomerSilenceDays, code, visible, u.ID, u.ID)
	if err := q.Order("code").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	for i := range rows {
		if rows[i].IsSilent {
			rows[i].FollowStatus = "低活跃"
		}
	}
	response.OK(c, rows)
}

type progress struct {
	Tier           string  `json:"tier,omitempty"`
	Count          int     `json:"count"`
	Achieved       int     `json:"achieved"`
	ProgressPct    float64 `json:"progressPct"`
	target, output float64
}

func percent(n, d float64) float64 {
	if d <= 0 {
		return 0
	}
	return math.Round(10000*n/d) / 100
}

func (p *progress) add(row customer) {
	p.Count++
	target, _ := row.AnnualTarget.Float64()
	output, _ := row.OutputY1.Float64()
	p.target += target
	p.output += output
	if target > 0 && output >= target {
		p.Achieved++
	}
	p.ProgressPct = percent(p.output, p.target)
}

type summary struct {
	TierAchievement []progress `json:"tierAchievement"`
	TargetProgress  progress   `json:"targetProgress"`
	KACoverage      struct {
		Count       int     `json:"count"`
		Total       int     `json:"total"`
		CoveragePct float64 `json:"coveragePct"`
	} `json:"kaCoverage"`
}

func aggregate(rows []customer) summary {
	var s summary
	for _, tier := range tiers {
		s.TierAchievement = append(s.TierAchievement, progress{Tier: tier})
	}
	for _, row := range rows {
		if i := slices.Index(tiers, row.Tier); i >= 0 {
			s.TierAchievement[i].add(row)
		}
		s.TargetProgress.add(row)
		if row.IsIronTriangle {
			s.KACoverage.Count++
		}
	}
	s.KACoverage.Total = len(rows)
	s.KACoverage.CoveragePct = percent(float64(s.KACoverage.Count), float64(len(rows)))
	return s
}

func privateFields(q *gorm.DB, u *shared.AuthUser) *gorm.DB {
	rules, err := operation.ReadCRM(q.Session(&gorm.Session{NewDB: true}))
	if err != nil {
		q.AddError(err)
		return q
	}
	return q.Select(`crm_customers.*,`+silenceDaysSQL+` AS unfollowed_days,`+silenceDaysSQL+`>=? AS is_silent,
 (SELECT name FROM sys_users WHERE id=crm_customers.pre_sales_owner_id) AS pre_sales_owner,
 (SELECT name FROM sys_users WHERE id=crm_customers.delivery_owner_id) AS after_sales_owner,
 EXISTS (SELECT 1 FROM crm_customer_follows f WHERE f.customer_id=crm_customers.id AND f.user_id=?) AS followed`, rules.CustomerSilenceDays, u.ID)
}

func (h handler) list(c *gin.Context) {
	q := search(h.scoped(h.db(c), shared.CurrentUser(c)), c, "")
	for key, col := range map[string]string{"deptId": "dept_id", "ownerId": "owner_id", "tier": "tier"} {
		if v := strings.TrimSpace(c.Query(key)); v != "" {
			if key == "tier" && !slices.Contains(tiers, v) {
				response.BadRequest(c, "客户分层无效")
				return
			}
			q = q.Where(col+" = ?", v)
		}
	}
	// Period changes the summary, never the set of customers.
	switch c.Query("period") {
	case "", "all", "year", "quarter", "month":
	default:
		response.BadRequest(c, "周期请选择年、季或月")
		return
	}
	rows := []customer{}
	if err := privateFields(q, shared.CurrentUser(c)).Order("code").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	if err := h.performance(c, h.db(c), rows); err != nil {
		fail(c, err)
		return
	}
	for i := range rows {
		rows[i].activity()
	}
	data := gin.H{"items": rows, "total": len(rows), "period": c.DefaultQuery("period", "all")}
	if !h.allowed(c, "field", "unmaskAmount") {
		for i := range rows {
			rows[i].hideAmounts()
		}
	}
	if h.enabled(c, "basics.customerOp") {
		data["summary"] = periodSummary(rows, c.Query("period"))
	}
	response.OK(c, data)
}

func maskPhone(phone string, visible bool) string {
	if visible || phone == "" {
		return phone
	}
	digits := []rune(phone)
	if len(digits) != 11 {
		return "****"
	}
	return string(digits[:3]) + "****" + string(digits[7:])
}

type transferEvent struct {
	FromOwnerName string    `json:"fromOwnerName"`
	ToOwnerName   string    `json:"toOwnerName"`
	FromOwnerID   string    `json:"fromOwnerId"`
	ToOwnerID     string    `json:"toOwnerId"`
	CreatedAt     time.Time `json:"createdAt"`
}

func (h handler) profile(c *gin.Context) {
	var row customer
	contacts := []contact{}
	history := []transferEvent{}
	data := gin.H{}
	// Hold a shared lock so a handover cannot change access between reads.
	err := h.db(c).Transaction(func(tx *gorm.DB) error {
		reqID := strings.TrimSpace(c.Param("id"))
		q := h.scoped(tx, shared.CurrentUser(c)).Clauses(clause.Locking{Strength: "SHARE"})
		q = q.Where("id = ?", reqID)
		if h.Perm != nil {
			q = privateFields(q, shared.CurrentUser(c))
		}
		err := q.Take(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return denied
		}
		if err != nil {
			return err
		}
		if err := tx.Table("crm_customer_contacts").Where("customer_id = ?", row.ID).Order("parent_id NULLS FIRST, id").Find(&contacts).Error; err != nil {
			return err
		}
		rows := []customer{row}
		if err := h.performance(c, tx, rows); err != nil {
			return err
		}
		row = rows[0]
		if err := h.related(c, tx, row, data); err != nil {
			return err
		}
		return tx.Table("crm_customer_transfer_logs").Select("from_owner_id,to_owner_id,created_at,(SELECT name FROM sys_users WHERE id=from_owner_id) AS from_owner_name,(SELECT name FROM sys_users WHERE id=to_owner_id) AS to_owner_name").Where("customer_id=?", row.ID).Order("created_at DESC, id DESC").Find(&history).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	visible := h.allowed(c, "field", "unmaskPhone")
	for i := range contacts {
		contacts[i].Phone = maskPhone(contacts[i].Phone, visible)
	}
	if !h.allowed(c, "field", "unmaskAmount") {
		row.hideAmounts()
	}
	row.activity()
	data["customer"], data["contacts"], data["transfers"] = row, contacts, history
	response.OK(c, data)
}

type businessInfo struct {
	Name                string `json:"name"`
	CreditCode          string `json:"creditCode,omitempty"`
	Industry            string `json:"industry,omitempty"`
	Industry1           string `json:"industry1,omitempty"`
	Industry2           string `json:"industry2,omitempty"`
	Scale               string `json:"scale,omitempty"`
	IsListed            string `json:"isListed,omitempty"`
	ShortName           string `json:"shortName,omitempty"`
	LegalRepresentative string `json:"legalRepresentative,omitempty"`
	RegisteredCapital   string `json:"registeredCapital,omitempty"`
	EstablishedDate     string `json:"establishedDate,omitempty"`
	RegStatus           string `json:"regStatus,omitempty"`
	LegalPerson         string `json:"legalPerson,omitempty"`
	Address             string `json:"address,omitempty"`
}

func (h handler) lookup(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	keyword := strings.TrimSpace(c.Query("keyword"))
	if keyword == "" {
		response.BadRequest(c, "请输入企业名称")
		return
	}
	ctx := c.Request.Context()
	key := "zhonganoa:qixin:" + keyword
	if h.Cfg != nil && strings.HasPrefix(h.Cfg.RedisKeyPrefix, "zhonganoa:") {
		key = h.RedisKey("qixin:" + keyword)
	}
	// Redis 故障时直接读取有效的工商档案，不再向故障连接回填。
	refill := false
	if h.Redis != nil {
		b, err := h.Redis.Get(ctx, key).Bytes()
		var cached businessInfo
		if err == nil && json.Unmarshal(b, &cached) == nil && strings.TrimSpace(cached.Name) != "" {
			response.OK(c, cached)
			return
		}
		refill = err == nil || errors.Is(err, redis.Nil)
	}
	var cache struct {
		Payload   string
		ExpiresAt time.Time
	}
	err := h.db(c).Table("crm_qixin_cache").Where("keyword=? AND expires_at>clock_timestamp()", keyword).Take(&cache).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.NotFound(c, "暂无该企业的工商信息")
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	var info businessInfo
	if err := json.Unmarshal([]byte(cache.Payload), &info); err != nil || strings.TrimSpace(info.Name) == "" {
		response.ServerError(c, "工商信息暂不可用")
		return
	}
	if ttl := time.Until(cache.ExpiresAt); refill && ttl > 0 {
		// 仅缓存客户建档所需字段，不复制来源记录中的内部字段。
		if data, err := json.Marshal(info); err == nil {
			h.Redis.Set(ctx, key, data, min(ttl, 24*time.Hour))
		}
	}
	response.OK(c, info)
}
