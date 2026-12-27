package commerce

import (
	"encoding/json"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

const milestoneTable = "com_contract_payment_milestones"
const chinaToday = "(now() AT TIME ZONE 'Asia/Shanghai')::date"

type planItem struct {
	SeqNo, GraceDays        int
	StageName, TriggerEvent string
	RatioPct                float64
	PlannedAmount           money
}

func validEvent(event string) bool {
	switch event {
	case "on_sign", "on_full_outbound", "on_pmp_initial", "on_pmp_final", "on_warranty_end":
		return true
	}
	return false
}

func validatePlan(items []planItem, total money) error {
	ratios := 0
	for i, p := range items {
		if p.SeqNo != i+1 || strings.TrimSpace(p.StageName) == "" || !validEvent(p.TriggerEvent) || p.GraceDays < 0 || p.GraceDays > 36500 || p.RatioPct <= 0 || p.RatioPct > 100 || p.PlannedAmount <= 0 || p.PlannedAmount > total {
			return badRequest("请核对期次、比例和收款金额")
		}
		r := p.RatioPct * 10000
		if math.Abs(r-math.Round(r)) > 1e-6 {
			return badRequest("比例最多保留四位小数")
		}
		ratios += int(math.Round(r))
		total -= p.PlannedAmount
	}
	if total != 0 || ratios != 1000000 {
		return badRequest("各期金额合计须等于合同总额，比例合计须为 100%")
	}
	return nil
}

// 先锁合同，再按期次分摊累计实收。预付款可以先结清尚未到期的期次。
func reconcileMilestones(tx *gorm.DB, id string, received money) error {
	if ok, err := exists(tx, milestoneTable); err != nil || !ok {
		return err
	}
	if err := tx.Exec(`WITH amounts AS (
 SELECT id,least(planned_amount,greatest(0,?::numeric-coalesce(sum(planned_amount) OVER
 (ORDER BY seq_no ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0))) AS paid
 FROM com_contract_payment_milestones WHERE contract_id=?)
 UPDATE com_contract_payment_milestones m SET verified_amount=a.paid, updated_at=now(),
 status=CASE WHEN a.paid=m.planned_amount THEN 'settled' WHEN m.triggered_at IS NULL THEN 'pending_trigger'
 WHEN m.due_date<`+chinaToday+` THEN 'overdue' ELSE 'triggered_due' END FROM amounts a WHERE a.id=m.id`, received, id).Error; err != nil {
		return err
	}
	return syncDueDate(tx, id)
}

func syncDueDate(tx *gorm.DB, id string) error {
	return tx.Exec(`UPDATE com_sales_contracts c SET due_date=(SELECT min(due_date) FROM com_contract_payment_milestones
 WHERE contract_id=c.id AND verified_amount<planned_amount) WHERE c.id=? AND EXISTS
 (SELECT 1 FROM com_contract_payment_milestones WHERE contract_id=c.id)`, id).Error
}

// UnlockMilestonesByEvent 在调用方事务中解锁匹配的所有期次。重发事件不延长账期。
func UnlockMilestonesByEvent(tx *gorm.DB, contractID, triggerEvent string) error {
	if !validEvent(triggerEvent) {
		return badRequest("未知收款事件")
	}
	if ok, err := exists(tx, milestoneTable); err != nil || !ok {
		return err
	}
	return unlock(tx, contractID, triggerEvent, 0, time.Now())
}

func unlock(tx *gorm.DB, id, event string, seq int, at time.Time) error {
	var key string
	if err := tx.Raw("SELECT id FROM com_sales_contracts WHERE id=? FOR UPDATE", id).Row().Scan(&key); err != nil {
		return err
	}
	q := tx.Table(milestoneTable).Where("contract_id=? AND triggered_at IS NULL", id)
	if seq != 0 {
		q = q.Where("seq_no=?", seq)
	} else {
		q = q.Where("trigger_event=?", event)
	}
	r := q.Updates(map[string]any{"triggered_at": at, "due_date": gorm.Expr("?::date + grace_days", at.In(beijing).Format(time.DateOnly)), "updated_at": time.Now(), "status": gorm.Expr("CASE WHEN verified_amount=planned_amount THEN 'settled' ELSE 'triggered_due' END")})
	if r.Error != nil || r.RowsAffected == 0 {
		return r.Error
	}
	return syncDueDate(tx, id)
}

func readPlan(tx *gorm.DB, id string, seq int) ([]json.RawMessage, error) {
	q := tx.Table(milestoneTable).Where("contract_id=?", id)
	if seq > 0 {
		q = q.Where("seq_no=?", seq)
	}
	return records(q.Order("seq_no"), `jsonb_build_object('id',id,'contractId',contract_id,'seqNo',seq_no,'stageName',stage_name,
 'ratioPct',ratio_pct,'plannedAmount',planned_amount,'triggerEvent',trigger_event,'graceDays',grace_days,
 'triggeredAt',triggered_at,'dueDate',due_date,'verifiedAmount',verified_amount,'updatedAt',updated_at,
 'status',CASE WHEN verified_amount<planned_amount AND due_date<`+chinaToday+` THEN 'overdue' ELSE status END)`)
}
func (m module) getMilestones(c *gin.Context) {
	id := c.Param("id")
	var s contract
	if err := m.scoped(m.db(c), shared.CurrentUser(c)).Select("c.id").Where("c.id=?", id).Take(&s).Error; err != nil {
		reply(c, nil, err)
		return
	}
	rows, err := readPlan(m.db(c), id, 0)
	reply(c, rows, err)
}
func (m module) putMilestones(c *gin.Context) {
	var in struct{ Items []planItem }
	if !bind(c, &in) {
		return
	}
	id := c.Param("id")
	var out []json.RawMessage
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		s, err := m.lock(tx, shared.CurrentUser(c), id, "")
		if err != nil {
			return err
		}
		if err = validatePlan(in.Items, s.TotalAmount); err != nil {
			return err
		}
		var frozen int64
		if err = tx.Table(milestoneTable).Where("contract_id=? AND (triggered_at IS NOT NULL OR verified_amount>0)", id).Count(&frozen).Error; err != nil {
			return err
		}
		if frozen > 0 {
			return badRequest("已触发或已收款的计划不能覆盖")
		}
		if err = tx.Exec("DELETE FROM com_contract_payment_milestones WHERE contract_id=?", id).Error; err != nil {
			return err
		}
		for _, p := range in.Items {
			if err = tx.Table(milestoneTable).Create(map[string]any{"id": uuid.NewString(), "contract_id": id, "seq_no": p.SeqNo, "stage_name": strings.TrimSpace(p.StageName), "ratio_pct": p.RatioPct, "planned_amount": p.PlannedAmount, "trigger_event": p.TriggerEvent, "grace_days": p.GraceDays}).Error; err != nil {
				return err
			}
		}
		if s.Sealed && s.SealedAt != nil {
			if err = unlock(tx, id, "on_sign", 0, *s.SealedAt); err != nil {
				return err
			}
		}
		// 允许在交付后首次补录计划，使用实际业务日期，不从补录日重新起算。
		var shipped *time.Time
		if err = tx.Raw(`SELECT max(o.created_at) FROM com_outbound_orders o WHERE o.contract_id=?
    AND NOT EXISTS(SELECT 1 FROM com_sales_contract_items l WHERE l.contract_id=o.contract_id AND l.delivered_qty<l.quantity)`, id).Row().Scan(&shipped); err != nil {
			return err
		}
		mode, err := saleMode(tx, id)
		if err != nil {
			return err
		}
		if mode == "software_license" {
			shipped = s.DeliveredAt
		}
		if shipped != nil {
			if err = unlock(tx, id, "on_full_outbound", 0, *shipped); err != nil {
				return err
			}
		}
		if s.DeliveredAt != nil && mode != "software_license" {
			if err = unlock(tx, id, "on_pmp_final", 0, *s.DeliveredAt); err != nil {
				return err
			}
		}
		if err = reconcileMilestones(tx, id, s.ReceivedAmount); err != nil {
			return err
		}
		out, err = readPlan(tx, id, 0)
		return err
	})
	reply(c, out, err)
}

func (m module) triggerMilestone(c *gin.Context) {
	id := c.Param("id")
	seq, e := strconv.Atoi(c.Param("seq"))
	if e != nil || seq <= 0 {
		reply(c, nil, badRequest("请检查收款期次"))
		return
	}
	var out json.RawMessage
	err := m.db(c).Transaction(func(tx *gorm.DB) error {
		s, err := m.lock(tx, shared.CurrentUser(c), id, "")
		if err != nil {
			return err
		}
		if err = checkSaleApproval(tx, s); err != nil {
			return err
		}
		if m.flags(c.Request.Context()).delivery {
			var event string
			if err = tx.Table(milestoneTable).Select("trigger_event").Where("contract_id=? AND seq_no=?", id, seq).Limit(1).Scan(&event).Error; err != nil {
				return err
			}
			if event == "on_pmp_initial" || event == "on_pmp_final" {
				return badRequest("请在交付流程中完成验收")
			}
		}
		if err = unlock(tx, id, "", seq, time.Now()); err != nil {
			return err
		}
		rows, err := readPlan(tx, id, seq)
		if err != nil {
			return err
		}
		if len(rows) == 0 {
			return gorm.ErrRecordNotFound
		}
		out = rows[0]
		return nil
	})
	reply(c, out, err)
}
