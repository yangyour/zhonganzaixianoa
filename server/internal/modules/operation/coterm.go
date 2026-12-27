package operation

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/modules/commerce"
	"zhonganoa-server/internal/modules/workflow"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type cotermInput struct {
	CustomerID      string
	RenewalIDs      []string `binding:"min=2,max=200,unique,dive,required"`
	TargetAlignDate string
}
type cotermRow struct {
	ID, RenewalNo, CustomerID, CustomerName, OwnerID, OwnerName, DeptID, VendorBrand, SNCode, ServiceEnd string
	AnnualCents                                                                                          int64
}

const maxCents int64 = 999999999999999999

var errCoterm = errors.New("请选择同一客户的有效续费单，核对金额和拉齐日期")

// 先对整年和余数分开计算，避免以分计价的大额长单乘天数时溢出。
func prorate(annual int64, end, target string) (int64, int64, error) {
	a, e := time.Parse(time.DateOnly, end)
	b, f := time.Parse(time.DateOnly, target)
	days := (b.Unix() - a.Unix()) / 86400
	if e != nil || f != nil || days <= 0 || annual <= 0 || annual > maxCents || annual/365 > maxCents/days {
		return 0, 0, errCoterm
	}
	cents := annual/365*days + (annual%365*days+182)/365
	if cents <= 0 || cents > maxCents {
		return 0, 0, errCoterm
	}
	return days, cents, nil
}
func money(n int64) json.Number { return json.Number(fmt.Sprintf("%d.%02d", n/100, n%100)) }

func cotermLines(rows []cotermRow, in cotermInput) ([]gin.H, int64, int64, int64, error) {
	if len(rows) != len(in.RenewalIDs) || len(rows) < 2 {
		return nil, 0, 0, 0, gorm.ErrRecordNotFound
	}
	var total, annual, days int64
	lines := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		d, v, err := prorate(r.AnnualCents, r.ServiceEnd, in.TargetAlignDate)
		if err != nil || r.CustomerID == "" || r.CustomerID != rows[0].CustomerID || in.CustomerID != "" && r.CustomerID != in.CustomerID || total > maxCents-v || annual > maxCents-r.AnnualCents {
			return nil, 0, 0, 0, errCoterm
		}
		total += v
		annual += r.AnnualCents
		days += d
		lines = append(lines, gin.H{"renewalId": r.ID, "code": r.RenewalNo, "brand": r.VendorBrand, "title": r.VendorBrand + " 维保续费", "snCode": r.SNCode, "originalExpiryDate": r.ServiceEnd, "targetAlignDate": in.TargetAlignDate, "annualAmount": money(r.AnnualCents), "prorateDays": d, "prorateRatio": float64((d*10000+182)/365) / 10000, "proratedAmount": money(v)})
	}
	return lines, total, annual, (days + int64(len(rows))/2) / int64(len(rows)), nil
}

const openRenewal = "merged_into_id='' AND lost_reason='' AND stage NOT IN ('已签约','已弃续','已合并') AND progress<100"

func (s service) coterm(merge bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in cotermInput
		if c.ShouldBindJSON(&in) != nil {
			response.BadRequest(c, errCoterm.Error())
			return
		}
		u, ctx := shared.CurrentUser(c), c.Request.Context()
		if !s.showAmount(c) || merge && (!s.deps.Features.IsEnabled(ctx, "commerce.salesContract") || !s.deps.Perm.HasAction(ctx, u, "commerce.salesContract", "edit")) {
			response.Forbidden(c, "无权核算或创建续费合同")
			return
		}
		var data gin.H
		err := s.db(c).Transaction(func(tx *gorm.DB) error {
			var rows []cotermRow
			q := s.scoped(tx, u, "op_renewal_projects").Where("id IN ?", in.RenewalIDs).Where(openRenewal).Order("id")
			if merge {
				q = q.Clauses(clause.Locking{Strength: "UPDATE"})
			}
			if err := q.Select(`id,renewal_no,customer_id,customer_name,owner_id,owner_name,dept_id,vendor_brand,sn_code,service_end::text AS service_end,(estimated_amount*100)::bigint AS annual_cents`).Find(&rows).Error; err != nil {
				return err
			}
			lines, total, annual, avg, e := cotermLines(rows, in)
			if e != nil {
				return e
			}
			r := rows[0]
			var customer struct{ ID, Name, OwnerID string }
			if err := s.scoped(tx, u, "crm_customers").Select("id,name,owner_id").Where("id=?", r.CustomerID).Clauses(clause.Locking{Strength: "SHARE"}).Take(&customer).Error; err != nil {
				return err
			}
			for _, row := range rows {
				if row.OwnerID != customer.OwnerID || merge && row.OwnerID != u.ID {
					return errContractDenied
				}
			}
			data = gin.H{"customerId": customer.ID, "customerName": customer.Name, "lines": lines, "targetAlignDate": in.TargetAlignDate, "sourceCount": len(rows), "mergedTotalAmount": money(total), "annualTotalAmount": money(annual), "avgDays": avg}
			if !merge {
				return nil
			}
			id, cid := uuid.NewString(), uuid.NewString()
			no, e := commerce.NextNumber(tx, "renewal_contract", time.Now(), buildRenewalContractNo(id))
			if e != nil {
				return e
			}
			title := customer.Name + " 维保合并续约"
			if e = tx.Exec(`INSERT INTO com_sales_contracts(id,contract_no,title,project_id,customer_id,customer_name,owner_id,owner_name,dept_id,brand,contract_mode,fulfillment_mode,total_amount,fulfillment_node,progress_pct,status)
 VALUES (?,?,?,?,?,?,?,?,?,?,'自产','pure_service',?,'待审批',10,'待审批')`, cid, no, title, id, r.CustomerID, customer.Name, u.ID, r.OwnerName, r.DeptID, r.VendorBrand, money(total).String()).Error; e != nil {
				return e
			}
			raw, _ := json.Marshal(lines)
			ids, _ := json.Marshal(in.RenewalIDs)
			if e = tx.Exec(`INSERT INTO com_sales_contract_items(id,contract_id,product_name,quantity,unit_price)
 SELECT gen_random_uuid()::text,?,(item->>'title')||' '||(item->>'code'),1,(item->>'proratedAmount')::numeric FROM jsonb_array_elements(?::jsonb) item`, cid, string(raw)).Error; e != nil {
				return e
			}
			if e = tx.Exec(`INSERT INTO op_renewal_merge_records(id,customer_id,target_align_date,source_renewal_ids,prorated_lines_json,merged_total_amount,generated_contract_id,created_by) VALUES(?,?,?,?::jsonb,?::jsonb,?,?,?)`, id, r.CustomerID, in.TargetAlignDate, string(ids), string(raw), money(total).String(), cid, u.ID).Error; e != nil {
				return e
			}
			update := tx.Exec(`UPDATE op_renewal_projects SET merged_into_id=?,stage='已合并',progress=100,extra=?,updated_at=now() WHERE id IN ? AND `+openRenewal, id, "合并续约 "+no, in.RenewalIDs)
			if update.Error != nil {
				return update.Error
			}
			if update.RowsAffected != int64(len(rows)) {
				return errReplayConflict
			}
			_, e = workflow.StartInTx(tx, s.deps, u, workflow.StartRequest{TemplateCode: "wf_sales_contract", Title: title, RelatedBizType: "salesContract", RelatedBizID: cid, Amount: money(total)})
			data = gin.H{"mergeRecordId": id, "generatedContractId": cid, "generatedContractCode": no, "mergedTotalAmount": money(total), "targetAlignDate": in.TargetAlignDate, "sourceRenewalIds": in.RenewalIDs}
			return e
		})
		if errors.Is(err, errCoterm) {
			response.BadRequest(c, err.Error())
			return
		}
		if failed(c, err) {
			return
		}
		if merge {
			s.audit(c, "renewals.coterm", data["mergeRecordId"].(string), data)
		}
		response.OK(c, data)
	}
}

func validLostReason(v string) bool {
	switch v {
	case "预算削减", "客户更换品牌", "设备下线停用", "竞品低价中标", "客户主体变更":
		return true
	}
	return false
}
func (s service) markLost(c *gin.Context) {
	var in struct{ LostReason, Competitor, Remark string }
	if c.ShouldBindJSON(&in) != nil || !validLostReason(strings.TrimSpace(in.LostReason)) {
		response.BadRequest(c, "请选择弃续原因")
		return
	}
	reason := strings.TrimSpace(in.LostReason)
	id, now := c.Param("id"), time.Now()
	q := s.scoped(s.db(c), shared.CurrentUser(c), "op_renewal_projects").Where("id=?", id).Where(openRenewal).Updates(map[string]any{"stage": "已弃续", "lost_reason": reason, "updated_at": now, "extra": strings.TrimSpace("已弃续（" + reason + "） " + in.Competitor + " " + in.Remark)})
	if failed(c, q.Error) {
		return
	}
	if q.RowsAffected != 1 {
		response.NotFound(c, "未找到可弃续的记录")
		return
	}
	out := gin.H{"id": id, "status": "已弃续", "lostReason": reason, "archivedAt": now}
	s.audit(c, "renewals.lost", id, out)
	response.OK(c, out)
}
