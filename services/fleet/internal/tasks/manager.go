// Package tasks runs the task queue: it generates work, dispatches it to robots, schedules
// the chargers, sends operator commands, and recovers when robots fail (SPEC §6, §7).
//
// Concurrency model: one goroutine (Run) owns all task state. Everything else (the HTTP API,
// MQTT callbacks for acks and task events) hands it a function through a channel and, if it
// needs an answer, waits for it. So the dispatcher, the generator and two operators clicking
// "assign" at the same moment are simply processed one after another: no locks, and no way
// for two of them to see the same queued task as free.
//
// The database backs that up. Every change is written as a conditional update on the version
// the manager read (optimistic concurrency), and a unique index allows one active task per
// robot, so even a second server process (or a bug) can't double-assign. A change that the
// database refuses is not applied in memory either.
package tasks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"slices"
	"sort"
	"sync/atomic"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

const (
	CommandTimeout = 10 * time.Second // no ack by then: timed_out (SPEC §7)
	OfflineAfter   = 5 * time.Second  // no telemetry for this long counts as offline
	MismatchGrace  = 10 * time.Second // a robot may report its new task a little late
	NoChargerAfter = 5 * time.Minute  // waiting this long for a dock raises NO_CHARGER
	LateFactor     = 2.0              // TASK_LATE when running > 2x the estimate
	MaxAttempts    = 3                // a task that fails this often is failed, not requeued
	outboxSize     = 32               // commands waiting to be published, per robot
	strayGrace     = 5 * time.Second  // a robot must keep reporting a stray task this long...
	strayEvery     = 15 * time.Second // ...and the cancel is repeated at most this often
	keepFinished   = 10 * time.Minute // finished tasks shown in the console
	recentCommands = 30
	writeTimeout   = 3 * time.Second
	inboxSize      = 1024
)

// Operator command kinds (contracts/schemas/command-request.schema.json).
var OperatorCommands = []string{"PAUSE", "RESUME", "RETURN_TO_DOCK", "CANCEL_TASK", "ESTOP", "CLEAR_ESTOP"}

var (
	ErrNotFound = errors.New("not found")
	ErrNotReady = errors.New("task manager not ready (database unavailable)")
	// ErrRejected: the robot can't take the task under the dispatch rules (the error says which).
	ErrRejected = errors.New("rejected")
	// ErrRefused: the request doesn't make sense in the current state (e.g. robot offline).
	ErrRefused = errors.New("refused")
)

// Fleet is where the live robot state comes from.
type Fleet interface{ Snapshot() []fleet.Robot }

// Publisher sends a command to a robot; it returns once the broker has it (QoS 1).
type Publisher interface {
	PublishCommand(robotID string, payload []byte) error
}

// Alarms receives the dispatcher's own alarm rules (TASK_LATE, NO_CHARGER).
type Alarms interface {
	SetCondition(robotID, rule string, sev alarms.Severity, msg string, now time.Time)
}

type Config struct {
	Planner *dispatch.Planner
	Repo    Repo
	Fleet   Fleet
	Publish Publisher
	Alarms  Alarms              // optional
	Record  func(history.Event) // optional: the audit trail
	Log     *slog.Logger
	Now     func() time.Time
	Seed    uint64        // for the generator
	Every   time.Duration // planning round; default 2 s
	// Generate turns the background workload on (off in most tests).
	Generate bool
}

// Command is one command's lifecycle, as consoles see it (ws.schema.json#/$defs/command).
type Command struct {
	ID        string  `json:"id"`
	RobotID   string  `json:"robot_id"`
	Kind      string  `json:"kind"`
	Status    string  `json:"status"` // issued | delivered | accepted | rejected | timed_out
	Reason    *string `json:"reason"`
	Operator  string  `json:"operator"`
	TaskID    *string `json:"task_id"`
	IssuedAt  int64   `json:"issued_at"`
	UpdatedAt int64   `json:"updated_at"`

	deadline time.Time
}

// Charger is one dock and who holds it.
type Charger struct {
	ID      string  `json:"id"`
	RobotID *string `json:"robot_id"`
}

// View is the dispatch state consoles see (ws.schema.json#/$defs/dispatchState).
type View struct {
	AutoDispatch bool            `json:"auto_dispatch"`
	Workload     float64         `json:"workload"`
	Tasks        []dispatch.Task `json:"tasks"`
	Commands     []Command       `json:"commands"`
	Chargers     []Charger       `json:"chargers"`
	ChargeQueue  []string        `json:"charge_queue"`
}

// stray is a task a robot reports running that isn't its active task.
type stray struct {
	task        string
	since, sent time.Time
}

type Manager struct {
	cfg     Config
	inbox   chan func()
	running atomic.Bool
	view    atomic.Pointer[View]
	changed atomic.Bool

	// Owned by the Run goroutine.
	tasks         map[string]*dispatch.Task // open, plus recently finished
	byRobot       map[string]string         // robot -> its active task
	commands      []*Command                // recent, oldest first
	pending       map[string]*Command       // waiting for an ack
	gen           *Generator
	auto          bool
	workload      float64
	nextTask      int
	nextCmd       int
	needCharge    map[string]bool
	waiting       []string
	waitingSince  map[string]time.Time
	mismatchSince map[string]time.Time
	strays        map[string]*stray      // robot -> a task it runs but shouldn't
	outbox        map[string]chan func() // robot -> its commands, published in order
	stop          <-chan struct{}        // closed when Run ends: outbox goroutines exit
	lastGen       time.Time
	lastEvent     time.Time
	dirty         bool
}

func NewManager(cfg Config) *Manager {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Every == 0 {
		cfg.Every = 2 * time.Second
	}
	m := &Manager{cfg: cfg, inbox: make(chan func(), inboxSize), auto: true, workload: 1,
		tasks: map[string]*dispatch.Task{}, byRobot: map[string]string{}, pending: map[string]*Command{},
		needCharge: map[string]bool{}, waitingSince: map[string]time.Time{},
		mismatchSince: map[string]time.Time{}, strays: map[string]*stray{}, outbox: map[string]chan func(){}}
	m.publishView()
	return m
}

// Run loads open tasks and serves until ctx ends. It returns an error only if loading fails.
func (m *Manager) Run(ctx context.Context) error {
	now := m.cfg.Now()
	lctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	loaded, err := m.cfg.Repo.Load(lctx, now.Add(-keepFinished))
	if err != nil {
		return fmt.Errorf("load tasks: %w", err)
	}
	if m.nextTask, m.nextCmd, err = m.cfg.Repo.NextIDs(lctx); err != nil {
		return fmt.Errorf("task ids: %w", err)
	}
	for _, t := range loaded {
		m.tasks[t.ID] = t
		if t.Active() {
			// Robots may have restarted too; recovery reconciles with their telemetry.
			m.byRobot[t.Robot()] = t.ID
		}
	}
	m.stop = ctx.Done()
	m.gen = NewGenerator(m.cfg.Planner.Site, m.cfg.Seed, now)
	m.lastGen = now
	m.dirty = true
	m.publishIfDirty()
	m.running.Store(true)
	defer m.running.Store(false)
	m.cfg.Log.Info("task manager running", "open_tasks", len(m.byRobot), "loaded", len(loaded), "next_task", m.nextTask+1)

	tick := time.NewTicker(m.cfg.Every)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case fn := <-m.inbox:
			fn()
		case <-tick.C:
			m.Tick(m.cfg.Now())
		}
		m.publishIfDirty()
	}
}

// call runs fn on the manager goroutine and waits for its result.
func (m *Manager) call(ctx context.Context, fn func() error) error {
	if !m.running.Load() {
		return ErrNotReady
	}
	done := make(chan error, 1)
	select {
	case m.inbox <- func() { done <- fn() }:
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

// post queues fn without waiting (MQTT callbacks).
func (m *Manager) post(fn func()) {
	if !m.running.Load() {
		return
	}
	select {
	case m.inbox <- fn:
	case <-time.After(time.Second):
		m.cfg.Log.Warn("task manager busy; dropped a message")
	}
}

// Ready reports whether the manager is running (its database was reachable at start).
func (m *Manager) Ready() bool { return m.running.Load() }

// View is the latest dispatch state; safe from any goroutine.
func (m *Manager) View() *View { return m.view.Load() }

// TakeChanged reports whether the view changed since the last call.
func (m *Manager) TakeChanged() bool { return m.changed.Swap(false) }

// ---- the planning round ---------------------------------------------------------------

// robotNow is one robot as the manager sees it this round.
type robotNow struct {
	dispatch.Robot
	Reported string // task id in its telemetry ("" if none)
}

func (m *Manager) snapshot(now time.Time) ([]dispatch.Robot, map[string]*robotNow) {
	snap := m.cfg.Fleet.Snapshot()
	list := make([]dispatch.Robot, 0, len(snap))
	info := make(map[string]*robotNow, len(snap))
	for _, fr := range snap {
		t := fr.Telemetry
		r := &robotNow{Robot: dispatch.Robot{ID: t.RobotID, Model: t.Model, State: t.State,
			Online: fr.Online && now.Sub(time.UnixMilli(fr.ReceivedAt)) < OfflineAfter,
			SOC:    t.Battery.SOC, Cell: site.CellAt(t.Pose.X, t.Pose.Y), TaskID: m.byRobot[t.RobotID]}}
		if t.TaskID != nil {
			r.Reported = *t.TaskID
		}
		info[r.ID] = r
		list = append(list, r.Robot)
	}
	return list, info
}

// withTasks refreshes each robot's active task after this round changed some.
func (m *Manager) withTasks(robots []dispatch.Robot, info map[string]*robotNow) {
	for i := range robots {
		robots[i].TaskID = m.byRobot[robots[i].ID]
		info[robots[i].ID].TaskID = robots[i].TaskID
	}
}

// Tick runs one planning round. Run calls it every cfg.Every; tests call it directly.
func (m *Manager) Tick(now time.Time) {
	robots, info := m.snapshot(now)
	m.expireCommands(now)
	m.recover(now, info)
	m.withTasks(robots, info)
	if m.cfg.Generate {
		m.generate(now, robots)
	}
	// Charging runs even with auto-dispatch paused: a stranded robot is a safety problem.
	m.charging(now, robots, info)
	m.withTasks(robots, info)
	if m.auto {
		m.dispatch(now, robots, info)
	}
	m.raiseAlarms(now, info)
	m.prune(now)
}

func (m *Manager) generate(now time.Time, robots []dispatch.Robot) {
	d := Demand{Capable: map[string]int{}, Queued: map[string]int{}, Load: map[string]int{}, Workload: m.workload}
	for _, r := range robots {
		if r.Online {
			for _, k := range m.cfg.Planner.Models[r.Model].Capabilities {
				d.Capable[k]++
			}
		}
	}
	for _, t := range m.tasks {
		if t.Status == dispatch.StatusQueued {
			d.Queued[t.Kind]++
		}
		if !t.Finished() {
			d.Load[t.Dropoff.Label]++
		}
	}
	dt := min(now.Sub(m.lastGen), 10*time.Second)
	m.lastGen = now
	for _, s := range m.gen.Tick(now, dt, d) {
		pickup := s.Pickup
		_, _ = m.create(now, s.Kind, s.Priority, &pickup, s.Dropoff, s.WorkS, "generator")
	}
}

func (m *Manager) dispatch(now time.Time, robots []dispatch.Robot, info map[string]*robotNow) {
	var queue []*dispatch.Task
	busy := map[site.Cell]bool{} // pickup cells robots are already heading to
	for _, t := range m.tasks {
		if t.Status == dispatch.StatusQueued && t.Kind != dispatch.KindCharge {
			queue = append(queue, t)
		}
		if c, ok := dispatch.PickupCell(t); ok && t.Active() {
			busy[c] = true
		}
	}
	if len(queue) == 0 {
		return
	}
	sort.Slice(queue, func(i, j int) bool { return dispatch.Before(queue[i], queue[j]) })
	matches, need := m.cfg.Planner.Plan(queue, robots, busy)
	m.needCharge = need
	for _, mt := range matches {
		if err := m.assign(now, mt.Task, mt.RobotID, mt.Estimate, info[mt.RobotID].SOC, "dispatcher", "ASSIGN_TASK"); err != nil {
			m.cfg.Log.Warn("assign failed", "task", mt.Task.ID, "robot", mt.RobotID, "err", err)
		}
	}
}

func (m *Manager) charging(now time.Time, robots []dispatch.Robot, info map[string]*robotNow) {
	var docked []dispatch.Docked
	for _, t := range m.active() {
		if t.Kind == dispatch.KindCharge {
			r := info[t.Robot()]
			d := dispatch.Docked{RobotID: t.Robot(), Charger: t.Dropoff.Label}
			if r != nil {
				d.SOC, d.Charging = r.SOC, r.State == "CHARGING"
			}
			docked = append(docked, d)
		}
	}
	plan := m.cfg.Planner.PlanCharging(robots, docked, m.needCharge)
	ids := make([]string, 0, len(plan.Assign))
	for id := range plan.Assign {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		r := info[id]
		if err := m.sendToCharge(now, r, plan.Assign[id], "dispatcher", "ASSIGN_TASK"); err != nil {
			m.cfg.Log.Warn("charge assignment failed", "robot", id, "err", err)
		}
		delete(m.needCharge, id)
	}
	for i, id := range plan.Release {
		t := m.tasks[m.byRobot[id]]
		if t == nil {
			continue
		}
		reason := fmt.Sprintf("released at %.0f %% so %s can charge", info[id].SOC, plan.Waiting[i])
		if m.finish(now, t, dispatch.StatusDone, reason, "dispatcher") == nil {
			m.issue(now, id, "CANCEL_TASK", "dispatcher", nil, &t.ID)
		}
	}
	if !slices.Equal(m.waiting, plan.Waiting) {
		m.waiting = plan.Waiting
		m.dirty = true
	}
}

// sendToCharge creates a CHARGE task for the robot at the given dock and assigns it.
func (m *Manager) sendToCharge(now time.Time, r *robotNow, dock site.Station, actor, kind string) error {
	t, err := m.create(now, dispatch.KindCharge, "P1", nil,
		telemetry.Location{Label: dock.ID, X: dock.X, Y: dock.Y}, 0, actor)
	if err != nil {
		return err
	}
	est := m.cfg.Planner.Estimate(t, r.Robot, m.cfg.Planner.Site.DistancesFrom(r.Cell))
	return m.assign(now, t, r.ID, est, r.SOC, actor, kind)
}

// recover gives back tasks whose robot can't do them any more (SPEC §6 "Recovery"), and
// tells robots to drop tasks they shouldn't be running.
func (m *Manager) recover(now time.Time, info map[string]*robotNow) {
	for _, t := range m.active() {
		r := info[t.Robot()]
		var why string
		switch {
		case r == nil || !r.Online:
			why = t.Robot() + " went offline"
		case r.State == "FAULT":
			why = t.Robot() + " faulted"
		case r.State == "ESTOP":
			why = t.Robot() + " was e-stopped"
		case t.Status == dispatch.StatusAssigned && !m.awaitingAnswer(t) && r.Reported == t.ID:
			// Assigned, no command in flight, and the robot is running it: the server
			// restarted after the robot accepted, before the ack arrived. It's in progress.
			delete(m.mismatchSince, t.ID)
			m.start(now, t)
		case r.Reported != t.ID && (t.Status == dispatch.StatusInProgress || !m.awaitingAnswer(t)):
			// The robot's telemetry says it's doing something else: an accepted task it
			// dropped (it restarted, or a message was lost), or an assigned task whose
			// command no one is waiting on any more (the server restarted after sending it,
			// so the command and its 10 s timeout were lost with the old process). Allow a
			// moment for telemetry to catch up.
			since, seen := m.mismatchSince[t.ID]
			if !seen {
				m.mismatchSince[t.ID] = now
			} else if now.Sub(since) > MismatchGrace {
				why = t.Robot() + " isn't running it"
			}
		default:
			delete(m.mismatchSince, t.ID)
		}
		if why != "" {
			delete(m.mismatchSince, t.ID)
			_ = m.retry(now, t, why, "dispatcher")
		}
	}
	// A robot running a task that isn't its active one (it was cancelled, timed out, or given
	// to someone else while the robot was unreachable): tell it to stop. Only once it has kept
	// reporting it for a few seconds: the latest telemetry can predate a "done" that has
	// already arrived (telemetry and task events travel separately), and that's no stray.
	ids := make([]string, 0, len(info))
	for id := range info {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		r := info[id]
		if !r.Online || r.Reported == "" || r.Reported == m.byRobot[id] {
			delete(m.strays, id)
			continue
		}
		st := m.strays[id]
		if st == nil || st.task != r.Reported {
			st = &stray{task: r.Reported, since: now}
			m.strays[id] = st
		}
		if now.Sub(st.since) >= strayGrace && now.Sub(st.sent) >= strayEvery {
			st.sent = now
			m.issue(now, id, "CANCEL_TASK", "dispatcher", nil, ptr(st.task))
		}
	}
}

// awaitingAnswer reports whether a command that hands t to its robot is still waiting for
// the robot's ack (and will time out by itself if none comes).
func (m *Manager) awaitingAnswer(t *dispatch.Task) bool {
	for _, c := range m.pending {
		if c.TaskID != nil && *c.TaskID == t.ID && c.RobotID == t.Robot() &&
			(c.Kind == "ASSIGN_TASK" || c.Kind == "RETURN_TO_DOCK") {
			return true
		}
	}
	return false
}

func (m *Manager) raiseAlarms(now time.Time, info map[string]*robotNow) {
	if m.cfg.Alarms == nil {
		return
	}
	late := map[string]string{}
	for _, t := range m.active() {
		if t.Kind == dispatch.KindCharge || t.EstimateS == nil || t.AssignedAt == nil {
			continue
		}
		// Late only while the robot is actually running it. A task its robot dropped (say,
		// one reloaded after a server restart) is recovery's business, not a late task:
		// otherwise every restart would raise TASK_LATE for every task that was in flight.
		if r := info[t.Robot()]; r == nil || r.Reported != t.ID {
			continue
		}
		ran := now.Sub(time.UnixMilli(*t.AssignedAt))
		if ran.Seconds() > LateFactor**t.EstimateS {
			late[t.Robot()] = fmt.Sprintf("%s running %s, estimate %s", t.ID, dur(ran.Seconds()), dur(*t.EstimateS))
		}
	}
	waiting := map[string]bool{}
	for _, id := range m.waiting {
		waiting[id] = true
		if _, ok := m.waitingSince[id]; !ok {
			m.waitingSince[id] = now
		}
	}
	for id := range m.waitingSince {
		if !waiting[id] {
			delete(m.waitingSince, id)
		}
	}
	for id, r := range info {
		sev, msg := alarms.OK, ""
		if late[id] != "" {
			sev, msg = alarms.Yellow, late[id]
		}
		m.cfg.Alarms.SetCondition(id, alarms.TaskLate, sev, msg, now)
		sev, msg = alarms.OK, ""
		if since, ok := m.waitingSince[id]; ok && now.Sub(since) >= NoChargerAfter {
			sev = alarms.Yellow
			msg = fmt.Sprintf("Needs charge (%.0f %%); no charger free for %s", r.SOC, dur(now.Sub(since).Seconds()))
		}
		m.cfg.Alarms.SetCondition(id, alarms.NoCharger, sev, msg, now)
	}
}

func (m *Manager) prune(now time.Time) {
	cut := now.Add(-keepFinished).UnixMilli()
	for id, t := range m.tasks {
		if t.Finished() && t.FinishedAt != nil && *t.FinishedAt < cut {
			delete(m.tasks, id)
			m.dirty = true
		}
	}
}

// active returns active tasks in id order (deterministic for tests and logs).
func (m *Manager) active() []*dispatch.Task {
	var out []*dispatch.Task
	for _, t := range m.tasks {
		if t.Active() {
			out = append(out, t)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// ---- task changes (each one persisted, then applied) -----------------------------------

func (m *Manager) create(now time.Time, kind, prio string, pickup *telemetry.Location,
	dropoff telemetry.Location, workS float64, by string) (*dispatch.Task, error) {
	m.nextTask++
	t := &dispatch.Task{ID: fmt.Sprintf("T-%04d", m.nextTask), Kind: kind, Priority: prio,
		Status: dispatch.StatusQueued, Version: 1, Pickup: pickup, Dropoff: dropoff, WorkS: workS,
		CreatedAt: now.UnixMilli(), CreatedBy: by}
	ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
	defer cancel()
	if err := m.cfg.Repo.Insert(ctx, t); err != nil {
		m.cfg.Log.Warn("can't store new task", "err", err)
		return nil, err
	}
	m.tasks[t.ID] = t
	m.dirty = true
	from := ""
	if pickup != nil {
		from = pickup.Label + " → "
	}
	m.record(now, "task.created", "", t.ID, by, fmt.Sprintf("%s created %s: %s %s, %s%s",
		by, t.ID, kind, prio, from, dropoff.Label), nil)
	return t, nil
}

// change applies mutate to a copy of t, stores the copy conditionally on t's version, and only
// then makes it the in-memory truth. If the database refuses, nothing changes.
func (m *Manager) change(t *dispatch.Task, mutate func(*dispatch.Task)) error {
	next := *t
	mutate(&next)
	next.Version = t.Version + 1
	ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
	defer cancel()
	if err := m.cfg.Repo.Update(ctx, &next, t.Version); err != nil {
		return err
	}
	if t.Active() && m.byRobot[t.Robot()] == t.ID {
		delete(m.byRobot, t.Robot())
	}
	*t = next
	if t.Active() {
		m.byRobot[t.Robot()] = t.ID
	}
	m.dirty = true
	return nil
}

func ptr[T any](v T) *T { return &v }

func (m *Manager) assign(now time.Time, t *dispatch.Task, robotID string, est dispatch.Estimate,
	soc float64, actor, kind string) error {
	err := m.change(t, func(n *dispatch.Task) {
		n.Status, n.RobotID, n.AssignedAt, n.StartedAt = dispatch.StatusAssigned, ptr(robotID), ptr(now.UnixMilli()), nil
		n.EstimateS, n.SOCStart, n.Reason = ptr(math.Round(est.DurationS*10)/10), ptr(soc), nil
	})
	if err != nil {
		return err
	}
	m.record(now, "task.assigned", robotID, t.ID, actor,
		fmt.Sprintf("%s assigned %s to %s (estimate %s)", actor, t.ID, robotID, dur(*t.EstimateS)), nil)
	m.issue(now, robotID, kind, actor, t, nil)
	return nil
}

func (m *Manager) start(now time.Time, t *dispatch.Task) {
	if err := m.change(t, func(n *dispatch.Task) {
		n.Status, n.StartedAt = dispatch.StatusInProgress, ptr(now.UnixMilli())
	}); err == nil {
		m.record(now, "task.started", t.Robot(), t.ID, t.Robot(), fmt.Sprintf("%s started %s", t.Robot(), t.ID), nil)
	}
}

// retry handles a task that went wrong on its own (the robot failed or refused it, never
// answered, or stopped running it): back to the queue, unless this was its MaxAttempts-th try.
// Then it fails for good, with the last reason, for an operator to look at. Without the limit
// a task that can't be done (or that keeps sending robots into trouble) circles forever: on the
// live demo, tasks left over from a traffic jam were requeued six times each and kept the
// fleet queuing in the same aisle. Operator actions (reassign, dock, e-stop) use giveBack
// directly: a person chose to move the task, so it isn't the task failing.
func (m *Manager) retry(now time.Time, t *dispatch.Task, reason, actor string) error {
	if t.Kind != dispatch.KindCharge && t.Requeues+1 >= MaxAttempts {
		return m.finish(now, t, dispatch.StatusFailed,
			fmt.Sprintf("gave up after %d attempts (last: %s)", t.Requeues+1, reason), actor)
	}
	return m.giveBack(now, t, reason, actor)
}

// giveBack returns a task to the queue (at the front of its priority), or fails it if it was
// a charge (the charge planner makes a fresh one when the robot is able).
func (m *Manager) giveBack(now time.Time, t *dispatch.Task, reason, actor string) error {
	if t.Kind == dispatch.KindCharge {
		return m.finish(now, t, dispatch.StatusFailed, reason, actor)
	}
	robot := t.Robot()
	err := m.change(t, func(n *dispatch.Task) {
		n.Status, n.RobotID, n.AssignedAt, n.StartedAt = dispatch.StatusQueued, nil, nil, nil
		n.EstimateS, n.SOCStart, n.Requeues, n.Reason = nil, nil, n.Requeues+1, ptr(reason)
	})
	if err != nil {
		m.cfg.Log.Warn("requeue failed", "task", t.ID, "err", err)
		return err
	}
	m.record(now, "task.requeued", robot, t.ID, actor, fmt.Sprintf("%s back in the queue: %s", t.ID, reason), nil)
	return nil
}

func (m *Manager) finish(now time.Time, t *dispatch.Task, status, reason, actor string) error {
	robot := t.Robot()
	var energy *float64
	if status == dispatch.StatusDone && t.SOCStart != nil && t.Kind != dispatch.KindCharge {
		if r := m.robotSOC(robot); r != nil {
			energy = ptr(math.Round(max(0, *t.SOCStart-*r)*100) / 100)
		}
	}
	err := m.change(t, func(n *dispatch.Task) {
		n.Status, n.FinishedAt, n.EnergyPct = status, ptr(now.UnixMilli()), energy
		if reason != "" {
			n.Reason = ptr(reason)
		}
	})
	if err != nil {
		m.cfg.Log.Warn("finish failed", "task", t.ID, "err", err)
		return err
	}
	summary := map[string]string{
		dispatch.StatusDone:      fmt.Sprintf("%s finished %s", robot, t.ID),
		dispatch.StatusFailed:    fmt.Sprintf("%s failed: %s", t.ID, reason),
		dispatch.StatusCancelled: fmt.Sprintf("%s cancelled %s", actor, t.ID),
	}[status]
	if status == dispatch.StatusDone && reason != "" {
		summary += " (" + reason + ")"
	}
	if energy != nil {
		summary += fmt.Sprintf(" using %.1f %% battery", *energy)
	}
	m.record(now, "task."+status, robot, t.ID, actor, summary, nil)
	return nil
}

func (m *Manager) robotSOC(id string) *float64 {
	for _, r := range m.cfg.Fleet.Snapshot() {
		if r.Telemetry.RobotID == id {
			return ptr(r.Telemetry.Battery.SOC)
		}
	}
	return nil
}

// ---- commands -----------------------------------------------------------------------

var commandWords = map[string]string{"ASSIGN_TASK": "Assign task", "PAUSE": "Pause", "RESUME": "Resume",
	"RETURN_TO_DOCK": "Return to dock", "CANCEL_TASK": "Cancel task", "ESTOP": "E-stop", "CLEAR_ESTOP": "Clear e-stop"}

// issue sends a command and tracks it: issued -> delivered (the broker acknowledged the QoS 1
// publish) -> accepted | rejected (the robot answered) | timed_out (no answer in 10 s).
func (m *Manager) issue(now time.Time, robotID, kind, operator string, task *dispatch.Task, taskID *string) *Command {
	m.nextCmd++
	c := &Command{ID: fmt.Sprintf("C-%04d", m.nextCmd), RobotID: robotID, Kind: kind, Status: "issued",
		Operator: operator, TaskID: taskID, IssuedAt: now.UnixMilli(), UpdatedAt: now.UnixMilli(),
		deadline: now.Add(CommandTimeout)}
	msg := telemetry.RobotCommand{CommandID: c.ID, RobotID: robotID, Kind: kind, IssuedAt: c.IssuedAt, TaskID: taskID}
	if task != nil {
		c.TaskID = ptr(task.ID)
		a := telemetry.TaskAssignment{TaskID: task.ID, Kind: task.Kind, Pickup: task.Pickup,
			Dropoff: task.Dropoff, WorkS: task.WorkS}
		if task.Kind == dispatch.KindCharge {
			a.UntilSOC = ptr(dispatch.ChargeTo)
		}
		msg.Task = &a
	}
	payload, _ := json.Marshal(msg)
	m.commands = append(m.commands, c)
	if len(m.commands) > recentCommands {
		m.commands = m.commands[len(m.commands)-recentCommands:]
	}
	m.pending[c.ID] = c
	m.dirty = true
	what := commandWords[kind]
	if c.TaskID != nil {
		what += " " + *c.TaskID
	}
	m.record(now, "command.issued", robotID, c.ID, operator, fmt.Sprintf("%s: %s → %s", operator, what, robotID),
		map[string]any{"command": kind, "task_id": c.TaskID})
	// Publishing waits for the broker, so it happens off the manager goroutine; the result
	// comes back through the inbox like any other event.
	m.send(robotID, c.ID, func() {
		err := m.cfg.Publish.PublishCommand(robotID, payload)
		m.post(func() {
			if err != nil {
				m.cfg.Log.Warn("command not delivered", "command", c.ID, "robot", robotID, "err", err)
				return // it will time out
			}
			if c.Status == "issued" {
				c.Status, c.UpdatedAt = "delivered", m.cfg.Now().UnixMilli()
				m.dirty = true
			}
		})
	})
	return c
}

// send queues a publish on the robot's own outbox. One goroutine per robot publishes its
// commands one at a time, so a robot always gets them in the order they were issued (PAUSE
// then RESUME must never arrive as RESUME then PAUSE), while a slow or unreachable robot
// doesn't hold up commands to the others.
func (m *Manager) send(robotID, commandID string, publish func()) {
	ch := m.outbox[robotID]
	if ch == nil {
		ch = make(chan func(), outboxSize)
		m.outbox[robotID] = ch
		go func() {
			for {
				select {
				case f := <-ch:
					f()
				case <-m.stop:
					return
				}
			}
		}()
	}
	select {
	case ch <- publish:
	default: // the broker has been unreachable for a while; the command will time out
		m.cfg.Log.Warn("command outbox full; not sent", "command", commandID, "robot", robotID)
	}
}

// OnAck handles a robot's answer to a command.
func (m *Manager) OnAck(a telemetry.CommandAck) { m.post(func() { m.onAck(m.cfg.Now(), a) }) }

func (m *Manager) onAck(now time.Time, a telemetry.CommandAck) {
	c := m.pending[a.CommandID]
	if c == nil || c.RobotID != a.RobotID {
		return // unknown, or already timed out
	}
	delete(m.pending, c.ID)
	c.Status, c.Reason, c.UpdatedAt = a.Result, a.Reason, now.UnixMilli()
	m.dirty = true
	summary := fmt.Sprintf("%s %s %s (%s)", a.RobotID, a.Result, c.ID, commandWords[c.Kind])
	if a.Reason != nil {
		summary += ": " + *a.Reason
	}
	m.record(now, "command."+a.Result, a.RobotID, c.ID, a.RobotID, summary, map[string]any{"command": c.Kind})
	if c.Kind != "ASSIGN_TASK" && c.Kind != "RETURN_TO_DOCK" || c.TaskID == nil {
		return
	}
	t := m.tasks[*c.TaskID]
	if t == nil || t.Status != dispatch.StatusAssigned || t.Robot() != a.RobotID {
		return
	}
	if a.Result == "accepted" {
		m.start(now, t)
		return
	}
	reason := "no reason given"
	if a.Reason != nil {
		reason = *a.Reason
	}
	_ = m.retry(now, t, fmt.Sprintf("%s rejected it: %s", a.RobotID, reason), a.RobotID)
}

func (m *Manager) expireCommands(now time.Time) {
	var expired []*Command
	for _, c := range m.pending {
		if now.After(c.deadline) {
			expired = append(expired, c)
		}
	}
	sort.Slice(expired, func(i, j int) bool { return expired[i].ID < expired[j].ID })
	for _, c := range expired {
		delete(m.pending, c.ID)
		c.Status, c.Reason, c.UpdatedAt = "timed_out", ptr("no answer within 10 s"), now.UnixMilli()
		m.dirty = true
		m.record(now, "command.timed_out", c.RobotID, c.ID, "server",
			fmt.Sprintf("%s to %s timed out (%s)", c.ID, c.RobotID, commandWords[c.Kind]), map[string]any{"command": c.Kind})
		if c.TaskID != nil && (c.Kind == "ASSIGN_TASK" || c.Kind == "RETURN_TO_DOCK") {
			if t := m.tasks[*c.TaskID]; t != nil && t.Status == dispatch.StatusAssigned && t.Robot() == c.RobotID {
				_ = m.retry(now, t, "no answer from "+c.RobotID, "dispatcher")
			}
		}
	}
}

// OnTaskEvent handles a robot reporting a finished or dropped task.
func (m *Manager) OnTaskEvent(e telemetry.TaskEvent) {
	m.post(func() { m.onTaskEvent(m.cfg.Now(), e) })
}

func (m *Manager) onTaskEvent(now time.Time, e telemetry.TaskEvent) {
	t := m.tasks[e.TaskID]
	if t == nil || !t.Active() || t.Robot() != e.RobotID {
		return // stale: the task was already given back, cancelled or reassigned
	}
	if e.Event == "done" {
		_ = m.finish(now, t, dispatch.StatusDone, "", e.RobotID)
		return
	}
	reason := "no reason given"
	if e.Reason != nil {
		reason = *e.Reason
	}
	_ = m.retry(now, t, e.RobotID+": "+reason, e.RobotID)
}

// ---- operator actions (called from the HTTP API) ---------------------------------------

func (m *Manager) lookup(id string, version int) (*dispatch.Task, error) {
	t := m.tasks[id]
	if t == nil {
		return nil, fmt.Errorf("%w: task %s", ErrNotFound, id)
	}
	if t.Version != version {
		return nil, fmt.Errorf("%w: %s changed (now version %d, you saw %d); refresh and try again",
			ErrConflict, id, t.Version, version)
	}
	return t, nil
}

// Assign gives a task to a robot (or moves it to another robot), checking the same rules as
// the dispatcher. version is the task version the operator saw.
func (m *Manager) Assign(ctx context.Context, taskID, robotID string, version int, operator string) (dispatch.Task, error) {
	var out dispatch.Task
	err := m.call(ctx, func() error {
		now := m.cfg.Now()
		t, err := m.lookup(taskID, version)
		if err != nil {
			return err
		}
		switch {
		case t.Finished():
			return fmt.Errorf("%w: %s is already %s", ErrRefused, t.ID, t.Status)
		case t.Kind == dispatch.KindCharge:
			return fmt.Errorf("%w: charge tasks are scheduled automatically", ErrRefused)
		case t.Active() && t.Robot() == robotID:
			return fmt.Errorf("%w: %s is already assigned to %s", ErrRefused, t.ID, robotID)
		}
		robots, info := m.snapshot(now)
		_ = robots
		r := info[robotID]
		if r == nil {
			return fmt.Errorf("%w: robot %s", ErrNotFound, robotID)
		}
		est := m.cfg.Planner.Estimate(t, r.Robot, m.cfg.Planner.Site.DistancesFrom(r.Cell))
		if v := dispatch.Eligible(t, r.Robot, m.cfg.Planner.Models[r.Model], est); !v.OK {
			return fmt.Errorf("%w: %s", ErrRejected, v.Reason)
		}
		if t.Active() { // reassign: take it back from the robot that has it first
			old := t.Robot()
			if err := m.giveBack(now, t, fmt.Sprintf("reassigned to %s by %s", robotID, operator), operator); err != nil {
				return err
			}
			m.issue(now, old, "CANCEL_TASK", operator, nil, ptr(t.ID))
		}
		if err := m.assign(now, t, robotID, est, r.SOC, operator, "ASSIGN_TASK"); err != nil {
			return err
		}
		out = *t
		return nil
	})
	return out, err
}

// Cancel cancels a queued or active task; an active task's robot is told to drop it.
func (m *Manager) Cancel(ctx context.Context, taskID string, version int, operator string) (dispatch.Task, error) {
	var out dispatch.Task
	err := m.call(ctx, func() error {
		now := m.cfg.Now()
		t, err := m.lookup(taskID, version)
		if err != nil {
			return err
		}
		if t.Finished() {
			return fmt.Errorf("%w: %s is already %s", ErrRefused, t.ID, t.Status)
		}
		out, err = m.cancel(now, t, operator)
		return err
	})
	return out, err
}

func (m *Manager) cancel(now time.Time, t *dispatch.Task, operator string) (dispatch.Task, error) {
	robot, active := t.Robot(), t.Active()
	if err := m.finish(now, t, dispatch.StatusCancelled, "cancelled by "+operator, operator); err != nil {
		return dispatch.Task{}, err
	}
	if active {
		m.issue(now, robot, "CANCEL_TASK", operator, nil, ptr(t.ID))
	}
	return *t, nil
}

// Command sends an operator command to a robot. Commands to an offline robot are refused up
// front (SPEC §7): it couldn't answer, and the operator should know now, not in 10 s.
func (m *Manager) Command(ctx context.Context, robotID, kind, operator string) (Command, error) {
	var out Command
	err := m.call(ctx, func() error {
		now := m.cfg.Now()
		_, info := m.snapshot(now)
		r := info[robotID]
		if r == nil {
			return fmt.Errorf("%w: robot %s", ErrNotFound, robotID)
		}
		if !r.Online {
			return fmt.Errorf("%w: %s is offline", ErrRefused, robotID)
		}
		var t *dispatch.Task
		if id := m.byRobot[robotID]; id != "" {
			t = m.tasks[id]
		}
		var c *Command
		switch kind {
		case "CANCEL_TASK":
			if t == nil {
				return fmt.Errorf("%w: %s has no task", ErrRefused, robotID)
			}
			if _, err := m.cancel(now, t, operator); err != nil {
				return err
			}
			c = m.commands[len(m.commands)-1]
		case "RETURN_TO_DOCK":
			if t != nil && t.Kind == dispatch.KindCharge {
				return fmt.Errorf("%w: %s is already going to charge", ErrRefused, robotID)
			}
			dock, ok := m.freeDock(r)
			if !ok {
				return fmt.Errorf("%w: no free charger", ErrRefused)
			}
			if t != nil {
				if err := m.giveBack(now, t, fmt.Sprintf("%s sent to dock by %s", robotID, operator), operator); err != nil {
					return err
				}
			}
			if err := m.sendToCharge(now, r, dock, operator, "RETURN_TO_DOCK"); err != nil {
				return err
			}
			c = m.commands[len(m.commands)-1]
		case "ESTOP":
			if t != nil {
				_ = m.giveBack(now, t, fmt.Sprintf("%s e-stopped by %s", robotID, operator), operator)
			}
			c = m.issue(now, robotID, kind, operator, nil, nil)
		default: // PAUSE, RESUME, CLEAR_ESTOP: the robot judges these itself
			c = m.issue(now, robotID, kind, operator, nil, nil)
		}
		out = *c
		return nil
	})
	return out, err
}

// freeDock is the nearest charger without an active charge task.
func (m *Manager) freeDock(r *robotNow) (site.Station, bool) {
	busy := map[string]bool{}
	for _, t := range m.active() {
		if t.Kind == dispatch.KindCharge {
			busy[t.Dropoff.Label] = true
		}
	}
	f := m.cfg.Planner.Site.DistancesFrom(r.Cell)
	var best site.Station
	bestD := -1
	for _, ch := range m.cfg.Planner.Site.StationsOf("charger") {
		if d := f.To(ch.Cell()); !busy[ch.ID] && d >= 0 && (bestD < 0 || d < bestD) {
			best, bestD = ch, d
		}
	}
	return best, bestD >= 0
}

// SetAutoDispatch pauses or resumes automatic matching (charging stays automatic).
func (m *Manager) SetAutoDispatch(ctx context.Context, on bool, operator string) error {
	return m.call(ctx, func() error {
		if m.auto == on {
			return nil
		}
		m.auto, m.dirty = on, true
		kind, verb := "dispatch.resumed", "resumed"
		if !on {
			kind, verb = "dispatch.paused", "paused"
		}
		m.record(m.cfg.Now(), kind, "", "", operator, fmt.Sprintf("%s %s auto-dispatch", operator, verb), nil)
		return nil
	})
}

// SetWorkload scales the generated order rate (demo mode).
func (m *Manager) SetWorkload(ctx context.Context, w float64, operator string) error {
	return m.call(ctx, func() error {
		m.workload, m.dirty = w, true
		m.record(m.cfg.Now(), "dispatch.workload", "", "", operator,
			fmt.Sprintf("%s set the workload to %g×", operator, w), map[string]any{"workload": w})
		return nil
	})
}

// ---- view and audit -----------------------------------------------------------------

func (m *Manager) publishIfDirty() {
	if !m.dirty {
		return
	}
	m.dirty = false
	m.publishView()
	m.changed.Store(true)
}

func (m *Manager) publishView() {
	v := &View{AutoDispatch: m.auto, Workload: m.workload, Tasks: []dispatch.Task{}, Commands: []Command{},
		Chargers: []Charger{}, ChargeQueue: append([]string{}, m.waiting...)}
	for _, t := range m.tasks {
		v.Tasks = append(v.Tasks, *t)
	}
	rank := map[string]int{dispatch.StatusInProgress: 0, dispatch.StatusAssigned: 0, dispatch.StatusQueued: 1}
	sort.Slice(v.Tasks, func(i, j int) bool {
		a, b := &v.Tasks[i], &v.Tasks[j]
		ra, oka := rank[a.Status]
		rb, okb := rank[b.Status]
		if !oka {
			ra = 2
		}
		if !okb {
			rb = 2
		}
		switch {
		case ra != rb:
			return ra < rb
		case ra == 1:
			return dispatch.Before(a, b)
		case ra == 2:
			return *a.FinishedAt > *b.FinishedAt
		}
		return a.ID < b.ID
	})
	for i := len(m.commands) - 1; i >= 0; i-- {
		v.Commands = append(v.Commands, *m.commands[i])
	}
	holder := map[string]*string{}
	for _, t := range m.tasks {
		if t.Active() && t.Kind == dispatch.KindCharge {
			holder[t.Dropoff.Label] = t.RobotID
		}
	}
	if m.cfg.Planner != nil {
		for _, ch := range m.cfg.Planner.Site.StationsOf("charger") {
			v.Chargers = append(v.Chargers, Charger{ID: ch.ID, RobotID: holder[ch.ID]})
		}
	}
	m.view.Store(v)
}

func (m *Manager) record(now time.Time, kind, robot, ref, actor, summary string, details map[string]any) {
	if m.cfg.Record == nil {
		return
	}
	if details == nil {
		details = map[string]any{}
	}
	details["summary"] = summary
	// One action can record several events at the same instant (assigned, then the command
	// sent). Nudge each a microsecond (Postgres's resolution) past the last, so the audit
	// log, sorted by time, reads in the order things happened.
	if !now.After(m.lastEvent) {
		now = m.lastEvent.Add(time.Microsecond)
	}
	m.lastEvent = now
	m.cfg.Record(history.Event{Time: now, Kind: kind, RobotID: robot, Ref: ref, Actor: actor, Details: details})
}

// dur formats seconds as "1m 14s" or "45s".
func dur(s float64) string {
	d := time.Duration(math.Round(s)) * time.Second
	if d < time.Minute {
		return fmt.Sprintf("%ds", int(d.Seconds()))
	}
	return fmt.Sprintf("%dm %02ds", int(d.Minutes()), int(d.Seconds())%60)
}
