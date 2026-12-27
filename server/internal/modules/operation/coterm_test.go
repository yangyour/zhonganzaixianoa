package operation

import "testing"

func TestCotermCents(t *testing.T) {
	for _, v := range []struct {
		annual      int64
		end, target string
		days, cents int64
	}{
		{36500, "2026-12-31", "2027-01-01", 1, 100},
		{10000, "2024-02-28", "2024-03-01", 2, 55},
		{maxCents, "2025-01-01", "2026-01-01", 365, maxCents},
		{1, "2025-01-01", "2025-07-03", 183, 1},
	} {
		d, n, e := prorate(v.annual, v.end, v.target)
		if e != nil || d != v.days || n != v.cents {
			t.Fatalf("%+v: %d %d %v", v, d, n, e)
		}
	}
	for _, target := range []string{"bad", "2025-02-29", "2025-01-01", "2024-12-31", "2027-01-01"} {
		if _, _, e := prorate(maxCents, "2025-01-01", target); e == nil {
			t.Fatal(target)
		}
	}
}
func TestCotermCustomerAndRounding(t *testing.T) {
	rows := []cotermRow{{ID: "1", CustomerID: "a", ServiceEnd: "2025-01-01", AnnualCents: 10000}, {ID: "2", CustomerID: "a", ServiceEnd: "2025-01-01", AnnualCents: 10000}}
	in := cotermInput{RenewalIDs: []string{"1", "2"}, TargetAlignDate: "2025-01-02"}
	_, total, annual, avg, err := cotermLines(rows, in)
	if err != nil || total != 54 || annual != 20000 || avg != 1 || money(total) != "0.54" {
		t.Fatal(total, annual, avg, err)
	}
	rows[1].CustomerID = "b"
	if _, _, _, _, e := cotermLines(rows, in); e == nil {
		t.Fatal("mixed customers")
	}
	if _, _, _, _, e := cotermLines(rows[:1], in); e == nil {
		t.Fatal("missing row")
	}
	if !validLostReason("预算削减") || validLostReason("任意输入") {
		t.Fatal("lost reason")
	}
}
