package tasks

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
)

var (
	// ErrConflict: the task changed since the writer read it (its version moved on).
	ErrConflict = errors.New("task was changed by someone else")
	// ErrRobotBusy: the robot already has an active task (the unique index said no).
	ErrRobotBusy = errors.New("robot already has an active task")
)

// Repo stores tasks. Update is conditional: it only applies if the stored version is still
// prevVersion, which is how two writers racing for the same task can't both win.
type Repo interface {
	Insert(ctx context.Context, t *dispatch.Task) error
	Update(ctx context.Context, t *dispatch.Task, prevVersion int) error
	// Load returns open tasks, plus tasks finished since the given time.
	Load(ctx context.Context, finishedSince time.Time) ([]*dispatch.Task, error)
	// NextIDs returns the highest task and command numbers used so far.
	NextIDs(ctx context.Context) (task, command int, err error)
}

// MemRepo is an in-memory Repo with the same rules as the database (version check, one
// active task per robot). Unit tests use it; the server uses PGRepo.
type MemRepo struct {
	mu    sync.Mutex
	tasks map[string]dispatch.Task
	// Fail, if set, is returned by every write (to test a database outage).
	Fail error
}

func NewMemRepo() *MemRepo { return &MemRepo{tasks: map[string]dispatch.Task{}} }

func (r *MemRepo) Insert(_ context.Context, t *dispatch.Task) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.Fail != nil {
		return r.Fail
	}
	if _, ok := r.tasks[t.ID]; ok {
		return fmt.Errorf("task %s exists", t.ID)
	}
	if err := r.oneActive(t); err != nil {
		return err
	}
	r.tasks[t.ID] = *t
	return nil
}

func (r *MemRepo) Update(_ context.Context, t *dispatch.Task, prevVersion int) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.Fail != nil {
		return r.Fail
	}
	cur, ok := r.tasks[t.ID]
	if !ok || cur.Version != prevVersion {
		return ErrConflict
	}
	if err := r.oneActive(t); err != nil {
		return err
	}
	r.tasks[t.ID] = *t
	return nil
}

func (r *MemRepo) oneActive(t *dispatch.Task) error {
	if !t.Active() {
		return nil
	}
	for id, other := range r.tasks {
		if id != t.ID && other.Active() && other.Robot() == t.Robot() {
			return ErrRobotBusy
		}
	}
	return nil
}

func (r *MemRepo) Load(_ context.Context, since time.Time) ([]*dispatch.Task, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []*dispatch.Task
	for _, t := range r.tasks {
		if !t.Finished() || (t.FinishedAt != nil && *t.FinishedAt >= since.UnixMilli()) {
			c := t
			out = append(out, &c)
		}
	}
	return out, nil
}

func (r *MemRepo) NextIDs(context.Context) (int, int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for id := range r.tasks {
		var k int
		if _, err := fmt.Sscanf(id, "T-%d", &k); err == nil && k > n {
			n = k
		}
	}
	return n, 0, nil
}

// Get returns a copy of a stored task (tests).
func (r *MemRepo) Get(id string) (dispatch.Task, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	t, ok := r.tasks[id]
	return t, ok
}

// PublisherFunc adapts a function to Publisher.
type PublisherFunc func(robotID string, payload []byte) error

func (f PublisherFunc) PublishCommand(robotID string, payload []byte) error {
	return f(robotID, payload)
}
