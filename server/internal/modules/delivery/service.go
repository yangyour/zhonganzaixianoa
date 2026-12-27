package delivery

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"

	"zhonganoa-server/internal/shared"
)

func ComputeDeliveryGrade(amount float64, isIronTriangle bool, thresholds ...gradeThresholds) string {
	limits := defaultRules().GradeThresholdsWan
	if len(thresholds) > 0 && thresholds[0].SS > thresholds[0].S && thresholds[0].S > thresholds[0].A && thresholds[0].A > 0 {
		limits = thresholds[0]
	}
	switch {
	case amount >= limits.SS*10000:
		return "SS"
	case amount >= limits.S*10000:
		return "S"
	case amount >= limits.A*10000 || isIronTriangle:
		return "A"
	default:
		return "标准"
	}
}

var stages = []string{"启动", "执行", "收尾", "复核", "推送", "评价", "完成"}
var gateBefore = map[string]string{"执行": "kcp1", "收尾": "kcp2", "复核": "kcp3", "完成": "kcp4"}

func normalizeOrderType(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "delivery", "projectdelivery":
		return "DELIVERY", true
	case "poc_test", "projecttest", "poc":
		return "POC_TEST", true
	default:
		return "", false
	}
}

// 按工作台的阶段定义必做项。校验时从模板取键，缺失的键按未完成处理。
var required = map[string]map[string][]string{
	"DELIVERY": {
		"启动": {"kickoffMeeting", "stakeholderNotified", "topoUploaded"},
		"执行": {"hldReviewed", "hardwareArrived", "envReady", "rackMounted", "configBaseline", "cutoverVerified", "clientTrained"},
		"收尾": {"outcomeSelfCheck", "completionReport", "supportHandover", "acceptanceSigned"},
	},
	"POC_TEST": {
		"启动": {"kickoffMeeting", "stakeholderNotified", "topoUploaded"},
		"执行": {"hardwareArrived", "envReady", "configBaseline", "cutoverVerified"},
		"收尾": {"outcomeSelfCheck", "completionReport", "acceptanceSigned"},
	},
}

type inputError string

func (e inputError) Error() string { return string(e) }

func newOrder(in OrderInput, u *shared.AuthUser) order { return defaultRules().newOrder(in, u) }

func (r deliveryRules) newOrder(in OrderInput, u *shared.AuthUser) order {
	if in.Collaborators == nil {
		in.Collaborators = []string{}
	}
	if in.HandoverSummary == nil {
		in.HandoverSummary = map[string]string{}
	}
	id := uuid.NewString()
	prefix := "XMJF"
	if in.OrderType == "POC_TEST" {
		prefix = "XMCS"
	}
	o := order{ID: id, OrderNo: prefix + "-" + time.Now().Format("20060102") + "-" + strings.ToUpper(id[:8]+id[9:13]),
		OrderInput: in, OwnerID: u.ID, DeptID: u.DeptID, GradeLevel: ComputeDeliveryGrade(in.ContractAmount, in.IsIronTriangle, r.GradeThresholdsWan),
		PMPStage: stages[0], Checklist: map[string]bool{}, KCPGates: map[string]bool{}}
	for _, stage := range stages[:3] {
		for _, key := range r.keys(in.OrderType, stage, false) {
			o.Checklist[key] = false
		}
	}
	for _, gate := range gateBefore {
		o.KCPGates[gate] = false
	}
	return o
}

func (o *order) nextStage(ironEnabled bool) (string, error) {
	return defaultRules().nextStage(o, ironEnabled)
}

func (rules deliveryRules) nextStage(o *order, ironEnabled bool) (string, error) {
	index := slices.Index(stages, o.PMPStage)
	if index < 0 || index+1 >= len(stages) || required[o.OrderType] == nil {
		return "", inputError("当前阶段无法推进")
	}
	for _, stage := range stages[:index+1] {
		for _, key := range rules.keys(o.OrderType, stage, true) {
			if !o.Checklist[key] {
				return "", inputError("请先完成" + stage + "阶段的必做项")
			}
		}
	}
	next := stages[index+1]
	priority := rules.needsKCP(o)
	if next == "推送" && o.OrderType == "DELIVERY" && o.ApprovalStatus != "APPROVED" && (rules.RequireReviewApprovalBeforePush || o.ApprovalStatus != "" && o.ApprovalStatus != "NOT_SUBMITTED") {
		return "", inputError("请先完成交付复核审批")
	}
	if gate := gateBefore[next]; o.OrderType == "DELIVERY" && gate != "" && ironEnabled && priority && !o.KCPGates[gate] {
		return "", inputError("请先通过 " + strings.ToUpper(gate) + " 评审")
	}
	if next == "收尾" {
		for _, r := range o.Risks {
			if !r.Resolved && (r.RiskLevel == "高风险" || r.RiskLevel == "阻塞风险") && strings.TrimSpace(r.MitigationPlan) == "" {
				return "", inputError("请先解除高风险或阻塞风险，或填写应对措施")
			}
		}
	}
	return next, nil
}

func (r Ratings) average() float64 {
	sum := r.Timeliness + r.Recommendation + r.ProblemSolving + r.Expertise + r.Attitude
	// 五个整数星级的均值最多一位小数，先求和再做浮点除法。
	return float64(sum) / 5
}

func scoped(db *gorm.DB, perm shared.PermissionEnforcer, u *shared.AuthUser) *gorm.DB {
	q := db.Model(&order{})
	if perm != nil {
		return perm.ApplyDataScope(q, u, shared.ScopeColumns{OwnerCol: "owner_id", DeptCol: "dept_id", SalesCol: "owner_id", PreSalesCol: "tech_lead_id", AfterSalesCol: "tech_lead_id", CollabArrayCol: "collaborators"})
	}
	if u.IsAdmin {
		return q
	}
	return q.Where("owner_id = ?", u.ID)
}

type monthlyStats struct {
	Month       string  `json:"month"`
	OrderType   string  `json:"orderType"`
	Total       int64   `json:"total"`
	Completed   int64   `json:"completed"`
	ActiveRisks int64   `json:"activeRisks"`
	ReviewCount int64   `json:"reviewCount"`
	AvgScore    float64 `json:"avgScore"`
}

// 先按单汇总风险，避免一单多风险导致重复计算评价。按开单月份分组。
func analytics(db, visible *gorm.DB) ([]monthlyStats, error) {
	rows := []monthlyStats{}
	err := db.Table("(?) AS o", visible.Select("id, created_at, order_type, pmp_stage")).
		Select(`to_char(o.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM') AS month, o.order_type,
 count(*) AS total, count(*) FILTER (WHERE o.pmp_stage='完成') AS completed,
 coalesce(sum(r.active),0) AS active_risks, count(v.id) AS review_count,
 coalesce(round(avg(v.avg_score),2),0) AS avg_score`).
		Joins("LEFT JOIN del_customer_reviews v ON v.order_id=o.id").
		Joins("LEFT JOIN (SELECT order_id, count(*) AS active FROM del_pmp_risk_logs WHERE NOT resolved GROUP BY order_id) r ON r.order_id=o.id").
		Group("month, o.order_type").Order("month DESC, o.order_type").Scan(&rows).Error
	return rows, err
}

const kickoffQueue = "zhonganoa.delivery.kickoff.email"

var errQueue = errors.New("启动会通知未确认入队")

func publishKickoff(ctx context.Context, conn *amqp.Connection, queue string, records []stakeholder) error {
	if conn == nil || conn.Config.Vhost != "/zhonganoa" || conn.IsClosed() || !strings.HasPrefix(queue, "zhonganoa.") || len(records) == 0 {
		return errQueue
	}
	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()
	if _, err = ch.QueueDeclare(queue, true, false, false, false, nil); err != nil {
		return err
	}
	if err = ch.Confirm(false); err != nil {
		return err
	}
	body, err := json.Marshal(map[string]any{"orderId": records[0].OrderID, "batchId": records[0].BatchID, "stakeholders": records})
	if err != nil {
		return err
	}
	returned := ch.NotifyReturn(make(chan amqp.Return, 1))
	confirm, err := ch.PublishWithDeferredConfirmWithContext(ctx, "", queue, true, false, amqp.Publishing{
		ContentType: "application/json", DeliveryMode: amqp.Persistent, MessageId: records[0].BatchID, Type: "delivery.kickoff", Body: body,
	})
	if err != nil {
		return err
	}
	if ok, err := confirm.WaitContext(ctx); err != nil || !ok {
		return errQueue
	}
	select {
	case <-returned:
		return errQueue
	default:
		return nil
	}
}
