package sales

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"zhonganoa-server/internal/response"
	"zhonganoa-server/internal/shared"
)

type weeklyItem struct {
	ProjectID           string      `json:"projectId"`
	ProjectCode         string      `json:"projectCode"`
	ProjectName         string      `json:"projectName"`
	CustomerName        string      `json:"customerName"`
	SalesOwner          string      `json:"salesOwner"`
	Brand               string      `json:"brand"`
	WinStatus           string      `json:"winStatus"`
	CurrentStage        string      `json:"currentStage"`
	PreviousStage       string      `json:"previousStage,omitempty"`
	ExpectedAmount      money       `json:"expectedAmount"`
	PreviousAmount      money       `json:"previousAmount"`
	AmountDelta         json.Number `json:"amountDelta,omitempty"`
	ExpectedSignDate    string      `json:"expectedSignDate"`
	PreviousSignDate    string      `json:"previousSignDate,omitempty"`
	SlipDays            int         `json:"slipDays,omitempty"`
	LossReason          string      `json:"lossReason,omitempty"`
	ClosedAfterSnapshot bool        `json:"-"`
	UpdatedAt           time.Time   `json:"updatedAt"`
}

func weekKey(t time.Time) string {
	y, w := t.In(businessZone).ISOWeek()
	return fmt.Sprintf("%04d-W%02d", y, w)
}

func validWeek(key string) bool {
	if len(key) != 8 || key[4:6] != "-W" {
		return false
	}
	y, ey := strconv.Atoi(key[:4])
	w, ew := strconv.Atoi(key[6:])
	_, last := time.Date(y, 12, 28, 0, 0, 0, 0, businessZone).ISOWeek()
	return ey == nil && ew == nil && y >= 1 && w >= 1 && w <= last && fmt.Sprintf("%04d-W%02d", y, w) == key
}

func weeklyChanges(rows []weeklyItem, unmask bool) map[string][]weeklyItem {
	lists := map[string][]weeklyItem{"newProjects": {}, "stageAdvanced": {}, "wonDeals": {}, "slippedSignDates": {}, "shrunkAmounts": {}, "lostDeals": {}}
	for _, item := range rows {
		if !unmask {
			item.ExpectedAmount, item.PreviousAmount = 0, 0
		}
		old, cur := normalizeStageParam(item.PreviousStage), normalizeStageParam(item.CurrentStage)
		if old == "lost" || old == "4-1" {
			continue
		}
		if old == "" && !item.ClosedAfterSnapshot {
			if cur != "4-1" && cur != "lost" {
				lists["newProjects"] = append(lists["newProjects"], item)
			}
			continue
		}
		if unmask && old != "" {
			diff := item.ExpectedAmount - item.PreviousAmount
			if diff < 0 {
				item.AmountDelta = json.Number("-" + (-diff).String())
			} else {
				item.AmountDelta = json.Number(diff.String())
			}
		}
		switch cur {
		case "4-1":
			lists["wonDeals"] = append(lists["wonDeals"], item)
			continue
		case "lost":
			lists["lostDeals"] = append(lists["lostDeals"], item)
			continue
		}
		prev, e1 := time.Parse(time.DateOnly, item.PreviousSignDate)
		next, e2 := time.Parse(time.DateOnly, item.ExpectedSignDate)
		if e1 == nil && e2 == nil && next.After(prev) {
			item.SlipDays = int(next.Sub(prev) / (24 * time.Hour))
			lists["slippedSignDates"] = append(lists["slippedSignDates"], item)
		}
		if item.ExpectedAmount < item.PreviousAmount {
			lists["shrunkAmounts"] = append(lists["shrunkAmounts"], item)
		}
		if idx := slices.Index(stages, old); idx >= 0 && slices.Index(stages, cur) > idx {
			lists["stageAdvanced"] = append(lists["stageAdvanced"], item)
		}
	}
	return lists
}

func (s service) weeklyDelta(c *gin.Context) {
	current := weekKey(time.Now())
	week := first(c.Query("compareWeek"), current)
	if !validWeek(week) || week > current {
		failed(c, invalid("请选择有效的对比周"))
		return
	}
	u := shared.CurrentUser(c)
	var rows []weeklyItem
	err := s.db(c).Transaction(func(tx *gorm.DB) error {
		// 一周只采集一次全量基线。查询按当前项目权限过滤，避免首个访问者的范围影响其他人。
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtext('zhonganoa:weekly:' || ?))", current).Error; err != nil {
			return err
		}
		if err := tx.Exec(`INSERT INTO sal_project_weekly_snapshots(snapshot_week,project_id,stage,win_status,expected_amount,expected_sign_date,owner_id)
      SELECT ?,id,stage,win_status,expected_amount,expected_sign_date,owner_id FROM sal_projects
      WHERE stage_active AND stage NOT IN ('4-1','lost')
      AND NOT EXISTS(SELECT 1 FROM sal_project_weekly_snapshots WHERE snapshot_week=?) ON CONFLICT DO NOTHING`, current, current).Error; err != nil {
			return err
		}
		if week != current {
			var exists bool
			if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM sal_project_weekly_snapshots WHERE snapshot_week=?)", week).Row().Scan(&exists); err != nil {
				return err
			}
			// 不将今天的商机伪装成过去某周的历史数据。
			if !exists {
				week = current
			}
		}
		visible := s.projects(tx, u).Select("sal_projects.*")
		return tx.Raw(`WITH baseline AS (SELECT * FROM sal_project_weekly_snapshots WHERE snapshot_week=?),
    captured AS (SELECT min(captured_at) AS at FROM baseline)
    SELECT p.id project_id,p.project_no project_code,p.name project_name,p.customer_name,p.owner_name sales_owner,
      coalesce(p.vendor_brands_json->>0,'') brand,p.win_status,p.stage current_stage,coalesce(b.stage,'') previous_stage,
      p.expected_amount,coalesce(b.expected_amount,0) previous_amount,coalesce(p.expected_sign_date::text,'') expected_sign_date,
      coalesce(b.expected_sign_date::text,'') previous_sign_date,coalesce(l.reason_code,'') loss_reason,p.updated_at,
      (p.stage IN ('4-1','lost') AND p.stage_entered_at>captured.at) closed_after_snapshot
      FROM (?) p CROSS JOIN captured LEFT JOIN baseline b ON b.project_id=p.id
      LEFT JOIN sal_project_closing_summaries l ON l.project_id=p.id
      WHERE (p.stage_active AND p.stage NOT IN ('4-1','lost')) OR b.project_id IS NOT NULL AND p.stage IN ('4-1','lost')
      OR (p.stage IN ('4-1','lost') AND p.stage_entered_at>captured.at) ORDER BY p.updated_at DESC,p.id`, week, visible).Scan(&rows).Error
	})
	if failed(c, err) {
		return
	}
	out := gin.H{"compareWeek": week}
	for k, v := range weeklyChanges(rows, s.deps.Perm.HasAction(c.Request.Context(), u, "field", "unmaskAmount")) {
		out[k] = v
	}
	response.OK(c, out)
}
