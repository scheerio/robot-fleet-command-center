package hub

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// fakeBoard is an alarm board the test controls.
type fakeBoard struct {
	alarms  []alarms.Alarm
	changed bool
}

func (b *fakeBoard) Board() ([]alarms.Alarm, []alarms.Incident) {
	return append([]alarms.Alarm{}, b.alarms...), []alarms.Incident{}
}
func (b *fakeBoard) TakeChanged() bool { c := b.changed; b.changed = false; return c }

func cfg(origins ...string) Config { return Config{SiteID: "atx1", Demo: true, Origins: origins} }

func quietLog() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

func sample(id string, t int64) telemetry.Telemetry {
	return telemetry.Telemetry{RobotID: id, Model: "AMR", T: t, State: "IDLE",
		ErrorCodes: []string{}, Path: [][2]float64{}}
}

func dial(t *testing.T, srv *httptest.Server, origin string) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	opts := &websocket.DialOptions{HTTPHeader: http.Header{}}
	if origin != "" {
		opts.HTTPHeader.Set("Origin", origin)
	}
	return websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), opts)
}

func read(t *testing.T, c *websocket.Conn) map[string]any {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, data, err := c.Read(ctx)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	contracttest.Validate(t, contracttest.Schema(t, "ws.schema.json"), data)
	var m map[string]any
	_ = json.Unmarshal(data, &m)
	return m
}

func TestSnapshotThenDeltas(t *testing.T) {
	store := fleet.NewStore()
	store.ApplyTelemetry(sample("AMR-01", 1000), time.UnixMilli(1010))
	board := &fakeBoard{}
	h := New(store, board, cfg("localhost:5273"), quietLog())
	h.Flush() // the periodic flush that runs before anyone connects
	srv := httptest.NewServer(h)
	defer srv.Close()

	conn, _, err := dial(t, srv, "http://localhost:5273")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()

	snap := read(t, conn)
	if snap["type"] != "snapshot" || len(snap["robots"].([]any)) != 1 || len(snap["limits"].([]any)) != len(alarms.Limits) {
		t.Fatalf("first message = %v", snap)
	}

	store.ApplyTelemetry(sample("AMR-02", 2000), time.UnixMilli(2010))
	h.Flush()
	delta := read(t, conn)
	robots := delta["robots"].([]any)
	if delta["type"] != "robots" || len(robots) != 1 {
		t.Fatalf("delta = %v", delta)
	}
	if id := robots[0].(map[string]any)["telemetry"].(map[string]any)["robot_id"]; id != "AMR-02" {
		t.Errorf("delta robot = %v, want AMR-02 only", id)
	}

	// A board change sends the whole board.
	zone := "A"
	board.alarms = []alarms.Alarm{{ID: "AL-0001", RobotID: "AMR-02", Rule: alarms.WifiWeak,
		Severity: alarms.Yellow, Peak: alarms.Red, Message: "Wi-Fi weak", Zone: &zone, RaisedAt: 2000}}
	board.changed = true
	h.Flush()
	msg := read(t, conn)
	if msg["type"] != "alarms" || len(msg["alarms"].([]any)) != 1 {
		t.Fatalf("alarms message = %v", msg)
	}
}

func TestRejectsOtherWebsites(t *testing.T) {
	h := New(fleet.NewStore(), &fakeBoard{}, cfg("localhost:5273"), quietLog())
	srv := httptest.NewServer(h)
	defer srv.Close()
	_, resp, err := dial(t, srv, "https://evil.example")
	if err == nil {
		t.Fatal("connection from another origin should be refused")
	}
	if resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Errorf("status = %v, want 403", resp)
	}
}

func TestSlowClientIsDroppedNotWaitedFor(t *testing.T) {
	store := fleet.NewStore()
	h := New(store, &fakeBoard{}, cfg(), quietLog())
	closed := make(chan struct{})
	slow := &client{send: make(chan []byte, 1), closeSlow: func() { close(closed) }}
	slow.send <- []byte("unread") // buffer already full
	h.clients[slow] = struct{}{}

	store.ApplyTelemetry(sample("AMR-01", 1), time.Now())
	done := make(chan struct{})
	go func() { h.Flush(); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("Flush blocked on a slow client")
	}
	select {
	case <-closed:
	case <-time.After(time.Second):
		t.Fatal("slow client was not closed")
	}
	if h.Clients() != 0 {
		t.Errorf("clients = %d, want 0", h.Clients())
	}
}
