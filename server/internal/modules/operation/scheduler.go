package operation

import (
	"context"
	"errors"
	"log"
	"time"

	"zhonganoa-server/internal/shared"
)

var chinaTime = time.FixedZone("CST", 8*60*60)

func nextRenewalScan(now time.Time) time.Time {
	now = now.In(chinaTime)
	next := time.Date(now.Year(), now.Month(), now.Day(), 2, 0, 0, 0, chinaTime)
	if !next.After(now) {
		next = next.AddDate(0, 0, 1)
	}
	return next
}

// RunRenewalSchedule shares the manual scan's Redis lock and database uniqueness constraint.
// An application restart must not itself trigger a business operation.
func RunRenewalSchedule(ctx context.Context, deps *shared.Deps) {
	for {
		timer := time.NewTimer(time.Until(nextRenewalScan(time.Now())))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
			job, cancel := context.WithTimeout(ctx, 4*time.Minute)
			n, err := GenerateRenewals(job, deps)
			cancel()
			if err != nil && !errors.Is(err, errBusy) {
				log.Printf("renewal scan failed (%T)", err)
			} else if n > 0 {
				log.Printf("renewal scan created=%d", n)
			}
		}
	}
}
