package tasks

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// ---- fakes --------------------------------------------------------------------------

type fakeFleet struct {
	mu     sync.Mutex
	robots map[string]*fleet.Robot
	order  []string
}

func (f *fakeFleet) Snapshot() []fleet.Robot {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]fleet.Robot, 0, len(f.order))
	for _, id := range f.order {
		out = append(out, *f.robots[id])
	}
	return out
}

func (f *fakeFleet) set(id string, fn func(*telemetry.Telemetry, *fleet.Robot)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := f.robots[id]
	fn(&r.Telemetry, r)
}

type fakePub struct {
	mu    sync.Mutex
	sent  []telemetry.RobotCommand
	fail  error
	delay map[string]time.Duration // per command kind: a slow broker round trip
}

func (p *fakePub) PublishCommand(robotID string, payload []byte) error {
	var c telemetry.RobotCommand
	if err := json.Unmarshal(payload, &c); err != nil || c.RobotID != robotID {
		panic("bad command payload")
	}
	p.mu.Lock()
	d := p.delay[c.Kind]
	p.mu.Unlock()
	time.Sleep(d)
	p.mu.Lock()
	defer p.mu.Unlock()
	p.sent = append(p.sent, c)
	return p.fail
}

func (p *fakePub) commands() []telemetry.RobotCommand {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]telemetry.RobotCommand{}, p.sent...)
}

type fakeAlarms struct {
	mu  sync.Mutex
	sev map[string]alarms.Severity // robot|rule -> latest
}

func (a *fakeAlarms) SetCondition(robot, rule string, sev alarms.Severity, _ string, _ time.Time) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.sev[robot+"|"+rule] = sev
}

func (a *fakeAlarms) get(robot, rule string) alarms.Severity {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.sev[robot+"|"+rule]
}

// ---- rig ----------------------------------------------------------------------------

type rig struct {
	t      *testing.T
	m      *Manager
	repo   *MemRepo
	fleet  *fakeFleet
	pub    *fakePub
	alarms *fakeAlarms
	events []history.Event
	evMu   sync.Mutex
	mu     sync.Mutex
	now    time.Time
	ctx    context.Context
}

var t0 = time.UnixMilli(1_800_000_000_000)

// newRig starts a manager over a fake fleet of idle robots. Robots are "ID@x,y" so tests
// can place them; they start online, idle, at 80 %.
func newRig(t *testing.T, robots ...string) *rig {
	t.Helper()
	s, err := site.Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	models, err := dispatch.LoadModels(filepath.Join(contracttest.Dir(), "robot-models.json"))
	if err != nil {
		t.Fatal(err)
	}
	r := &rig{t: t, repo: NewMemRepo(), pub: &fakePub{}, now: t0,
		alarms: &fakeAlarms{sev: map[string]alarms.Severity{}},
		fleet:  &fakeFleet{robots: map[string]*fleet.Robot{}}}
	for _, spec := range robots {
		id, at, _ := strings.Cut(spec, "@")
		var x, y float64
		if _, err := fmtSscanf(at, &x, &y); err != nil {
			t.Fatalf("robot spec %q: %v", spec, err)
		}
		model := id[:3]
		r.fleet.order = append(r.fleet.order, id)
		r.fleet.robots[id] = &fleet.Robot{Online: true, ReceivedAt: t0.UnixMilli(), Telemetry: telemetry.Telemetry{
			RobotID: id, Model: model, State: "IDLE", Pose: telemetry.Pose{X: x, Y: y},
			Battery: telemetry.Battery{SOC: 80, Temp: 25}}}
	}
	r.m = NewManager(Config{Planner: dispatch.NewPlanner(s, models), Repo: r.repo, Fleet: r.fleet,
		Publish: r.pub, Alarms: r.alarms, Log: slog.New(slog.NewTextHandler(io.Discard, nil)),
		Now: r.clock, Every: time.Hour, Record: func(e history.Event) {
			r.evMu.Lock()
			r.events = append(r.events, e)
			r.evMu.Unlock()
		}})
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	r.ctx = ctx
	go func() { _ = r.m.Run(ctx) }()
	for !r.m.Ready() {
		time.Sleep(time.Millisecond)
	}
	return r
}

func fmtSscanf(s string, x, y *float64) (int, error) {
	parts := strings.Split(s, ",")
	if len(parts) != 2 {
		return 0, errors.New("want x,y")
	}
	var err error
	if *x, err = parseF(parts[0]); err != nil {
		return 0, err
	}
	*y, err = parseF(parts[1])
	return 2, err
}

func parseF(s string) (float64, error) {
	var v float64
	err := json.Unmarshal([]byte(s), &v)
	return v, err
}

func (r *rig) clock() time.Time {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.now
}

// advance moves the clock, keeps every robot's telemetry fresh, and runs one planning round.
func (r *rig) advance(d time.Duration) {
	r.mu.Lock()
	r.now = r.now.Add(d)
	now := r.now
	r.mu.Unlock()
	r.fleet.mu.Lock()
	for _, fr := range r.fleet.robots {
		if fr.Online {
			fr.ReceivedAt = now.UnixMilli()
		}
	}
	r.fleet.mu.Unlock()
	r.do(func() { r.m.Tick(now) })
}

// do runs fn on the manager goroutine (after anything already queued, such as acks).
func (r *rig) do(fn func()) {
	r.t.Helper()
	if err := r.m.call(r.ctx, func() error { fn(); return nil }); err != nil {
		r.t.Fatal(err)
	}
}

func (r *rig) task(id string) dispatch.Task {
	var out dispatch.Task
	r.do(func() { out = *r.m.tasks[id] })
	return out
}

// queue adds a MOVE_TOTE from a Zone A shelf to PK-1, or a PICK to PS-1 if kind says so.
func (r *rig) queue(kind, prio string) string {
	var id string
	r.do(func() {
		p := r.m.cfg.Planner
		sp := p.Site.ShelfSpots()[60].Cell
		x, y := sp.Center()
		drop := p.Site.StationsOf("pack")[0]
		if kind == dispatch.KindPick {
			drop = p.Site.StationsOf("pick")[0]
		}
		t, err := r.m.create(r.clock(), kind, prio, &telemetry.Location{Label: "shelf", X: x, Y: y},
			telemetry.Location{Label: drop.ID, X: drop.X, Y: drop.Y}, 8, "test")
		if err != nil {
			r.t.Fatal(err)
		}
		id = t.ID
	})
	return id
}

// ack answers the latest command to a robot, and waits until the manager has handled it.
func (r *rig) ack(robot, result, reason string) telemetry.RobotCommand {
	r.t.Helper()
	var last *telemetry.RobotCommand
	for _, c := range r.cmds() {
		if c.RobotID == robot {
			c := c
			last = &c
		}
	}
	if last == nil {
		r.t.Fatalf("no command sent to %s", robot)
	}
	a := telemetry.CommandAck{CommandID: last.CommandID, RobotID: robot, Result: result, T: r.clock().UnixMilli()}
	if reason != "" {
		a.Reason = &reason
	}
	r.m.OnAck(a)
	r.do(func() {})
	return *last
}

// cmds waits until every command the manager issued has reached the publisher (publishing
// happens on its own goroutine), then returns them all.
func (r *rig) cmds() []telemetry.RobotCommand {
	r.t.Helper()
	for range 2000 {
		var issued int
		r.do(func() { issued = r.m.nextCmd })
		if sent := r.pub.commands(); len(sent) >= issued {
			r.do(func() {}) // and let the "delivered" updates land
			// Commands to different robots are published in parallel, so they can arrive in
			// any order; list them in the order they were issued.
			sort.Slice(sent, func(i, j int) bool { return sent[i].CommandID < sent[j].CommandID })
			return sent
		}
		time.Sleep(time.Millisecond)
	}
	r.t.Fatal("commands never published")
	return nil
}

func (r *rig) report(robot, taskID, event, reason string) {
	e := telemetry.TaskEvent{TaskID: taskID, RobotID: robot, Event: event, T: r.clock().UnixMilli()}
	if reason != "" {
		e.Reason = &reason
	}
	r.m.OnTaskEvent(e)
	r.do(func() {})
}

func (r *rig) running(robot, taskID string) {
	r.fleet.set(robot, func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State, t.TaskID = "NAVIGATING", &taskID })
}

func (r *rig) eventKinds() []string {
	r.evMu.Lock()
	defer r.evMu.Unlock()
	var out []string
	for _, e := range r.events {
		out = append(out, e.Kind)
	}
	return out
}

func status(t dispatch.Task) string { return t.Status + ">" + t.Robot() }

// ---- tests --------------------------------------------------------------------------

func TestTaskLifecycle(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5", "AMR-02@55.5,3.5")
	id := r.queue(dispatch.KindMoveTote, "P2")
	r.advance(2 * time.Second)
	if got := status(r.task(id)); got != "assigned>AMR-01" {
		t.Fatalf("after dispatch: %s, want assigned to the nearer AMR-01", got)
	}
	cmd := r.ack("AMR-01", "accepted", "")
	if cmd.Kind != "ASSIGN_TASK" || cmd.Task == nil || cmd.Task.TaskID != id || cmd.Task.Dropoff.Label != "PK-1" {
		t.Fatalf("command = %+v", cmd)
	}
	if got := r.task(id); got.Status != dispatch.StatusInProgress || got.StartedAt == nil || got.EstimateS == nil {
		t.Fatalf("after ack: %+v", got)
	}
	r.running("AMR-01", id)
	r.advance(30 * time.Second)
	r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.Battery.SOC = 78.5 })
	r.report("AMR-01", id, "done", "")
	done := r.task(id)
	if done.Status != dispatch.StatusDone || done.EnergyPct == nil || *done.EnergyPct != 1.5 {
		t.Fatalf("done: %+v (energy %v)", done, done.EnergyPct)
	}
	stored, _ := r.repo.Get(id)
	if stored.Version != done.Version || stored.Status != dispatch.StatusDone {
		t.Errorf("database has %+v, memory %+v", stored, done)
	}
	r.evMu.Lock()
	for i := 1; i < len(r.events); i++ {
		if !r.events[i].Time.After(r.events[i-1].Time) {
			t.Errorf("event %d (%s) isn't after %s: the audit log would misorder them", i, r.events[i].Kind, r.events[i-1].Kind)
		}
	}
	r.evMu.Unlock()
	want := []string{"task.created", "task.assigned", "command.issued", "command.accepted", "task.started", "task.done"}
	if got := r.eventKinds(); strings.Join(got, " ") != strings.Join(want, " ") {
		t.Errorf("audit trail = %v, want %v", got, want)
	}
}

// Acceptance (SPEC M4): a faulted robot's task is re-queued and picked up by another robot.
func TestFaultedRobotsTaskGoesToAnotherRobot(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5", "AMR-02@40.5,3.5")
	id := r.queue(dispatch.KindMoveTote, "P2")
	r.advance(2 * time.Second)
	r.ack("AMR-01", "accepted", "")
	r.running("AMR-01", id)
	r.advance(2 * time.Second)

	r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State = "FAULT" })
	r.advance(2 * time.Second) // recovery gives it back, and the same round re-dispatches it
	got := r.task(id)
	if status(got) != "assigned>AMR-02" || got.Requeues != 1 || got.Reason != nil {
		t.Fatalf("got %s (requeues %d), want assigned to AMR-02 after one requeue", status(got), got.Requeues)
	}
	if !strings.Contains(strings.Join(r.eventKinds(), " "), "task.requeued") {
		t.Error("the requeue must be in the audit trail")
	}
	// A late "done" from the faulted robot is ignored: the task isn't its any more.
	r.report("AMR-01", id, "done", "")
	if got := r.task(id); got.Status != dispatch.StatusAssigned {
		t.Errorf("stale report changed the task: %+v", got)
	}
}

func TestRecovery(t *testing.T) {
	cases := []struct {
		name   string
		breaks func(r *rig)
		reason string
	}{
		{"offline (Last Will)", func(r *rig) {
			r.fleet.set("AMR-01", func(_ *telemetry.Telemetry, fr *fleet.Robot) { fr.Online = false })
		}, "AMR-01 went offline"},
		{"e-stopped", func(r *rig) {
			r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State = "ESTOP" })
		}, "AMR-01 was e-stopped"},
		{"the robot reports it gave up", func(r *rig) {
			r.report("AMR-01", "T-0001", "failed", "couldn't reach PK-1")
		}, "AMR-01: couldn't reach PK-1"},
		{"the robot forgot the task (restart)", func(r *rig) {
			r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.TaskID, t.State = nil, "IDLE" })
			r.advance(5 * time.Second) // inside the grace period: not yet
			if r.task("T-0001").Status != dispatch.StatusInProgress {
				r.t.Fatal("requeued before the grace period")
			}
			r.advance(9 * time.Second) // 9 s after it was first noticed, + 2 s below: past 10 s
		}, "AMR-01 isn't running it"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, "AMR-01@12.5,8.5")
			id := r.queue(dispatch.KindMoveTote, "P2")
			r.advance(2 * time.Second)
			r.ack("AMR-01", "accepted", "")
			r.running("AMR-01", id)
			r.do(func() { r.m.auto = false }) // keep it in the queue so we can look at it
			c.breaks(r)
			r.advance(2 * time.Second)
			got := r.task(id)
			if got.Status != dispatch.StatusQueued || got.Requeues != 1 || got.Reason == nil || *got.Reason != c.reason {
				t.Fatalf("got %+v (reason %v), want queued: %q", got, deref(got.Reason), c.reason)
			}
		})
	}
}

func deref(s *string) string {
	if s == nil {
		return "<nil>"
	}
	return *s
}

// Acceptance (SPEC M4): two operators assign the same task at the same moment; exactly one
// wins. Here eight operators race, each sending the version they saw.
func TestConcurrentAssignExactlyOneWins(t *testing.T) {
	var robots []string
	for i := 1; i <= 8; i++ {
		robots = append(robots, "AMR-0"+string(rune('0'+i))+"@"+itoa(8+i*3)+".5,3.5")
	}
	r := newRig(t, robots...)
	r.do(func() { r.m.auto = false })
	id := r.queue(dispatch.KindMoveTote, "P2")
	v := r.task(id).Version

	var wg sync.WaitGroup
	start := make(chan struct{})
	results := make([]error, 8)
	for i := range 8 {
		wg.Go(func() {
			<-start
			_, results[i] = r.m.Assign(context.Background(), id, "AMR-0"+string(rune('1'+i)), v, "op"+itoa(i))
		})
	}
	close(start)
	wg.Wait()
	wins, conflicts := 0, 0
	for _, err := range results {
		switch {
		case err == nil:
			wins++
		case errors.Is(err, ErrConflict):
			conflicts++
		default:
			t.Errorf("unexpected error: %v", err)
		}
	}
	if wins != 1 || conflicts != 7 {
		t.Fatalf("wins %d, conflicts %d: want exactly one winner", wins, conflicts)
	}
	got := r.task(id)
	if got.Status != dispatch.StatusAssigned || got.Version != v+1 {
		t.Errorf("task = %s v%d", status(got), got.Version)
	}
	if n := len(r.cmds()); n != 1 {
		t.Errorf("%d commands sent, want 1", n)
	}
}

func itoa(i int) string { b, _ := json.Marshal(i); return string(b) }

// The database is the backstop: if another writer changed the task (say, a second server),
// the manager's write fails and its memory stays as it was.
func TestDatabaseRefusalLeavesMemoryUnchanged(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5")
	r.do(func() { r.m.auto = false })
	id := r.queue(dispatch.KindMoveTote, "P2")
	stored, _ := r.repo.Get(id)
	behind := stored
	behind.Version++
	behind.Priority = "P1"
	if err := r.repo.Update(context.Background(), &behind, stored.Version); err != nil {
		t.Fatal(err)
	}
	_, err := r.m.Assign(context.Background(), id, "AMR-01", stored.Version, "Ben")
	if !errors.Is(err, ErrConflict) {
		t.Fatalf("err = %v, want ErrConflict", err)
	}
	if got := r.task(id); got.Status != dispatch.StatusQueued || got.Version != stored.Version {
		t.Errorf("memory changed: %+v", got)
	}
	if len(r.cmds()) != 0 {
		t.Error("no command may be sent for a write the database refused")
	}
}

func TestMemRepoAllowsOneActiveTaskPerRobot(t *testing.T) {
	repo := NewMemRepo()
	ctx := context.Background()
	robot := "AMR-01"
	a := &dispatch.Task{ID: "T-0001", Status: dispatch.StatusAssigned, Version: 1, RobotID: &robot}
	b := &dispatch.Task{ID: "T-0002", Status: dispatch.StatusQueued, Version: 1}
	if err := repo.Insert(ctx, a); err != nil {
		t.Fatal(err)
	}
	if err := repo.Insert(ctx, b); err != nil {
		t.Fatal(err)
	}
	b2 := *b
	b2.Status, b2.RobotID, b2.Version = dispatch.StatusAssigned, &robot, 2
	if err := repo.Update(ctx, &b2, 1); !errors.Is(err, ErrRobotBusy) {
		t.Errorf("err = %v, want ErrRobotBusy", err)
	}
}

func TestOperatorAssignChecksTheRules(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5", "HUM-01@20.5,3.5", "AMR-02@30.5,3.5")
	r.do(func() { r.m.auto = false })
	id := r.queue(dispatch.KindMoveTote, "P2")
	r.fleet.set("AMR-02", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.Battery.SOC = 20 })
	ctx := context.Background()
	cases := []struct {
		robot   string
		version int
		err     error
		reason  string
	}{
		{"HUM-01", 1, ErrRejected, "can't do MOVE_TOTE"},
		{"AMR-02", 1, ErrRejected, "needs charging"},
		{"AMR-99", 1, ErrNotFound, "AMR-99"},
		{"AMR-01", 7, ErrConflict, "refresh"},
		{"AMR-01", 1, nil, ""},
		{"AMR-01", 2, ErrRefused, "already assigned to AMR-01"},
	}
	for _, c := range cases {
		_, err := r.m.Assign(ctx, id, c.robot, c.version, "Ben")
		if !errors.Is(err, c.err) || (err != nil && !strings.Contains(err.Error(), c.reason)) {
			t.Errorf("assign to %s v%d: err = %v, want %v (%q)", c.robot, c.version, err, c.err, c.reason)
		}
	}
	// Reassign: the first robot is told to drop it, the second gets it.
	r.fleet.set("AMR-02", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.Battery.SOC = 70 })
	if _, err := r.m.Assign(ctx, id, "AMR-02", r.task(id).Version, "Ben"); err != nil {
		t.Fatal(err)
	}
	cmds := r.cmds()
	if len(cmds) != 3 || cmds[1].Kind != "CANCEL_TASK" || cmds[1].RobotID != "AMR-01" || cmds[2].RobotID != "AMR-02" {
		t.Errorf("commands = %+v", cmds)
	}
}

// Commands to one robot are published in the order they were issued, even when the broker is
// slow for the first one.
func TestCommandsToOneRobotStayInOrder(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5")
	r.pub.mu.Lock()
	r.pub.delay = map[string]time.Duration{"PAUSE": 30 * time.Millisecond}
	r.pub.mu.Unlock()
	for _, kind := range []string{"PAUSE", "RESUME"} {
		if _, err := r.m.Command(context.Background(), "AMR-01", kind, "Ben"); err != nil {
			t.Fatal(err)
		}
	}
	r.cmds()
	var got []string
	for _, c := range r.pub.commands() { // in the order the broker received them
		got = append(got, c.Kind)
	}
	if strings.Join(got, " ") != "PAUSE RESUME" {
		t.Errorf("robot received %v", got)
	}
}

func TestCommands(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5", "AMR-02@30.5,3.5")
	ctx := context.Background()
	c, err := r.m.Command(ctx, "AMR-01", "PAUSE", "Ben")
	if err != nil || c.Status != "issued" || c.Operator != "Ben" {
		t.Fatalf("command = %+v, %v", c, err)
	}
	r.ack("AMR-01", "accepted", "")
	r.do(func() {
		if got := r.m.commands[0].Status; got != "accepted" {
			t.Errorf("status = %s, want accepted", got)
		}
	})
	// No answer: timed out after 10 s.
	if _, err := r.m.Command(ctx, "AMR-01", "RESUME", "Ben"); err != nil {
		t.Fatal(err)
	}
	r.advance(11 * time.Second)
	r.do(func() {
		if got := r.m.commands[1].Status; got != "timed_out" {
			t.Errorf("status = %s, want timed_out", got)
		}
	})
	// Refused up front.
	r.fleet.set("AMR-02", func(_ *telemetry.Telemetry, fr *fleet.Robot) { fr.Online = false })
	if _, err := r.m.Command(ctx, "AMR-02", "PAUSE", "Ben"); !errors.Is(err, ErrRefused) {
		t.Errorf("offline robot: err = %v, want ErrRefused", err)
	}
	if _, err := r.m.Command(ctx, "AMR-01", "CANCEL_TASK", "Ben"); !errors.Is(err, ErrRefused) {
		t.Errorf("no task: err = %v, want ErrRefused", err)
	}
}

func TestCommandsThatChangeTasks(t *testing.T) {
	ctx := context.Background()
	setup := func(t *testing.T) (*rig, string) {
		r := newRig(t, "AMR-01@12.5,8.5")
		id := r.queue(dispatch.KindMoveTote, "P2")
		r.advance(2 * time.Second)
		r.ack("AMR-01", "accepted", "")
		r.running("AMR-01", id)
		r.do(func() { r.m.auto = false })
		return r, id
	}
	t.Run("cancel task", func(t *testing.T) {
		r, id := setup(t)
		c, err := r.m.Command(ctx, "AMR-01", "CANCEL_TASK", "Ben")
		if err != nil || c.Kind != "CANCEL_TASK" || deref(c.TaskID) != id {
			t.Fatalf("command %+v, %v", c, err)
		}
		if got := r.task(id); got.Status != dispatch.StatusCancelled {
			t.Errorf("task %s", got.Status)
		}
	})
	t.Run("e-stop gives the task back", func(t *testing.T) {
		r, id := setup(t)
		if _, err := r.m.Command(ctx, "AMR-01", "ESTOP", "Ben"); err != nil {
			t.Fatal(err)
		}
		if got := r.task(id); got.Status != dispatch.StatusQueued || deref(got.Reason) != "AMR-01 e-stopped by Ben" {
			t.Errorf("task %+v", got)
		}
	})
	t.Run("return to dock requeues the task and sends a charge", func(t *testing.T) {
		r, id := setup(t)
		c, err := r.m.Command(ctx, "AMR-01", "RETURN_TO_DOCK", "Ben")
		if err != nil || c.Kind != "RETURN_TO_DOCK" {
			t.Fatalf("command %+v, %v", c, err)
		}
		if got := r.task(id); got.Status != dispatch.StatusQueued {
			t.Errorf("old task %s", got.Status)
		}
		charge := r.task(deref(c.TaskID))
		if charge.Kind != dispatch.KindCharge || status(charge) != "assigned>AMR-01" || charge.CreatedBy != "Ben" {
			t.Errorf("charge task %+v", charge)
		}
		sent := r.cmds()
		if last := sent[len(sent)-1]; last.Task == nil || last.Task.UntilSOC == nil || *last.Task.UntilSOC != 90 {
			t.Errorf("RETURN_TO_DOCK must carry the charge task: %+v", last)
		}
		if _, err := r.m.Command(ctx, "AMR-01", "RETURN_TO_DOCK", "Ben"); !errors.Is(err, ErrRefused) {
			t.Errorf("second return to dock: %v", err)
		}
	})
	t.Run("cancel from the queue view needs the current version", func(t *testing.T) {
		r, id := setup(t)
		if _, err := r.m.Cancel(ctx, id, 1, "Ben"); !errors.Is(err, ErrConflict) {
			t.Errorf("stale cancel: %v", err)
		}
		got, err := r.m.Cancel(ctx, id, r.task(id).Version, "Ben")
		if err != nil || got.Status != dispatch.StatusCancelled {
			t.Fatalf("%+v, %v", got, err)
		}
		if last := r.cmds()[len(r.cmds())-1]; last.Kind != "CANCEL_TASK" || deref(last.TaskID) != id {
			t.Errorf("robot not told: %+v", last)
		}
	})
}

func TestRejectedOrUnansweredAssignmentGoesBack(t *testing.T) {
	for _, c := range []struct {
		name, reason string
		answer       func(r *rig)
	}{
		{"rejected", "AMR-01 rejected it: robot is paused", func(r *rig) { r.ack("AMR-01", "rejected", "robot is paused") }},
		{"no answer", "no answer from AMR-01", func(r *rig) { r.advance(11 * time.Second) }},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, "AMR-01@12.5,8.5")
			id := r.queue(dispatch.KindMoveTote, "P2")
			r.advance(2 * time.Second)
			r.do(func() { r.m.auto = false })
			c.answer(r)
			if got := r.task(id); got.Status != dispatch.StatusQueued || deref(got.Reason) != c.reason {
				t.Errorf("got %s %q, want queued %q", got.Status, deref(got.Reason), c.reason)
			}
		})
	}
}

// A task that keeps failing on its own is failed after MaxAttempts, not requeued forever.
func TestTaskFailsAfterMaxAttempts(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5")
	id := r.queue(dispatch.KindMoveTote, "P2")
	want := []struct {
		status, reason string
		requeues       int
	}{
		{dispatch.StatusQueued, "AMR-01: blocked by traffic", 1},
		{dispatch.StatusQueued, "AMR-01: blocked by traffic", 2},
		{dispatch.StatusFailed, "gave up after 3 attempts (last: AMR-01: blocked by traffic)", 2},
	}
	for attempt, w := range want {
		r.advance(2 * time.Second) // dispatch
		r.ack("AMR-01", "accepted", "")
		r.running("AMR-01", id)
		r.do(func() { r.m.auto = false }) // look at the task before the next round re-dispatches it
		r.report("AMR-01", id, "failed", "blocked by traffic")
		r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State, t.TaskID = "IDLE", nil })
		got := r.task(id)
		if got.Status != w.status || deref(got.Reason) != w.reason || got.Requeues != w.requeues {
			t.Fatalf("attempt %d: %s %q requeues %d, want %s %q requeues %d", attempt+1,
				got.Status, deref(got.Reason), got.Requeues, w.status, w.reason, w.requeues)
		}
		r.do(func() { r.m.auto = true })
	}
}

func TestStrayTaskIsCancelled(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5")
	r.running("AMR-01", "T-0999") // e.g. a late accept after the server gave the task away
	r.advance(2 * time.Second)    // could be stale telemetry from just before a "done": wait
	if len(r.cmds()) != 0 {
		t.Fatal("cancelled a possibly stale report")
	}
	r.advance(4 * time.Second) // still reporting it 6 s later: cancel
	r.advance(2 * time.Second) // and not again within 15 s
	cmds := r.cmds()
	if len(cmds) != 1 || cmds[0].Kind != "CANCEL_TASK" || deref(cmds[0].TaskID) != "T-0999" {
		t.Errorf("commands = %+v", cmds)
	}
}

func TestChargingAndAlarms(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5")
	r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.Battery.SOC = 25 })
	r.advance(2 * time.Second)
	cmds := r.cmds()
	if len(cmds) != 1 || cmds[0].Task == nil || cmds[0].Task.Kind != dispatch.KindCharge {
		t.Fatalf("want a charge assignment, got %+v", cmds)
	}
	r.do(func() {
		v := r.m.View()
		held := 0
		for _, ch := range v.Chargers {
			if ch.RobotID != nil && *ch.RobotID == "AMR-01" {
				held++
			}
		}
		if len(v.Chargers) != 6 || held != 1 {
			t.Errorf("chargers = %+v", v.Chargers)
		}
	})

	// TASK_LATE: a task running more than twice its estimate.
	r2 := newRig(t, "AMR-01@12.5,8.5")
	id := r2.queue(dispatch.KindMoveTote, "P2")
	r2.advance(2 * time.Second)
	r2.ack("AMR-01", "accepted", "")
	r2.running("AMR-01", id)
	est := time.Duration(*r2.task(id).EstimateS * float64(time.Second))
	r2.advance(est)
	if r2.alarms.get("AMR-01", alarms.TaskLate) != alarms.OK {
		t.Error("TASK_LATE before 2x the estimate")
	}
	r2.advance(est + 2*time.Second)
	if r2.alarms.get("AMR-01", alarms.TaskLate) != alarms.Yellow {
		t.Error("no TASK_LATE after 2x the estimate")
	}
	r2.report("AMR-01", id, "done", "")
	r2.advance(time.Second)
	if r2.alarms.get("AMR-01", alarms.TaskLate) != alarms.OK {
		t.Error("TASK_LATE must clear when the task finishes")
	}

	// Not late if the robot isn't running it: e.g. right after a server restart, a task
	// reloaded from the database is long past its estimate but the robot has dropped it.
	// Recovery requeues it; it must not raise TASK_LATE on the way.
	r3 := newRig(t, "AMR-01@12.5,8.5")
	id3 := r3.queue(dispatch.KindMoveTote, "P2")
	r3.advance(2 * time.Second)
	r3.ack("AMR-01", "accepted", "")
	est3 := time.Duration(*r3.task(id3).EstimateS * float64(time.Second))
	r3.advance(3 * est3) // one round after a long gap; the robot reports no task
	if r3.alarms.get("AMR-01", alarms.TaskLate) != alarms.OK {
		t.Error("TASK_LATE for a task the robot isn't running")
	}
}

func TestNoChargerAlarmAndSharing(t *testing.T) {
	// Six robots on the six docks, one more needing charge.
	robots := []string{"AMR-09@12.5,8.5"}
	for i := 1; i <= 6; i++ {
		robots = append(robots, "AMR-0"+itoa(i)+"@3.5,"+itoa(8+i)+".5")
	}
	r := newRig(t, robots...)
	for i := 1; i <= 6; i++ {
		id := "AMR-0" + itoa(i)
		r.fleet.set(id, func(t *telemetry.Telemetry, _ *fleet.Robot) { t.Battery.SOC = 20 })
	}
	r.advance(2 * time.Second) // all six get a dock
	for i := 1; i <= 6; i++ {
		id := "AMR-0" + itoa(i)
		r.ack(id, "accepted", "")
		var task string
		r.do(func() { task = r.m.byRobot[id] })
		r.fleet.set(id, func(t *telemetry.Telemetry, _ *fleet.Robot) {
			t.State, t.Battery.SOC, t.TaskID = "CHARGING", 60, &task
		})
	}
	r.fleet.set("AMR-09", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.Battery.SOC = 22 })
	r.advance(2 * time.Second)
	r.do(func() {
		if q := r.m.View().ChargeQueue; len(q) != 1 || q[0] != "AMR-09" {
			t.Errorf("charge queue = %v", q)
		}
	})
	r.advance(NoChargerAfter)
	if r.alarms.get("AMR-09", alarms.NoCharger) != alarms.Yellow {
		t.Error("no NO_CHARGER after 5 min waiting")
	}
	// One robot reaches 80 %: it gives up its dock to AMR-09.
	r.fleet.set("AMR-03", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.Battery.SOC = 82 })
	r.advance(2 * time.Second)
	cmds := r.cmds()
	var released, sent bool
	for _, c := range cmds {
		released = released || (c.RobotID == "AMR-03" && c.Kind == "CANCEL_TASK")
		sent = sent || (c.RobotID == "AMR-09" && c.Task != nil && c.Task.Kind == dispatch.KindCharge)
	}
	if !released {
		t.Error("AMR-03 should give up its dock")
	}
	// AMR-03's dock frees this round; AMR-09 gets it in the next one.
	r.advance(2 * time.Second)
	for _, c := range r.cmds() {
		sent = sent || (c.RobotID == "AMR-09" && c.Task != nil && c.Task.Kind == dispatch.KindCharge)
	}
	if !sent {
		t.Error("AMR-09 should get the freed dock")
	}
	if r.alarms.get("AMR-09", alarms.NoCharger) != alarms.OK {
		t.Error("NO_CHARGER must clear once it has a dock")
	}
}

func TestRestartKeepsTasks(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5")
	id := r.queue(dispatch.KindMoveTote, "P1")
	r.advance(2 * time.Second)
	r.ack("AMR-01", "accepted", "")

	// A second manager on the same repo (a restarted server) picks up where it left off.
	m2 := NewManager(Config{Planner: r.m.cfg.Planner, Repo: r.repo, Fleet: r.fleet, Publish: r.pub,
		Log: r.m.cfg.Log, Now: r.clock, Every: time.Hour})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() { _ = m2.Run(ctx) }()
	for !m2.Ready() {
		time.Sleep(time.Millisecond)
	}
	var got dispatch.Task
	var next int
	_ = m2.call(ctx, func() error { got, next = *m2.tasks[id], m2.nextTask; return nil })
	if status(got) != "in_progress>AMR-01" || next != 1 {
		t.Errorf("after restart: %s, next id %d", status(got), next)
	}
	if v := m2.View(); len(v.Tasks) != 1 || v.Tasks[0].ID != id {
		t.Errorf("view after restart: %+v", v.Tasks)
	}
}

// A server restart loses the commands in flight (they live in memory). An assigned task whose
// command was lost must not wait forever: it goes back to the queue if the robot isn't running
// it, or on to in progress if it is (the ack was what got lost).
func TestRestartWithAssignmentInFlight(t *testing.T) {
	cases := []struct {
		name    string
		running bool
		after   time.Duration
		want    string
	}{
		{"robot never got it: back to the queue after the grace period", false, 13 * time.Second, "queued>"},
		{"still within the grace period", false, 6 * time.Second, "assigned>AMR-01"},
		{"robot accepted before the restart: in progress", true, 2 * time.Second, "in_progress>AMR-01"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, "AMR-01@12.5,8.5")
			id := r.queue(dispatch.KindMoveTote, "P1")
			r.advance(2 * time.Second) // assigned, command sent, no ack yet
			if c.running {
				r.running("AMR-01", id)
			}
			m2 := NewManager(Config{Planner: r.m.cfg.Planner, Repo: r.repo, Fleet: r.fleet, Publish: r.pub,
				Log: r.m.cfg.Log, Now: r.clock, Every: time.Hour})
			go func() { _ = m2.Run(r.ctx) }()
			for !m2.Ready() {
				time.Sleep(time.Millisecond)
			}
			r.m = m2 // the rig now drives the restarted manager
			for step := time.Duration(0); step < c.after; step += 2 * time.Second {
				r.advance(2 * time.Second)
			}
			got := r.task(id)
			// Auto-dispatch would hand a requeued task straight back to AMR-01; that it was
			// requeued at all shows in the count.
			if s := status(got); s != c.want && !(c.want == "queued>" && got.Requeues == 1) {
				t.Errorf("got %s (requeues %d), want %s", s, got.Requeues, c.want)
			}
		})
	}
}

func TestViewMatchesContract(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5", "AMR-02@30.5,3.5")
	r.queue(dispatch.KindMoveTote, "P2")
	r.queue(dispatch.KindMoveTote, "P1")
	r.advance(2 * time.Second)
	r.ack("AMR-01", "rejected", "robot is paused")
	if _, err := r.m.Command(context.Background(), "AMR-02", "PAUSE", "Ben"); err != nil {
		t.Fatal(err)
	}
	r.do(func() {})
	schema := contracttest.Schema(t, "ws.schema.json")
	contracttest.ValidateValue(t, schema, map[string]any{"type": "dispatch", "server_time": 1, "dispatch": r.m.View()})
	contracttest.ValidateValue(t, contracttest.Schema(t, "task.schema.json"), r.m.View().Tasks[0])
}

func TestGenerator(t *testing.T) {
	s, err := site.Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	run := func(seed uint64, minutes int, d Demand) []Spec {
		g := NewGenerator(s, seed, t0)
		var out []Spec
		for sec := 0; sec < minutes*60; sec += 2 {
			out = append(out, g.Tick(t0.Add(time.Duration(sec)*time.Second), 2*time.Second, d)...)
		}
		return out
	}
	demand := func(w float64) Demand {
		return Demand{Capable: map[string]int{dispatch.KindMoveTote: 24, dispatch.KindPick: 6},
			Queued: map[string]int{}, Load: map[string]int{}, Workload: w}
	}
	a, b := run(7, 30, demand(1)), run(7, 30, demand(1))
	if len(a) != len(b) || a[10] != b[10] {
		t.Error("the same seed must give the same orders")
	}
	count := map[string]int{}
	waves, p1 := 0, 0
	for _, s := range a {
		count[s.Kind]++
		if s.Wave {
			waves++
		}
		if s.Priority == "P1" {
			p1++
		}
		if s.Kind == dispatch.KindPick && !strings.HasPrefix(s.Dropoff.Label, "PS-") ||
			s.Kind == dispatch.KindMoveTote && !strings.HasPrefix(s.Dropoff.Label, "PK-") {
			t.Fatalf("wrong station: %+v", s)
		}
	}
	// 24 AMRs at 50 % on 95 s cycles: ~7.6 a minute, plus ~1.9 from waves. Loose bounds.
	perMin := float64(count[dispatch.KindMoveTote]) / 30
	if perMin < 7 || perMin > 13 || count[dispatch.KindPick] < 30 || waves == 0 || p1 == 0 {
		t.Errorf("tote %.1f/min, picks %d, wave orders %d, P1 %d", perMin, count[dispatch.KindPick], waves, p1)
	}
	if more := run(7, 30, demand(2)); len(more) < len(a)*3/2 {
		t.Errorf("workload 2 gave %d orders vs %d", len(more), len(a))
	}
	if none := run(7, 30, demand(0)); len(none) != 0 {
		t.Errorf("workload 0 gave %d orders", len(none))
	}
	full := demand(1)
	full.Queued[dispatch.KindMoveTote] = 48 // already at the backlog cap
	for _, s := range run(7, 10, full) {
		if s.Kind == dispatch.KindMoveTote {
			t.Fatal("generated past the backlog cap")
		}
	}
	// Orders spread across stations.
	stations := map[string]int{}
	for _, s := range a {
		stations[s.Dropoff.Label]++
	}
	if len(stations) != 8 {
		t.Errorf("stations used: %v", stations)
	}
}
