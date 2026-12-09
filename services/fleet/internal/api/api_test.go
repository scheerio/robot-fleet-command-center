package api

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dbtest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/tasks"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

type rig struct {
	h         http.Handler
	stats     *ingest.Stats
	engine    *alarms.Engine
	published [][]byte
	now       time.Time
	pubErr    error
	events    []history.Event
	hist      History
	ready     bool
	tasks     *fakeTasks
}

// fakeTasks records what the API asked the task manager and answers with err.
type fakeTasks struct {
	calls []string
	err   error
}

func (f *fakeTasks) Assign(_ context.Context, task, robot string, v int, op string) (dispatch.Task, error) {
	f.calls = append(f.calls, fmt.Sprintf("assign %s %s v%d %s", task, robot, v, op))
	return dispatch.Task{ID: task}, f.err
}
func (f *fakeTasks) Cancel(_ context.Context, task string, v int, op string) (dispatch.Task, error) {
	f.calls = append(f.calls, fmt.Sprintf("cancel %s v%d %s", task, v, op))
	return dispatch.Task{ID: task}, f.err
}
func (f *fakeTasks) Command(_ context.Context, robot, kind, op string) (tasks.Command, error) {
	f.calls = append(f.calls, fmt.Sprintf("command %s %s %s", robot, kind, op))
	return tasks.Command{ID: "C-0001", RobotID: robot, Kind: kind, Status: "issued", Operator: op}, f.err
}
func (f *fakeTasks) SetAutoDispatch(_ context.Context, on bool, op string) error {
	f.calls = append(f.calls, fmt.Sprintf("auto %v %s", on, op))
	return f.err
}
func (f *fakeTasks) SetWorkload(_ context.Context, w float64, op string) error {
	f.calls = append(f.calls, fmt.Sprintf("workload %g %s", w, op))
	return f.err
}

func newRig(t *testing.T, demo bool) *rig {
	t.Helper()
	s, err := site.Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	r := &rig{stats: ingest.NewStats(), engine: alarms.NewEngine(s), now: time.UnixMilli(1_800_000_000_000),
		tasks: &fakeTasks{}}
	r.h = NewHandler(Deps{
		Stats: r.stats, BrokerUp: func() bool { return true }, Alarms: r.engine, Demo: demo,
		PublishFault: func(b []byte) error { r.published = append(r.published, b); return r.pubErr },
		Log:          slog.New(slog.NewTextHandler(io.Discard, nil)), Now: func() time.Time { return r.now },
		History: historyFunc(func() History { return r.hist }), HistoryReady: func() bool { return r.ready },
		RecordEvent: func(e history.Event) { r.events = append(r.events, e) },
		Tasks:       r.tasks,
	})
	return r
}

func (r *rig) do(method, path, body string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	r.h.ServeHTTP(rec, httptest.NewRequest(method, path, strings.NewReader(body)))
	return rec
}

func TestHealth(t *testing.T) {
	if rec := newRig(t, false).do("GET", "/health", ""); rec.Code != http.StatusOK {
		t.Fatalf("status %d", rec.Code)
	}
}

func TestStatusBeforeAndAfterTelemetry(t *testing.T) {
	r := newRig(t, false)
	var before StatusResponse
	_ = json.Unmarshal(r.do("GET", "/api/status", "").Body.Bytes(), &before)
	if before.MQTT != "connected" || before.RobotsSeen != 0 || before.LastTelemetryAt != nil {
		t.Errorf("before = %+v", before)
	}
	r.stats.Record("AMR-01", time.UnixMilli(5000), time.Time{})
	var after StatusResponse
	_ = json.Unmarshal(r.do("GET", "/api/status", "").Body.Bytes(), &after)
	if after.RobotsSeen != 1 || after.LastTelemetryAt == nil || *after.LastTelemetryAt != 5000 {
		t.Errorf("after = %+v", after)
	}
}

func TestStatusRejectsWrongMethod(t *testing.T) {
	if rec := newRig(t, false).do("POST", "/api/status", ""); rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST status = %d, want 405", rec.Code)
	}
}

func TestAck(t *testing.T) {
	cases := []struct {
		name, path, body string
		want             int
	}{
		{"acknowledges", "/api/alarms/AL-0001/ack", `{"operator":"Ben"}`, http.StatusNoContent},
		{"unknown alarm", "/api/alarms/AL-9999/ack", `{"operator":"Ben"}`, http.StatusNotFound},
		{"unknown incident", "/api/incidents/IN-9999/ack", `{"operator":"Ben"}`, http.StatusNotFound},
		{"missing operator", "/api/alarms/AL-0001/ack", `{}`, http.StatusBadRequest},
		{"blank operator", "/api/alarms/AL-0001/ack", `{"operator":"  "}`, http.StatusBadRequest},
		{"operator too long", "/api/alarms/AL-0001/ack", `{"operator":"` + strings.Repeat("x", 41) + `"}`, http.StatusBadRequest},
		{"unknown field", "/api/alarms/AL-0001/ack", `{"operator":"Ben","admin":true}`, http.StatusBadRequest},
		{"not JSON", "/api/alarms/AL-0001/ack", `operator=Ben`, http.StatusBadRequest},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, false)
			low := telemetry.Telemetry{RobotID: "AMR-01", State: "IDLE", Battery: telemetry.Battery{SOC: 5, Temp: 30},
				MotorTempMax: 40, WifiRSSI: -60, LocConfidence: 0.97, ErrorCodes: []string{}}
			r.engine.OnTelemetry(low, r.now)
			if rec := r.do("POST", c.path, c.body); rec.Code != c.want {
				t.Errorf("status = %d, want %d (%s)", rec.Code, c.want, rec.Body)
			}
		})
	}
}

func TestFaults(t *testing.T) {
	cases := []struct {
		name, body string
		demo       bool
		want       int
	}{
		{"zone fault", `{"fault":"AP_FAILURE","zone":"A"}`, true, http.StatusAccepted},
		{"robot fault", `{"fault":"MOTOR_OVERHEAT","robot_id":"AMR-07"}`, true, http.StatusAccepted},
		{"random target", `{"fault":"ROBOT_CRASH"}`, true, http.StatusAccepted},
		{"unknown fault", `{"fault":"SELF_DESTRUCT"}`, true, http.StatusBadRequest},
		{"bad robot id", `{"fault":"BUMPER_ESTOP","robot_id":"../../etc"}`, true, http.StatusBadRequest},
		{"bad zone", `{"fault":"AP_FAILURE","zone":"SHIP"}`, true, http.StatusBadRequest},
		{"unknown field", `{"fault":"AP_FAILURE","speed":9}`, true, http.StatusBadRequest},
		{"endpoint doesn't exist outside demo mode", `{"fault":"AP_FAILURE"}`, false, http.StatusNotFound},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, c.demo)
			rec := r.do("POST", "/api/demo/faults", c.body)
			if rec.Code != c.want {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, c.want, rec.Body)
			}
			if c.want == http.StatusAccepted {
				// What goes to the simulator must match the shared contract.
				contracttest.Validate(t, contracttest.Schema(t, "fault.schema.json"), r.published[0])
			} else if len(r.published) != 0 {
				t.Error("a rejected request must not reach the simulator")
			}
		})
	}
}

func TestFaultRateLimitAndBrokerDown(t *testing.T) {
	r := newRig(t, true)
	body := `{"fault":"BUMPER_ESTOP"}`
	if rec := r.do("POST", "/api/demo/faults", body); rec.Code != http.StatusAccepted {
		t.Fatal(rec.Code)
	}
	if rec := r.do("POST", "/api/demo/faults", body); rec.Code != http.StatusTooManyRequests {
		t.Errorf("second fault within 1 s = %d, want 429", rec.Code)
	}
	r.now = r.now.Add(FaultCooldown)
	r.pubErr = errors.New("not connected")
	if rec := r.do("POST", "/api/demo/faults", body); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("broker down = %d, want 503", rec.Code)
	}
}

func TestContractFixturesDecode(t *testing.T) {
	var a AckRequest
	var f FaultRequest
	if err := json.Unmarshal(contracttest.Fixture(t, "ack.json"), &a); err != nil || a.Operator == "" {
		t.Errorf("ack fixture: %v %+v", err, a)
	}
	if err := json.Unmarshal(contracttest.Fixture(t, "fault.ap.json"), &f); err != nil || f.Fault != "AP_FAILURE" {
		t.Errorf("fault fixture: %v %+v", err, f)
	}
}

func TestFaultListMatchesContract(t *testing.T) {
	schema := contracttest.Schema(t, "fault.schema.json")
	for _, f := range Faults {
		contracttest.ValidateValue(t, schema, map[string]any{"fault": f})
	}
}

// historyFunc lets a test swap the history store after the handler is built.
type historyFunc func() History

func (f historyFunc) RobotHistory(ctx context.Context, id string, w time.Duration, to time.Time) (*history.History, error) {
	return f().RobotHistory(ctx, id, w, to)
}
func (f historyFunc) FleetKPIs(ctx context.Context, w time.Duration, now time.Time) (*history.KPIs, error) {
	return f().FleetKPIs(ctx, w, now)
}
func (f historyFunc) Replay(ctx context.Context, from, to time.Time) (*history.Replay, error) {
	return f().Replay(ctx, from, to)
}
func (f historyFunc) Audit(ctx context.Context, limit int, robot string, operatorOnly bool) (*history.AuditLog, error) {
	return f().Audit(ctx, limit, robot, operatorOnly)
}

type fakeHistory struct {
	window time.Duration
	audit  string
	replay string
}

func (f *fakeHistory) Replay(_ context.Context, from, to time.Time) (*history.Replay, error) {
	f.replay = fmt.Sprintf("%d-%d", from.UnixMilli(), to.UnixMilli())
	return &history.Replay{From: from.UnixMilli(), To: to.UnixMilli(), Robots: []history.ReplayTrack{},
		Markers: []history.ReplayMarker{}}, nil
}

func (f *fakeHistory) RobotHistory(_ context.Context, id string, w time.Duration, to time.Time) (*history.History, error) {
	f.window = w
	return &history.History{RobotID: id}, nil
}
func (f *fakeHistory) FleetKPIs(_ context.Context, w time.Duration, _ time.Time) (*history.KPIs, error) {
	f.window = w
	return &history.KPIs{WindowMinutes: int(w.Minutes())}, nil
}
func (f *fakeHistory) Audit(_ context.Context, limit int, robot string, operatorOnly bool) (*history.AuditLog, error) {
	f.audit = fmt.Sprintf("%d %s %v", limit, robot, operatorOnly)
	return &history.AuditLog{Entries: []history.AuditEntry{}}, nil
}

func TestHistoryEndpointsValidateInput(t *testing.T) {
	cases := []struct {
		name, path string
		ready      bool
		want       int
		window     time.Duration
	}{
		{"default window", "/api/robots/AMR-01/history", true, http.StatusOK, time.Hour},
		{"24 h", "/api/robots/HUM-02/history?minutes=1440", true, http.StatusOK, 24 * time.Hour},
		{"too long", "/api/robots/AMR-01/history?minutes=1441", true, http.StatusBadRequest, 0},
		{"too short", "/api/robots/AMR-01/history?minutes=1", true, http.StatusBadRequest, 0},
		{"not a number", "/api/robots/AMR-01/history?minutes=lots", true, http.StatusBadRequest, 0},
		{"bad robot id", "/api/robots/AMR-01%3B/history", true, http.StatusBadRequest, 0},
		{"database not ready", "/api/robots/AMR-01/history", false, http.StatusServiceUnavailable, 0},
		{"kpis default", "/api/kpis", true, http.StatusOK, time.Hour},
		{"kpis 5 min", "/api/kpis?minutes=5", true, http.StatusOK, 5 * time.Minute},
		{"kpis not ready", "/api/kpis", false, http.StatusServiceUnavailable, 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, false)
			fake := &fakeHistory{}
			r.hist, r.ready = fake, c.ready
			rec := r.do("GET", c.path, "")
			if rec.Code != c.want || fake.window != c.window {
				t.Errorf("status = %d, window = %v; want %d, %v (%s)", rec.Code, fake.window, c.want, c.window, rec.Body)
			}
		})
	}
}

func TestInjectedFaultIsRecorded(t *testing.T) {
	r := newRig(t, true)
	r.do("POST", "/api/demo/faults", `{"fault":"MOTOR_OVERHEAT","robot_id":"AMR-07"}`)
	if len(r.events) != 1 || r.events[0].Kind != "fault.injected" || r.events[0].RobotID != "AMR-07" {
		t.Errorf("events = %+v", r.events)
	}
}

// Against a real TimescaleDB: the responses match the shared contracts.
func TestHistoryResponsesMatchContracts(t *testing.T) {
	pool := dbtest.New(t, func(ctx context.Context, p *pgxpool.Pool) error {
		_, err := history.Migrate(ctx, p)
		return err
	})
	ctx := context.Background()
	w := history.NewWriter(pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	r := newRig(t, false)
	r.hist, r.ready = history.NewQueries(pool), true
	r.now = time.Now()
	for i := range 120 {
		tel := telemetry.Telemetry{RobotID: "AMR-01", Model: "AMR", T: r.now.Add(time.Duration(i-120) * time.Second).UnixMilli(),
			State: "NAVIGATING", Speed: 1.2, Battery: telemetry.Battery{SOC: 70, Temp: 30}, MotorTempMax: 45,
			WifiRSSI: -61, LocConfidence: 0.97, ErrorCodes: []string{}}
		w.Add(tel)
	}
	w.Flush(ctx)

	for _, c := range []struct{ path, schema string }{
		{"/api/robots/AMR-01/history?minutes=15", "history.schema.json"},
		{"/api/robots/AMR-01/history?minutes=1440", "history.schema.json"},
		{"/api/robots/AMR-99/history", "history.schema.json"}, // no data: empty arrays, not nulls
		{"/api/kpis", "kpis.schema.json"},
	} {
		rec := r.do("GET", c.path, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", c.path, rec.Code, rec.Body)
		}
		contracttest.Validate(t, contracttest.Schema(t, c.schema), rec.Body.Bytes())
	}
}

func TestTaskAndCommandRequests(t *testing.T) {
	cases := []struct {
		name, method, path, body string
		demo                     bool
		code                     int
		call                     string // what the task manager was asked ("" = nothing)
	}{
		{"assign", "POST", "/api/tasks/T-0042/assign", `{"operator":" Ben ","version":3,"robot_id":"AMR-07"}`, false, 200, "assign T-0042 AMR-07 v3 Ben"},
		{"assign needs a robot", "POST", "/api/tasks/T-0042/assign", `{"operator":"Ben","version":3}`, false, 400, ""},
		{"assign needs the version seen", "POST", "/api/tasks/T-0042/assign", `{"operator":"Ben","robot_id":"AMR-07"}`, false, 400, ""},
		{"bad task id", "POST", "/api/tasks/42/assign", `{"operator":"Ben","version":1,"robot_id":"AMR-07"}`, false, 400, ""},
		{"no operator", "POST", "/api/tasks/T-0042/cancel", `{"operator":"","version":1}`, false, 400, ""},
		{"cancel", "POST", "/api/tasks/T-0042/cancel", `{"operator":"Ben","version":1}`, false, 200, "cancel T-0042 v1 Ben"},
		{"cancel takes no robot", "POST", "/api/tasks/T-0042/cancel", `{"operator":"Ben","version":1,"robot_id":"AMR-07"}`, false, 400, ""},
		{"pause", "POST", "/api/robots/AMR-07/commands", `{"operator":"Ben","command":"PAUSE"}`, false, 202, "command AMR-07 PAUSE Ben"},
		{"unknown command", "POST", "/api/robots/AMR-07/commands", `{"operator":"Ben","command":"SELF_DESTRUCT"}`, false, 400, ""},
		{"assign is not an operator command", "POST", "/api/robots/AMR-07/commands", `{"operator":"Ben","command":"ASSIGN_TASK"}`, false, 400, ""},
		{"clear e-stop needs the typed robot id", "POST", "/api/robots/AMR-07/commands", `{"operator":"Ben","command":"CLEAR_ESTOP","confirm":"AMR-01"}`, false, 400, ""},
		{"clear e-stop confirmed", "POST", "/api/robots/AMR-07/commands", `{"operator":"Ben","command":"CLEAR_ESTOP","confirm":"AMR-07"}`, false, 202, "command AMR-07 CLEAR_ESTOP Ben"},
		{"pause auto-dispatch", "POST", "/api/dispatch", `{"operator":"Ben","auto_dispatch":false}`, false, 204, "auto false Ben"},
		{"workload outside demo mode", "POST", "/api/dispatch", `{"operator":"Ben","workload":2}`, false, 403, ""},
		{"workload in demo mode", "POST", "/api/dispatch", `{"operator":"Ben","workload":2}`, true, 204, "workload 2 Ben"},
		{"workload out of range", "POST", "/api/dispatch", `{"operator":"Ben","workload":9}`, true, 400, ""},
		{"dispatch needs something to do", "POST", "/api/dispatch", `{"operator":"Ben"}`, false, 400, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, c.demo)
			rec := r.do(c.method, c.path, c.body)
			if rec.Code != c.code {
				t.Fatalf("status %d (%s), want %d", rec.Code, rec.Body, c.code)
			}
			if got := strings.Join(r.tasks.calls, "; "); got != c.call {
				t.Errorf("task manager got %q, want %q", got, c.call)
			}
		})
	}
}

func TestTaskErrorsMapToStatuses(t *testing.T) {
	cases := []struct {
		err  error
		code int
		msg  string
	}{
		{fmt.Errorf("%w: task T-0042", tasks.ErrNotFound), 404, "not found: task T-0042"},
		{fmt.Errorf("%w: T-0042 changed (now version 4, you saw 3)", tasks.ErrConflict), 409, "changed"},
		{fmt.Errorf("%w: AMR-07 is offline", tasks.ErrRefused), 409, "AMR-07 is offline"},
		{fmt.Errorf("%w: AMR-07 needs charging", tasks.ErrRejected), 422, "AMR-07 needs charging"},
		{tasks.ErrNotReady, 503, "not ready"},
	}
	for _, c := range cases {
		r := newRig(t, false)
		r.tasks.err = c.err
		rec := r.do("POST", "/api/tasks/T-0042/assign", `{"operator":"Ben","version":3,"robot_id":"AMR-07"}`)
		var body map[string]string
		_ = json.Unmarshal(rec.Body.Bytes(), &body)
		if rec.Code != c.code || !strings.Contains(body["error"], c.msg) || strings.HasPrefix(body["error"], "rejected") {
			t.Errorf("%v: got %d %q, want %d %q", c.err, rec.Code, body["error"], c.code, c.msg)
		}
	}
}

func TestAuditRequests(t *testing.T) {
	cases := []struct {
		query string
		code  int
		asked string
	}{
		{"", 200, "100  true"},
		{"?scope=all&limit=20&robot_id=AMR-07", 200, "20 AMR-07 false"},
		{"?scope=everyone", 400, ""},
		{"?limit=0", 400, ""},
		{"?robot_id=robot", 400, ""},
	}
	for _, c := range cases {
		r := newRig(t, false)
		fake := &fakeHistory{}
		r.hist, r.ready = fake, true
		if rec := r.do("GET", "/api/audit"+c.query, ""); rec.Code != c.code || fake.audit != c.asked {
			t.Errorf("%q: %d %q, want %d %q", c.query, rec.Code, fake.audit, c.code, c.asked)
		}
	}
}

func TestRequestFixturesDecode(t *testing.T) {
	for fixture, v := range map[string]any{"command-request.json": &CommandRequest{},
		"task-action.json": &TaskActionRequest{}, "dispatch-control.json": &DispatchControlRequest{}} {
		dec := json.NewDecoder(strings.NewReader(string(contracttest.Fixture(t, fixture))))
		dec.DisallowUnknownFields()
		if err := dec.Decode(v); err != nil {
			t.Errorf("%s: %v", fixture, err)
		}
	}
}

func TestReplayRequests(t *testing.T) {
	const from = 1_800_000_000_000
	cases := []struct {
		query string
		code  int
		asked string
	}{
		{fmt.Sprintf("?from=%d&to=%d", from, from+600_000), 200, fmt.Sprintf("%d-%d", from, from+600_000)},
		{fmt.Sprintf("?from=%d&to=%d", from, from+30*60_000), 200, fmt.Sprintf("%d-%d", from, from+30*60_000)},
		{fmt.Sprintf("?from=%d&to=%d", from, from+30*60_000+1), 400, ""}, // over 30 minutes
		{fmt.Sprintf("?from=%d&to=%d", from, from), 400, ""},
		{fmt.Sprintf("?from=%d", from), 400, ""},
		{"?from=yesterday&to=today", 400, ""},
	}
	for _, c := range cases {
		r := newRig(t, false)
		fake := &fakeHistory{}
		r.hist, r.ready = fake, true
		if rec := r.do("GET", "/api/replay"+c.query, ""); rec.Code != c.code || fake.replay != c.asked {
			t.Errorf("%q: %d %q, want %d %q (%s)", c.query, rec.Code, fake.replay, c.code, c.asked, rec.Body)
		}
	}
}

func TestReplayIsGzippedWhenAccepted(t *testing.T) {
	r := newRig(t, false)
	r.hist, r.ready = &fakeHistory{}, true
	req := httptest.NewRequest("GET", "/api/replay?from=1800000000000&to=1800000600000", nil)
	req.Header.Set("Accept-Encoding", "gzip, deflate")
	rec := httptest.NewRecorder()
	r.h.ServeHTTP(rec, req)
	if rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("headers = %v", rec.Header())
	}
	zr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatal(err)
	}
	var got history.Replay
	if err := json.NewDecoder(zr).Decode(&got); err != nil || got.To != 1800000600000 {
		t.Errorf("decoded %+v, %v", got, err)
	}
}
