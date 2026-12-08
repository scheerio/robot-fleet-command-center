// Package ingest receives robot messages from the MQTT broker.
package ingest

import (
	"slices"
	"sync"
	"time"
)

// Stats counts what has arrived. It's read by the HTTP handler and written by the MQTT
// callback goroutine, so every access goes through the mutex.
type Stats struct {
	mu            sync.Mutex
	robots        map[string]time.Time // robot id → last telemetry
	lastTelemetry time.Time
	window        int       // messages since the last summary log line
	latencies     []float64 // ms from robot sample time to arrival, this window
}

func NewStats() *Stats {
	return &Stats{robots: make(map[string]time.Time)}
}

// Record notes one telemetry message. It reports whether this robot is new, so the caller
// can log the first message from each robot without logging every one.
//
// sampledAt is the robot's own timestamp; at minus sampledAt is the publish → server latency
// (meaningful when robot and server clocks agree, as they do on one machine).
func (s *Stats) Record(robotID string, at, sampledAt time.Time) (firstFromRobot bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !sampledAt.IsZero() {
		s.latencies = append(s.latencies, float64(at.Sub(sampledAt).Microseconds())/1000)
	}
	_, seen := s.robots[robotID]
	s.robots[robotID] = at
	s.lastTelemetry = at
	s.window++
	return !seen
}

// Snapshot is a consistent copy of the counters.
type Snapshot struct {
	RobotsSeen    int
	LastTelemetry time.Time // zero if nothing has arrived
}

func (s *Stats) Snapshot() Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	return Snapshot{RobotsSeen: len(s.robots), LastTelemetry: s.lastTelemetry}
}

// Window summarises the messages since the previous TakeWindow call.
type Window struct {
	Messages int
	P50, P95 float64 // ms; zero if no samples
}

// TakeWindow returns the summary since the previous call and resets it.
func (s *Stats) TakeWindow() Window {
	s.mu.Lock()
	defer s.mu.Unlock()
	w := Window{Messages: s.window}
	if n := len(s.latencies); n > 0 {
		slices.Sort(s.latencies)
		w.P50 = s.latencies[n*50/100]
		w.P95 = s.latencies[min(n-1, n*95/100)]
	}
	s.window = 0
	s.latencies = s.latencies[:0]
	return w
}
