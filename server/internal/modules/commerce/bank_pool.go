package commerce

import (
	"encoding/json"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

const poolTable = "fin_bank_receipt_pool"

type receiptInput struct {
	BankFlowNo, PayerName, BankAccountName, TradeDate, Summary string
	TotalAmount                                                money
}
type allocation struct {
	ContractID string
	Amount     money
	Remark     string
}

func (m module) poolRows(tx *gorm.DB, u *shared.AuthUser, q *gorm.DB) ([]json.RawMessage, error) {
	visible := m.scoped(tx, u).Select("c.id")
	return records(q.Joins(`LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',v.id,'contractId',c.id,'contractNo',c.contract_no,'contractTitle',c.title,'customerName',c.customer_name,'amount',v.amount,'allocatedAt',v.created_at,'remark',v.remark) ORDER BY v.created_at,v.id) AS allocations
 FROM fin_receipt_verifications v JOIN com_sales_contracts c ON c.id=v.contract_id WHERE v.bank_pool_id=b.id AND c.id IN (?)) a ON true`, visible).Order("b.trade_date DESC,b.created_at DESC,b.id"), `jsonb_build_object('id',b.id,'bankFlowNo',b.bank_flow_no,'payerName',b.payer_name,'bankAccountName',b.bank_account_name,
 'totalAmount',b.total_amount,'allocatedAmount',b.allocated_amount,'remainingAmount',b.total_amount-b.allocated_amount,
 'tradeDate',b.trade_date,'summary',b.summary,'status',b.status,'importedBy',b.imported_by,'createdAt',b.created_at,'allocations',coalesce(a.allocations,'[]'::jsonb))`)
}

func (m module) bankList(c *gin.Context) {
	tx := m.db(c)
	q := tx.Table(poolTable + " b")
	if status := c.Query("status"); status != "" && status != "all" {
		q = q.Where("b.status=?", status)
	}
	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		q = q.Where("concat_ws(' ',b.bank_flow_no,b.payer_name,b.bank_account_name,b.summary) ILIKE ?", "%"+kw+"%")
	}
	rows, err := m.poolRows(tx, shared.CurrentUser(c), q)
	reply(c, rows, err)
}

func (m module) bankImport(c *gin.Context) {
	var raw json.RawMessage
	if !bind(c, &raw) {
		return
	}
	var in struct {
		receiptInput
		Items []receiptInput
	}
	var err error
	if len(raw) > 0 && raw[0] == '[' {
		err = json.Unmarshal(raw, &in.Items)
	} else {
		err = json.Unmarshal(raw, &in)
		if in.Items == nil {
			in.Items = []receiptInput{in.receiptInput}
		}
	}
	if err != nil || len(in.Items) == 0 {
		reply(c, nil, badRequest("请检查水单和金额"))
		return
	}
	u := shared.CurrentUser(c)
	var out []json.RawMessage
	err = m.db(c).Transaction(func(tx *gorm.DB) error {
		ids := make([]string, 0, len(in.Items))
		for _, v := range in.Items {
			no := strings.TrimSpace(v.BankFlowNo)
			if _, err := time.Parse(time.DateOnly, v.TradeDate); err != nil || no == "" || strings.TrimSpace(v.PayerName) == "" || strings.TrimSpace(v.BankAccountName) == "" || v.TotalAmount <= 0 {
				return badRequest("请核对流水号、交易日期、户名和金额")
			}
			id := uuid.NewString()
			if err := tx.Table(poolTable).Create(map[string]any{"id": id, "bank_flow_no": no, "payer_name": v.PayerName, "bank_account_name": v.BankAccountName, "total_amount": v.TotalAmount, "trade_date": v.TradeDate, "summary": v.Summary, "imported_by": u.ID}).Error; err != nil {
				return err
			}
			ids = append(ids, id)
		}
		var err error
		out, err = m.poolRows(tx, u, tx.Table(poolTable+" b").Where("b.id IN ?", ids))
		return err
	})
	reply(c, out, err)
}

func prepareAllocations(lines []allocation, available money) (money, error) {
	if len(lines) == 0 {
		return 0, badRequest("请选择核销合同")
	}
	sort.Slice(lines, func(i, j int) bool { return lines[i].ContractID < lines[j].ContractID })
	var sum money
	for i, v := range lines {
		if v.ContractID == "" || i > 0 && lines[i-1].ContractID == v.ContractID {
			return 0, badRequest("请选择不同的合同")
		}
		if err := checkAmount(available, sum, v.Amount, "水单核销"); err != nil {
			return 0, err
		}
		sum += v.Amount
	}
	return sum, nil
}

func (m module) bankAllocate(c *gin.Context) {
	var in struct {
		Allocations    []allocation
		IdempotencyKey string
	}
	if !bind(c, &in) {
		return
	}
	id, u := c.Param("id"), shared.CurrentUser(c)
	f := m.flags(c.Request.Context())
	var out json.RawMessage
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		var pool struct{ TotalAmount, AllocatedAmount money }
		if err := tx.Table(poolTable).Where("id=?", id).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&pool).Error; err != nil {
			return err
		}
		// 水单在前，其后所有合同按 ID 顺序加锁，最后才开始写入核销。
		sum, err := prepareAllocations(in.Allocations, pool.TotalAmount)
		if err != nil {
			return err
		}
		for _, v := range in.Allocations {
			if _, err = m.lock(tx, u, v.ContractID, ""); err != nil {
				return err
			}
		}
		out, err = once(tx, u, id, "allocate", in.IdempotencyKey, in, func() (any, error) {
			if err := checkAmount(pool.TotalAmount, pool.AllocatedAmount, sum, "水单核销"); err != nil {
				return nil, err
			}
			for _, v := range in.Allocations {
				data, err := m.finance(tx, u, f, "收款核销", financeInput{ContractID: v.ContractID, Amount: v.Amount, Remark: v.Remark})
				if err != nil {
					return nil, err
				}
				if err = tx.Table("fin_receipt_verifications").Where("id=?", data["docNo"]).Update("bank_pool_id", id).Error; err != nil {
					return nil, err
				}
			}
			next := pool.AllocatedAmount + sum
			status := "partial"
			if next == pool.TotalAmount {
				status = "allocated"
			}
			if err := tx.Table(poolTable).Where("id=?", id).Updates(map[string]any{"allocated_amount": next, "status": status}).Error; err != nil {
				return nil, err
			}
			rows, err := m.poolRows(tx, u, tx.Table(poolTable+" b").Where("b.id=?", id))
			if err != nil {
				return nil, err
			}
			if len(rows) != 1 {
				return nil, gorm.ErrRecordNotFound
			}
			return rows[0], nil
		})
		return err
	})
	reply(c, out, err)
}
