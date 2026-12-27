package sales

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type biddingInfo struct {
	ProjectID      string          `json:"projectId"`
	TenderNo       string          `json:"tenderNo"`
	AgencyName     string          `json:"agencyName"`
	SignupDeadline string          `json:"signupDeadline"`
	BidOpenAt      string          `json:"bidOpenAt"`
	AuthLetters    json.RawMessage `json:"authLetters" gorm:"column:auth_letters_json;type:jsonb"`
	UpdatedAt      *time.Time      `json:"updatedAt,omitempty"`
}

func bidTime(v string) (*time.Time, error) {
	if v == "" {
		return nil, nil
	}
	for _, layout := range []string{time.DateOnly, "2006-01-02T15:04", time.RFC3339} {
		if t, err := time.ParseInLocation(layout, v, businessZone); err == nil {
			return &t, nil
		}
	}
	return nil, invalid("请检查招标日期")
}

func (s service) bidding(c *gin.Context) {
	db, u, id := s.db(c), shared.CurrentUser(c), c.Param("id")
	var p project
	if failed(c, s.projects(db, u).Select("id").Where("id=?", id).Take(&p).Error) {
		return
	}
	var in biddingInfo
	if c.Request.Method == http.MethodPut {
		if c.ShouldBindJSON(&in) != nil {
			failed(c, invalid("请检查招标信息"))
			return
		}
		start, err := bidTime(in.SignupDeadline)
		if failed(c, err) {
			return
		}
		open, err := bidTime(in.BidOpenAt)
		if failed(c, err) {
			return
		}
		if start != nil && open != nil && start.After(*open) {
			failed(c, invalid("报名截止时间不能晚于开标时间"))
			return
		}
		if len(in.AuthLetters) == 0 {
			in.AuthLetters = json.RawMessage("[]")
		}
		var letters []map[string]any
		if json.Unmarshal(in.AuthLetters, &letters) != nil || letters == nil {
			failed(c, invalid("请检查授权函清单"))
			return
		}
		err = db.Exec(`INSERT INTO sal_project_biddings(project_id,tender_no,agency_name,signup_deadline,bid_open_at,auth_letters_json)
    VALUES (?,?,?,?,?,?::jsonb) ON CONFLICT(project_id) DO UPDATE SET tender_no=excluded.tender_no,
    agency_name=excluded.agency_name,signup_deadline=excluded.signup_deadline,bid_open_at=excluded.bid_open_at,
    auth_letters_json=excluded.auth_letters_json,updated_at=now()`, id, strings.TrimSpace(in.TenderNo), strings.TrimSpace(in.AgencyName), start, open, string(in.AuthLetters)).Error
		if failed(c, err) {
			return
		}
	}
	var out biddingInfo
	err := db.Table("sal_project_biddings").Select(`project_id,tender_no,agency_name,auth_letters_json,updated_at,
 coalesce(to_char(signup_deadline AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI:SS"+08:00"'),'') signup_deadline,
 coalesce(to_char(bid_open_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI:SS"+08:00"'),'') bid_open_at`).Where("project_id=?", id).Take(&out).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		response.OK(c, biddingInfo{ProjectID: id, AuthLetters: json.RawMessage("[]")})
		return
	}
	if failed(c, err) {
		return
	}
	if c.Request.Method == http.MethodPut {
		s.saved(c, "bidding", id, out)
		return
	}
	response.OK(c, out)
}

type bidDeposit struct {
	ID                 string    `json:"id"`
	ProjectID          string    `json:"projectId"`
	DepositType        string    `json:"depositType"`
	PayeeAgency        string    `json:"payeeAgency"`
	Amount             money     `json:"amount"`
	PaidDate           string    `json:"paidDate"`
	ExpectedRefundDate string    `json:"expectedRefundDate"`
	RefundedAmount     money     `json:"refundedAmount"`
	Status             string    `json:"status"`
	Remark             string    `json:"remark"`
	CreatedBy          string    `json:"createdBy"`
	CreatedAt          time.Time `json:"createdAt"`
}

func (d bidDeposit) statusAt(today string) string {
	switch {
	case d.RefundedAmount == d.Amount:
		return "已全额退还"
	case d.ExpectedRefundDate < today:
		return "overdue_refund"
	case d.RefundedAmount > 0:
		return "部分退还"
	default:
		return "已缴纳"
	}
}

func (s service) deposits(db *gorm.DB, u *shared.AuthUser) *gorm.DB {
	return db.Table("fin_bid_deposits").Where("project_id IN (?)", s.projects(db, u).Select("id"))
}

const depositFields = "id,project_id,deposit_type,payee_agency,amount,paid_date::text AS paid_date,expected_refund_date::text AS expected_refund_date,refunded_amount,status,remark,created_by,created_at"

func (s service) listDeposits(c *gin.Context) {
	db, u := s.db(c), shared.CurrentUser(c)
	query := func() *gorm.DB {
		q := s.deposits(db, u)
		if id := c.Query("projectId"); id != "" {
			q = q.Where("project_id=?", id)
		}
		return q
	}
	today := time.Now().In(businessZone).Format(time.DateOnly)
	if failed(c, query().Where("expected_refund_date<? AND refunded_amount<amount AND status IN ('已缴纳','部分退还','pending_refund')", today).Update("status", "overdue_refund").Error) {
		return
	}
	rows := []bidDeposit{}
	q := query()
	if status := c.Query("status"); status != "" {
		q = q.Where("status=?", status)
	}
	if !failed(c, q.Select(depositFields).Order("created_at DESC,id").Find(&rows).Error) {
		response.OK(c, rows)
	}
}

func (s service) createDeposit(c *gin.Context) {
	var d bidDeposit
	if c.ShouldBindJSON(&d) != nil || d.Amount <= 0 || strings.TrimSpace(d.PayeeAgency) == "" || strings.TrimSpace(d.ProjectID) == "" {
		failed(c, invalid("请填写项目、收款单位和保证金金额"))
		return
	}
	switch d.DepositType {
	case "现金保证金", "银行保函", "保险保函":
	default:
		failed(c, invalid("请选择保证金类型"))
		return
	}
	_, err1 := time.Parse(time.DateOnly, d.PaidDate)
	_, err2 := time.Parse(time.DateOnly, d.ExpectedRefundDate)
	if err1 != nil || err2 != nil || d.PaidDate > d.ExpectedRefundDate {
		failed(c, invalid("请检查缴纳和预计退还日期"))
		return
	}
	db, u := s.db(c), shared.CurrentUser(c)
	var p project
	if failed(c, s.projects(db, u).Select("id").Where("id=?", d.ProjectID).Take(&p).Error) {
		return
	}
	d.ID, d.CreatedBy, d.CreatedAt, d.RefundedAmount = uuid.NewString(), u.ID, time.Now(), 0
	d.Status = d.statusAt(d.CreatedAt.In(businessZone).Format(time.DateOnly))
	if !failed(c, db.Table("fin_bid_deposits").Create(&d).Error) {
		s.saved(c, "bidDeposit", d.ID, d)
	}
}

func (s service) refundDeposit(c *gin.Context) {
	var in struct {
		RefundedAmount money
		Remark         string
	}
	if c.ShouldBindJSON(&in) != nil || in.RefundedAmount <= 0 {
		failed(c, invalid("请填写本次退款金额"))
		return
	}
	var d bidDeposit
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		q := s.deposits(tx, shared.CurrentUser(c)).Select(depositFields).Where("id=?", c.Param("id"))
		if err := q.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&d).Error; err != nil {
			return err
		}
		if d.Status == "已转履约" || in.RefundedAmount > d.Amount-d.RefundedAmount {
			return invalid("退款金额超过可退余额")
		}
		d.RefundedAmount += in.RefundedAmount
		d.Status = d.statusAt(time.Now().In(businessZone).Format(time.DateOnly))
		if remark := strings.TrimSpace(in.Remark); remark != "" {
			if d.Remark != "" {
				d.Remark += "；"
			}
			d.Remark += remark
		}
		return tx.Table("fin_bid_deposits").Where("id=?", d.ID).Updates(map[string]any{"status": d.Status, "refunded_amount": d.RefundedAmount, "remark": d.Remark}).Error
	})
	if !failed(c, err) {
		s.saved(c, "bidDepositRefund", d.ID, d)
	}
}
