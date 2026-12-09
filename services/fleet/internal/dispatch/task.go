// Package dispatch holds the dispatcher's rules (SPEC §6) as pure functions: which robots may
// take a task, how long and how much battery it will cost, which robot gets which task, and
// who charges where. No I/O and no clock, so every rule is table-tested; the tasks package
// runs them against live state and persists the results.
package dispatch

import "github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"

// Task kinds, priorities and statuses (contracts/schemas/task.schema.json).
const (
	KindPick     = "PICK"      // humanoid picks items at a shelf, drops them at a pick station
	KindMoveTote = "MOVE_TOTE" // AMR takes a tote from a shelf to a pack station
	KindCharge   = "CHARGE"    // created by the dispatcher

	StatusQueued     = "queued"
	StatusAssigned   = "assigned" // command sent, waiting for the robot to accept
	StatusInProgress = "in_progress"
	StatusDone       = "done"
	StatusFailed     = "failed"
	StatusCancelled  = "cancelled"
)

// Task is one unit of work. The JSON form is what consoles see.
type Task struct {
	ID         string              `json:"id"`
	Kind       string              `json:"kind"`
	Priority   string              `json:"priority"` // P1 (urgent) .. P3
	Status     string              `json:"status"`
	Version    int                 `json:"version"`
	RobotID    *string             `json:"robot_id"`
	Pickup     *telemetry.Location `json:"pickup"`
	Dropoff    telemetry.Location  `json:"dropoff"`
	WorkS      float64             `json:"work_s"`
	EstimateS  *float64            `json:"estimate_s"`
	CreatedAt  int64               `json:"created_at"`
	AssignedAt *int64              `json:"assigned_at"`
	StartedAt  *int64              `json:"started_at"`
	FinishedAt *int64              `json:"finished_at"`
	CreatedBy  string              `json:"created_by"`
	Requeues   int                 `json:"requeues"`
	Reason     *string             `json:"reason"`

	// Server-side bookkeeping for the energy-per-task KPI.
	SOCStart  *float64 `json:"-"`
	EnergyPct *float64 `json:"-"`
}

// Active means a robot is (or should be) working on it: at most one per robot.
func (t *Task) Active() bool { return t.Status == StatusAssigned || t.Status == StatusInProgress }

// Finished means it will never change again.
func (t *Task) Finished() bool {
	return t.Status == StatusDone || t.Status == StatusFailed || t.Status == StatusCancelled
}

// Robot returns the assigned robot id, or "".
func (t *Task) Robot() string {
	if t.RobotID == nil {
		return ""
	}
	return *t.RobotID
}

// Queue order: P1 before P2 before P3; within a priority, tasks that went back to the queue
// (their robot faulted or went offline) go first, so a requeue doesn't send work to the back
// of the line; then oldest first.
func Before(a, b *Task) bool {
	if a.Priority != b.Priority {
		return a.Priority < b.Priority // "P1" < "P2" < "P3"
	}
	if (a.Requeues > 0) != (b.Requeues > 0) {
		return a.Requeues > 0
	}
	if a.CreatedAt != b.CreatedAt {
		return a.CreatedAt < b.CreatedAt
	}
	return a.ID < b.ID
}
