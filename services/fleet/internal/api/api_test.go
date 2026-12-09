package api

import (
	"context"
	"encoding/json"
	"errors"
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
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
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
}

func newRig(t *testing.T, demo bool) *rig {
	t.Helper()
	s, err := site.Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	r := &rig{stats: ingest.NewStats(), engine: alarms.NewEngine(s), now: time.UnixMilli(1_800_000_000_000)}
	r.h = NewHandler(Deps{
		Stats: r.stats, BrokerUp: func() bool { return true }, Alarms: r.engine, Demo: demo,
		PublishFault: func(b []byte) error { r.published = append(r.published, b); return r.pubErr },
		Log:          slog.New(slog.NewTextHandler(io.Discard, nil)), Now: func() time.Time { return r.now },
		History: historyFunc(func() History { return r.hist }), HistoryReady: func() bool { return r.ready },
		RecordEvent: func(e history.Event) { r.events = append(r.events, e) },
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

type fakeHistory struct{ window time.Duration }

func (f *fakeHistory) RobotHistory(_ context.Context, id string, w time.Duration, to time.Time) (*history.History, error) {
	f.window = w
	return &history.History{RobotID: id}, nil
}
func (f *fakeHistory) FleetKPIs(_ context.Context, w time.Duration, _ time.Time) (*history.KPIs, error) {
	f.window = w
	return &history.KPIs{WindowMinutes: int(w.Minutes())}, nil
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
