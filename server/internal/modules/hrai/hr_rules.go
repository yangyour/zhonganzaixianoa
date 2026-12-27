package hrai

import (
	"math"

	"gorm.io/gorm"

	"zhonganoa-server/internal/modules/analytics"
)

type nineBox struct {
	CompHigh, CompMid             float64
	PerfHighGrades, PerfMidGrades []string
}
type hrRules struct {
	NineBoxCutoffs                             nineBox
	CertExpiryWarnDays, CertExpiryCriticalDays int
	CompetencyWeights                          []float64
}

func defaultHR() hrRules {
	return hrRules{nineBox{89, 78, []string{"S", "A"}, []string{"B+"}}, 120, 30, []float64{20, 20, 20, 20, 20}}
}
func loadHR(db *gorm.DB) (hrRules, error) {
	r := defaultHR()
	err := analytics.LoadBusinessRule(db, "hr", &r)
	var total float64
	for _, w := range r.CompetencyWeights {
		if w < 0 {
			total = -1
			break
		}
		total += w
	}
	if len(r.CompetencyWeights) != 5 || math.Abs(total-100) > 0.00001 {
		r.CompetencyWeights = defaultHR().CompetencyWeights
	}
	return r, err
}
func (r hrRules) composite(scores []float64) float64 {
	var total float64
	for i, v := range scores {
		total += v * r.CompetencyWeights[i]
	}
	return math.Round(total) / 100
}
