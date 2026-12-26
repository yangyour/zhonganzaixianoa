package analytics

import (
	"testing"
	"time"
)

func TestInferRegion(t *testing.T) {
	cases := []struct {
		in   []string
		want string
	}{
		{[]string{"华东大区", "杭州云堤信息技术有限公司"}, "华东大区"},
		{[]string{"北京北辰信安科技有限公司"}, "华北大区"},
		{[]string{"成都蜀云互联有限公司"}, "西南大区"},
		{[]string{"深圳市思乐数据技术有限公司"}, "华南大区"},
		{[]string{"上海市某集团"}, "华东大区"},
	}
	for _, tc := range cases {
		if got := inferRegion(tc.in...); got != tc.want {
			t.Fatalf("inferRegion(%v) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestComputeTimePacingPct(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, shanghai)
	end := time.Date(2027, 1, 1, 0, 0, 0, 0, shanghai)

	if got := computeTimePacingPct(start, end, time.Date(2025, 12, 31, 0, 0, 0, 0, shanghai)); got != 0 {
		t.Fatalf("before start = %v, want 0", got)
	}
	if got := computeTimePacingPct(start, end, time.Date(2027, 1, 2, 0, 0, 0, 0, shanghai)); got != 100 {
		t.Fatalf("after end = %v, want 100", got)
	}
	mid := time.Date(2026, 7, 2, 12, 0, 0, 0, shanghai)
	got := computeTimePacingPct(start, end, mid)
	if got < 49.5 || got > 50.5 {
		t.Fatalf("mid year = %v, want ~50", got)
	}
}

func TestCountChecklistDone(t *testing.T) {
	done, total := countChecklistDone(`{"completionReport":true,"acceptanceSigned":false,"supportHandover":true,"trainingDoc":false}`)
	if done != 2 || total != 4 {
		t.Fatalf("got %d/%d, want 2/4", done, total)
	}
	done2, total2 := countChecklistDone("")
	if done2 != 0 || total2 != 4 {
		t.Fatalf("empty got %d/%d, want 0/4", done2, total2)
	}
}

func TestShortCompanyTitle(t *testing.T) {
	if got := shortCompanyTitle("深圳市思乐数据技术有限公司"); got != "思乐数据" {
		t.Fatalf("got %q, want 思乐数据", got)
	}
	if got := shortCompanyTitle("中国平安保险（集团）股份有限公司"); got != "中国平安保险" {
		t.Fatalf("got %q, want 中国平安保险", got)
	}
}
