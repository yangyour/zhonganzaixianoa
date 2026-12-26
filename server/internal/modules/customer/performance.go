package customer

import (
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/shared"
)

type periodValue struct {
	Output   float64 `json:"output"`
	Pipeline float64 `json:"pipeline"`
	Target   float64 `json:"target"`
}
type performance struct {
	Month   string                  `json:"month"`
	Periods map[string]*periodValue `json:"periods"`
}

func (p *performance) at(key string) *periodValue {
	if p.Periods[key] == nil {
		p.Periods[key] = &periodValue{}
	}
	return p.Periods[key]
}
func quarterKey(year, month int) string { return fmt.Sprintf("%04d-Q%d", year, 1+(month-1)/3) }
func (p *performance) add(month string, output, pipeline float64) {
	d, err := time.Parse("2006-01", month)
	if err != nil || d.Year() < mustYear(p.Month)-2 || d.Year() > mustYear(p.Month) {
		return
	}
	for _, key := range []string{month, month[:4], quarterKey(d.Year(), int(d.Month()))} {
		v := p.at(key)
		v.Output += output
		v.Pipeline += pipeline
	}
}
func mustYear(month string) int { year, _ := strconv.Atoi(month[:4]); return year }
func (p *performance) current(period string) *periodValue {
	switch period {
	case "month":
		return p.at(p.Month)
	case "quarter":
		m, _ := strconv.Atoi(p.Month[5:])
		return p.at(quarterKey(mustYear(p.Month), m))
	default:
		return p.at(p.Month[:4])
	}
}

func periodSummary(rows []customer, period string) summary {
	selected := make([]customer, len(rows))
	for i, row := range rows {
		if row.Performance != nil {
			v := row.Performance.current(period)
			row.AnnualTarget = number(v.Target)
			row.OutputY1 = number(v.Output)
		}
		selected[i] = row
	}
	return aggregate(selected)
}
func number(n float64) json.Number { return json.Number(strconv.FormatFloat(n, 'f', 2, 64)) }

func (h handler) business(tx *gorm.DB, u *shared.AuthUser, table string) *gorm.DB {
	cols := shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "owner_id", AfterSalesCol: "owner_id", CollabArrayCol: "collaborators"}
	switch table {
	case "sal_projects":
		cols.PreSalesCol, cols.AfterSalesCol = "pre_sales_owner_id", "delivery_owner_id"
	case "del_pmp_orders":
		cols.PreSalesCol, cols.AfterSalesCol = "tech_lead_id", "tech_lead_id"
	case "syn_expense_accounts", "syn_daily_reports":
		cols.CollabArrayCol = "owner_id"
	}
	return h.Perm.ApplyDataScope(tx.Table(table), u, cols)
}

const signed = "(sealed OR status IN ('已签约','已生效','履约中','已完成'))"
const contractDate = "(coalesce(sealed_at,created_at) AT TIME ZONE 'Asia/Shanghai')::date"

// Aggregate each source once for the visible customer IDs. Joining individual
// contracts to projects would multiply the output for multi-project customers.
func (h handler) performance(c *gin.Context, db *gorm.DB, rows []customer) error {
	if len(rows) == 0 || h.Perm == nil {
		return nil
	}
	u := shared.CurrentUser(c)
	now := time.Now().In(time.FixedZone("CST", 8*3600))
	ids := make([]string, len(rows))
	byID := make(map[string]*customer, len(rows))
	for i := range rows {
		r := &rows[i]
		ids[i] = r.ID
		byID[r.ID] = r
		r.Performance = &performance{Month: now.Format("2006-01"), Periods: map[string]*periodValue{}}
		r.Performance.at(strconv.Itoa(now.Year())).Target, _ = r.AnnualTarget.Float64()
	}
	if h.enabled(c, "commerce.salesContract") {
		var results []struct {
			CustomerID, Month string
			Count             int
			Output            float64
		}
		q := h.business(db, u, "com_sales_contracts").Where("customer_id IN ?", ids)
		if err := q.Select(`customer_id,to_char(` + contractDate + `,'YYYY-MM') AS month, count(*) AS count,
 sum(CASE WHEN ` + signed + ` THEN total_amount ELSE 0 END) AS output`).Group("customer_id,month").Scan(&results).Error; err != nil {
			return err
		}
		for _, x := range results {
			r := byID[x.CustomerID]
			r.CoopCount += x.Count
			r.Performance.add(x.Month, x.Output, 0)
		}
	}
	if h.enabled(c, "sales.projects") && h.allowed(c, "sales.projects", "view") {
		var results []struct {
			CustomerID, OwnerID, Month string
			Active, Won, Lost          int
			Pipeline                   float64
		}
		q := h.business(db, u, "sal_projects").Where("customer_id IN ?", ids)
		if err := q.Select(`customer_id,owner_id,coalesce(to_char(expected_sign_date,'YYYY-MM'),'') AS month,
 count(*) FILTER(WHERE stage_active AND stage NOT IN ('4-1','lost')) AS active,
 count(*) FILTER(WHERE stage='4-1') AS won,count(*) FILTER(WHERE stage='lost') AS lost,
 sum(CASE WHEN stage_active AND stage NOT IN ('4-1','lost') THEN expected_amount ELSE 0 END) AS pipeline`).Group("customer_id,owner_id,month").Scan(&results).Error; err != nil {
			return err
		}
		for _, x := range results {
			r := byID[x.CustomerID]
			r.ProjectCount += x.Active
			r.WonCount += x.Won
			r.LostCount += x.Lost
			if r.OwnerID == x.OwnerID {
				r.TransferableCount += x.Active
			}
			r.Performance.add(x.Month, 0, x.Pipeline)
		}
	}
	if h.enabled(c, "operation.renewal") && h.allowed(c, "operation.renewal", "view") {
		var counts []struct {
			CustomerID string
			Count      int
		}
		if err := h.business(db, u, "op_renewal_projects").Select("customer_id,count(*) AS count").Where("customer_id IN ?", ids).Group("customer_id").Scan(&counts).Error; err != nil {
			return err
		}
		for _, x := range counts {
			byID[x.CustomerID].RenewalCount = x.Count
		}
	}
	if h.enabled(c, "target.management") {
		var targets []struct {
			CustomerID       string
			Year             int
			AnnualTarget     float64
			QuarterTargetWan *float64
		}
		if err := db.Table("tgt_ka_client_targets").Where("customer_id IN ? AND year BETWEEN ? AND ?", ids, now.Year()-2, now.Year()).Find(&targets).Error; err != nil {
			return err
		}
		explicit := make(map[string]bool)
		for _, t := range targets {
			p := byID[t.CustomerID].Performance
			if t.Year != now.Year() {
				p.at(strconv.Itoa(t.Year)).Target = t.AnnualTarget
			}
			if t.Year == now.Year() && t.QuarterTargetWan != nil {
				explicit[t.CustomerID] = true
				p.current("quarter").Target = *t.QuarterTargetWan * 10000
			}
		}
		var ratios []struct{ Year, Q1, Q2, Q3, Q4 int }
		if err := db.Table("tgt_quarter_ratios").Where("year BETWEEN ? AND ?", now.Year()-2, now.Year()).Find(&ratios).Error; err != nil {
			return err
		}
		for _, r := range rows {
			p := r.Performance
			for _, ratio := range ratios {
				yearly := p.at(strconv.Itoa(ratio.Year)).Target
				for i, weight := range []int{ratio.Q1, ratio.Q2, ratio.Q3, ratio.Q4} {
					q := p.at(quarterKey(ratio.Year, 1+3*i))
					if !explicit[r.ID] || q != p.current("quarter") {
						q.Target = yearly * float64(weight) / 100
					}
				}
			}
			// Same month allocation as the target module, using the configured quarter.
			for m := now.AddDate(0, 0, 1-now.Day()); m.Year() >= now.Year()-1; m = m.AddDate(0, -1, 0) {
				q := p.Periods[quarterKey(m.Year(), int(m.Month()))]
				if q != nil && q.Target > 0 {
					p.at(m.Format("2006-01")).Target = q.Target / 3
				}
			}
		}
	}
	for _, r := range byID {
		p := r.Performance
		r.OutputY1 = number(p.current("year").Output)
		r.OutputY2 = number(p.at(strconv.Itoa(now.Year() - 1)).Output)
		r.OutputY3 = number(p.at(strconv.Itoa(now.Year() - 2)).Output)
	}
	return nil
}
