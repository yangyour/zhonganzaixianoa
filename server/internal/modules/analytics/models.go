package analytics

import (
	"math"
	"time"

	"zhonganoa-server/internal/shared"
)

type module struct{ deps *shared.Deps }

var shanghai = time.FixedZone("CST", 8*3600)

type ratios struct {
	Year int `json:"year"`
	Q1   int `json:"q1"`
	Q2   int `json:"q2"`
	Q3   int `json:"q3"`
	Q4   int `json:"q4"`
}

func (r ratios) valid() bool {
	for _, q := range []int{r.Q1, r.Q2, r.Q3, r.Q4} {
		if q < 0 || q > 100 {
			return false
		}
	}
	return r.Q1+r.Q2+r.Q3+r.Q4 == 100
}

type productLine struct {
	TargetID    string  `json:"-"`
	Brand       string  `json:"brand"`
	TargetWan   float64 `json:"targetWan"`
	IsStrategic bool    `json:"isStrategic"`
}

type salesTarget struct {
	ID                 string        `json:"id"`
	Year               int           `json:"year"`
	OwnerID            string        `json:"ownerId"`
	Owner              string        `json:"owner" gorm:"->"`
	Dept               string        `json:"dept" gorm:"->"`
	ProductTargetWan   float64       `json:"productTargetWan"`
	RenewTargetWan     float64       `json:"renewTargetWan"`
	StrategicTargetWan float64       `json:"strategicTargetWan"`
	BrandTargets       []productLine `json:"brandTargets" gorm:"-"`
}

type progress struct {
	TotalTargetWan  float64 `json:"totalTargetWan"`
	SignedWan       float64 `json:"signedWan"`
	GapWan          float64 `json:"gapWan"`
	MustWinWan      float64 `json:"mustWinWan"`
	PipelineWan     float64 `json:"pipelineWan"`
	MustWinCoverage float64 `json:"mustWinCoverage"`
	IsCoverageAlert bool    `json:"isCoverageAlert"`
	AchievePct      float64 `json:"achievePct"`
}

func divide(n, d float64) float64 {
	if d <= 0 {
		return 0
	}
	return n / d
}

func roundWan(a float64) float64 { return math.Round(a*1e6) / 1e6 }
func (p *progress) calculate() {
	p.TotalTargetWan = roundWan(p.TotalTargetWan)
	p.SignedWan = roundWan(p.SignedWan)
	p.MustWinWan = roundWan(p.MustWinWan)
	p.PipelineWan = roundWan(p.PipelineWan)
	p.GapWan = roundWan(math.Max(0, p.TotalTargetWan-p.SignedWan))
	// 用分计算临界倍数，避免 0.3 / 0.2 被误判成低于 1.5。
	p.MustWinCoverage = divide(math.Round(p.MustWinWan*1e6), math.Round(p.GapWan*1e6))
	p.IsCoverageAlert = p.GapWan > 0 && p.MustWinCoverage < 1.5
	p.AchievePct = divide(p.SignedWan, p.TotalTargetWan) * 100
}

type kaClient struct {
	PipelineWan         float64  `json:"pipelineWan"`
	MustWinWan          float64  `json:"mustWinWan"`
	IronProjectCount    int      `json:"ironProjectCount"`
	ActiveDeliveryCount int      `json:"activeDeliveryCount"`
	PreSalesOwner       string   `json:"preSalesOwner"`
	AfterSalesOwner     string   `json:"afterSalesOwner"`
	CustomerID          string   `json:"customerId"`
	CustomerName        string   `json:"customerName"`
	OwnerID             string   `json:"ownerId"`
	OwnerName           string   `json:"ownerName,omitempty"`
	Industry            string   `json:"industry,omitempty"`
	Tier                string   `json:"tier,omitempty"`
	IsIronTriangle      bool     `json:"isIronTriangle,omitempty"`
	Year                int      `json:"year"`
	QuarterTargetWan    *float64 `json:"quarterTargetWan,omitempty"`
	AnnualTarget        float64  `json:"annualTarget"`
	OutputAmount        float64  `json:"outputAmount"`
	AchievePct          float64  `json:"achievePct"`
}

type metric struct {
	Category            string   `json:"category"`
	DefaultWeight       *int     `json:"defaultWeight,omitempty"`
	DefaultBaseline     *float64 `json:"defaultBaseline,omitempty"`
	DefaultTarget       *float64 `json:"defaultTarget,omitempty"`
	DefaultCapped       *bool    `json:"defaultCapped,omitempty"`
	BehaviorSourceLabel string   `json:"behaviorSourceLabel"`
	BehaviorSourceTable string   `json:"behaviorSourceTable"`
	Description         string   `json:"desc"`
	Code                string   `json:"code"`
	Name                string   `json:"name"`
	Unit                string   `json:"unit"`
	Builtin             bool     `json:"builtin"`
}

type item struct {
	Baseline   *float64 `json:"baseline,omitempty"`
	TemplateID string   `json:"-"`
	MetricCode string   `json:"metricCode"`
	Weight     int      `json:"weight"`
	Target     float64  `json:"target"`
	Capped     bool     `json:"capped"`
}

type template struct {
	UpdatedAt  time.Time `json:"updatedAt"`
	ID         string    `json:"id"`
	Name       string    `json:"name"`
	TargetRole string    `json:"targetRole"`
	Cycle      string    `json:"cycle"`
	CreatedBy  string    `json:"createdBy"`
	Items      []item    `json:"items" gorm:"-"`
}

func validItems(items []item) bool {
	sum := 0
	seen := map[string]bool{}
	for _, i := range items {
		if (i.Baseline != nil && *i.Baseline < 0) || i.Weight <= 0 || i.Weight > 100 || i.Target <= 0 || i.MetricCode == "" || seen[i.MetricCode] {
			return false
		}
		seen[i.MetricCode] = true
		sum += i.Weight
	}
	return sum == 100
}

type evidence struct {
	ID          string  `json:"id"`
	Source      string  `json:"source"`
	Title       string  `json:"title"`
	Date        string  `json:"date"`
	Value       float64 `json:"value"`
	Denominator float64 `json:"denominator,omitempty"`
	MetricValue string  `json:"metricValue,omitempty"`
}

type evaluation struct {
	ID                string     `json:"id"`
	UserID            string     `json:"userId"`
	UserName          string     `json:"userName,omitempty" gorm:"->"`
	TemplateID        string     `json:"templateId"`
	MetricCode        string     `json:"metricCode"`
	PeriodStart       string     `json:"periodStart"`
	PeriodEnd         string     `json:"periodEnd"`
	SystemActualValue float64    `json:"systemActualValue"`
	Snapshot          string     `json:"-" gorm:"column:evidence_records"`
	CalibratedScore   *float64   `json:"calibratedScore"`
	CalibrationReason *string    `json:"calibrationReason"`
	Target            float64    `json:"target" gorm:"->"`
	Baseline          *float64   `json:"baseline,omitempty" gorm:"->"`
	Weight            int        `json:"weight" gorm:"->"`
	Capped            bool       `json:"capped" gorm:"->"`
	ActualValue       float64    `json:"actualValue" gorm:"-"`
	Score             float64    `json:"score" gorm:"-"`
	EvidenceRecords   []evidence `json:"evidenceRecords,omitempty" gorm:"-"`
}
