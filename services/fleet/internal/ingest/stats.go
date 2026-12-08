// Package ingest receives robot messages from the MQTT broker.
package ingest

import (
	"sync"
	"time"
)

// Stats counts what has arrived. It's read by the HTTP handler and written by the MQTT
// callback goroutine, so every access goes through the mutex.
type Stats struct {
	mu            sync.Mutex
	robots        map[string]time.Time // robot id → last telemetry
	lastTelemetry time.Time
	window        int // messages since the last summary log line
}

func NewStats() *Stats {
	return &Stats{robots: make(map[string]time.Time)}
}

// Record notes one telemetry message. It reports whether this robot is new, so the caller
// can log the first message from each robot without logging every one.
func (s *Stats) Record(robotID string, at time.Time) (firstFromRobot bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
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

// TakeWindow returns the message count since the previous call and resets it.
func (s *Stats) TakeWindow() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := s.window
	s.window = 0
	return n
}
