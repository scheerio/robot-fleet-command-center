package fleet

import (
	"sync"
	"testing"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

func sample(id string, t int64) telemetry.Telemetry {
	return telemetry.Telemetry{RobotID: id, Model: "AMR", T: t, State: "IDLE"}
}

func TestStoreTracksChangesBetweenTakes(t *testing.T) {
	s := NewStore()
	now := time.UnixMilli(10_000)
	s.ApplyTelemetry(sample("AMR-02", 1000), now)
	s.ApplyTelemetry(sample("AMR-01", 1000), now)

	got := s.TakeChanges()
	if len(got) != 2 || got[0].Telemetry.RobotID != "AMR-01" {
		t.Fatalf("first take = %+v (want 2 robots sorted by id)", got)
	}
	if again := s.TakeChanges(); again != nil {
		t.Errorf("second take should be empty, got %d", len(again))
	}
	s.ApplyTelemetry(sample("AMR-02", 2000), now)
	if got := s.TakeChanges(); len(got) != 1 || got[0].Telemetry.RobotID != "AMR-02" {
		t.Errorf("after one update = %+v", got)
	}
	if snap := s.Snapshot(); len(snap) != 2 {
		t.Errorf("snapshot has %d robots, want 2", len(snap))
	}
}

func TestStoreIgnoresOlderSamples(t *testing.T) {
	s := NewStore()
	s.ApplyTelemetry(sample("AMR-01", 2000), time.Now())
	if s.ApplyTelemetry(sample("AMR-01", 1000), time.Now()) {
		t.Error("an older sample should be rejected")
	}
	if got := s.Snapshot()[0].Telemetry.T; got != 2000 {
		t.Errorf("kept t=%d, want 2000", got)
	}
}

func TestOnlineStatus(t *testing.T) {
	cases := []struct {
		name      string
		apply     func(s *Store)
		wantRobot bool
		wantOn    bool
		wantDelta int
	}{
		{"unknown robot's status is ignored", func(s *Store) { s.SetOnline("AMR-09", false) }, false, false, 0},
		{"telemetry means online", func(s *Store) { s.ApplyTelemetry(sample("AMR-01", 1), time.Now()) }, true, true, 1},
		{"last will marks offline", func(s *Store) {
			s.ApplyTelemetry(sample("AMR-01", 1), time.Now())
			s.TakeChanges()
			s.SetOnline("AMR-01", false)
		}, true, false, 1},
		{"repeated status is not a change", func(s *Store) {
			s.ApplyTelemetry(sample("AMR-01", 1), time.Now())
			s.TakeChanges()
			s.SetOnline("AMR-01", true)
		}, true, true, 0},
		{"telemetry after offline brings it back", func(s *Store) {
			s.ApplyTelemetry(sample("AMR-01", 1), time.Now())
			s.SetOnline("AMR-01", false)
			s.TakeChanges()
			s.ApplyTelemetry(sample("AMR-01", 2), time.Now())
		}, true, true, 1},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s := NewStore()
			c.apply(s)
			delta := s.TakeChanges()
			snap := s.Snapshot()
			if (len(snap) == 1) != c.wantRobot {
				t.Fatalf("robots = %d", len(snap))
			}
			if c.wantRobot && snap[0].Online != c.wantOn {
				t.Errorf("online = %v, want %v", snap[0].Online, c.wantOn)
			}
			if len(delta) != c.wantDelta {
				t.Errorf("delta = %d robots, want %d", len(delta), c.wantDelta)
			}
		})
	}
}

// Run with -race.
func TestStoreConcurrentUse(t *testing.T) {
	s := NewStore()
	var wg sync.WaitGroup
	for i := range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range 200 {
				s.ApplyTelemetry(sample(string(rune('A'+i)), int64(j)), time.Now())
				_ = s.Snapshot()
				_ = s.TakeChanges()
			}
		}()
	}
	wg.Wait()
	if n := len(s.Snapshot()); n != 10 {
		t.Errorf("robots = %d, want 10", n)
	}
}
