package ingest

import (
	"sync"
	"testing"
	"time"
)

func TestStatsCountsRobotsAndFirstMessages(t *testing.T) {
	s := NewStats()
	t0 := time.UnixMilli(1000)
	if !s.Record("AMR-01", t0, time.Time{}) {
		t.Error("first message from AMR-01 should be reported as first")
	}
	if s.Record("AMR-01", t0.Add(time.Second), time.Time{}) {
		t.Error("second message from AMR-01 should not be first")
	}
	s.Record("HUM-01", t0.Add(2*time.Second), time.Time{})

	snap := s.Snapshot()
	if snap.RobotsSeen != 2 || !snap.LastTelemetry.Equal(t0.Add(2*time.Second)) {
		t.Errorf("snapshot = %+v", snap)
	}
	if w := s.TakeWindow(); w.Messages != 3 {
		t.Errorf("window = %+v, want 3 messages", w)
	}
	if w := s.TakeWindow(); w.Messages != 0 {
		t.Errorf("window after reset = %+v, want 0", w)
	}
}

// Run with -race: concurrent writers and readers must not race.
func TestStatsIsSafeForConcurrentUse(t *testing.T) {
	s := NewStats()
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range 100 {
				s.Record(string(rune('A'+i)), time.UnixMilli(int64(j)), time.Time{})
				_ = s.Snapshot()
			}
		}()
	}
	wg.Wait()
	if got := s.Snapshot().RobotsSeen; got != 8 {
		t.Errorf("RobotsSeen = %d, want 8", got)
	}
}

func TestLatencyPercentiles(t *testing.T) {
	s := NewStats()
	base := time.UnixMilli(1_000_000)
	// 100 messages with latencies 1..100 ms.
	for i := 1; i <= 100; i++ {
		s.Record("AMR-01", base.Add(time.Duration(i)*time.Millisecond), base)
	}
	w := s.TakeWindow()
	if w.P50 != 51 || w.P95 != 96 {
		t.Errorf("p50=%v p95=%v, want 51 and 96", w.P50, w.P95)
	}
}
