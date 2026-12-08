// Package fleet holds the live state of every robot: the server's single source of truth.
//
// Reads (WebSocket snapshots, the API) and writes (MQTT callbacks) happen on different
// goroutines, so the store guards its maps with one mutex and only ever hands out copies.
package fleet

import (
	"sort"
	"sync"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// Robot is what the console sees for one robot (contracts/schemas/ws.schema.json#/$defs/robot).
type Robot struct {
	Telemetry  telemetry.Telemetry `json:"telemetry"`
	Online     bool                `json:"online"`
	ReceivedAt int64               `json:"received_at"`
}

type Store struct {
	mu     sync.Mutex
	robots map[string]*Robot
	// dirty collects robots that changed since the last TakeChanges, so the hub can send
	// small deltas instead of the whole fleet every time.
	dirty map[string]struct{}
}

func NewStore() *Store {
	return &Store{robots: make(map[string]*Robot), dirty: make(map[string]struct{})}
}

// ApplyTelemetry records a sample. It returns false (and changes nothing) for a sample that
// is older than the one we already have, e.g. a late duplicate.
func (s *Store) ApplyTelemetry(t telemetry.Telemetry, receivedAt time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.robots[t.RobotID]
	if ok && t.T < r.Telemetry.T {
		return false
	}
	if !ok {
		r = &Robot{}
		s.robots[t.RobotID] = r
	}
	r.Telemetry = t
	r.Online = true // telemetry only comes from connected robots
	r.ReceivedAt = receivedAt.UnixMilli()
	s.dirty[t.RobotID] = struct{}{}
	return true
}

// SetOnline applies a robot's retained status message (or its Last Will). Robots we've never
// had telemetry from are ignored: without a pose there's nothing to show.
func (s *Store) SetOnline(robotID string, online bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.robots[robotID]
	if !ok || r.Online == online {
		return
	}
	r.Online = online
	s.dirty[robotID] = struct{}{}
}

// Snapshot returns every robot, sorted by id.
func (s *Store) Snapshot() []Robot {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Robot, 0, len(s.robots))
	for _, r := range s.robots {
		out = append(out, *r)
	}
	sortByID(out)
	return out
}

// TakeChanges returns the robots that changed since the last call and clears the list.
func (s *Store) TakeChanges() []Robot {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.dirty) == 0 {
		return nil
	}
	out := make([]Robot, 0, len(s.dirty))
	for id := range s.dirty {
		out = append(out, *s.robots[id])
	}
	clear(s.dirty)
	sortByID(out)
	return out
}

func sortByID(rs []Robot) {
	sort.Slice(rs, func(i, j int) bool { return rs[i].Telemetry.RobotID < rs[j].Telemetry.RobotID })
}
