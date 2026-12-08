package ingest

import (
	"sync"
	"testing"
	"time"
)

func TestStatsCountsRobotsAndFirstMessages(t *testing.T) {
	s := NewStats()
	t0 := time.UnixMilli(1000)
	if !s.Record("AMR-01", t0) {
		t.Error("first message from AMR-01 should be reported as first")
	}
	if s.Record("AMR-01", t0.Add(time.Second)) {
		t.Error("second message from AMR-01 should not be first")
	}
	s.Record("HUM-01", t0.Add(2*time.Second))

	snap := s.Snapshot()
	if snap.RobotsSeen != 2 || !snap.LastTelemetry.Equal(t0.Add(2*time.Second)) {
		t.Errorf("snapshot = %+v", snap)
	}
	if n := s.TakeWindow(); n != 3 {
		t.Errorf("window = %d, want 3", n)
	}
	if n := s.TakeWindow(); n != 0 {
		t.Errorf("window after reset = %d, want 0", n)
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
				s.Record(string(rune('A'+i)), time.UnixMilli(int64(j)))
				_ = s.Snapshot()
			}
		}()
	}
	wg.Wait()
	if got := s.Snapshot().RobotsSeen; got != 8 {
		t.Errorf("RobotsSeen = %d, want 8", got)
	}
}
