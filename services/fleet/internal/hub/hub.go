// Package hub pushes live fleet state to browsers over WebSockets.
//
// Each browser gets one snapshot when it connects, then a "robots" message every flush
// interval (100 ms) listing only the robots that changed. Batching like this keeps the message
// rate fixed no matter how many robots there are, at the cost of up to 100 ms extra latency.
//
// The alarm board and the dispatch state (task queue, recent commands, chargers) are small
// too, so each is sent whole, as an "alarms" or "dispatch" message, whenever it changes.
//
// The alarm board is small (dozens of entries at most), so whenever it changes the hub sends
// the whole board in one "alarms" message rather than diffs. Simpler for the browser, and a
// missed message can't leave it with a wrong board.
//
// Slow clients: every client has a small send buffer. If a browser can't keep up (a frozen
// tab, a bad network) and its buffer fills, we disconnect it instead of letting it block the
// broadcast for everyone else. The browser reconnects and starts again from a fresh snapshot.
package hub

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/tasks"
)

const (
	sendBuffer   = 32 // messages; 3 s of deltas at 100 ms
	writeTimeout = 5 * time.Second
)

type snapshotMsg struct {
	Type       string            `json:"type"`
	SiteID     string            `json:"site_id"`
	ServerTime int64             `json:"server_time"`
	Robots     []fleet.Robot     `json:"robots"`
	Demo       bool              `json:"demo"`
	Public     *Public           `json:"public"`
	Limits     []alarms.Limit    `json:"limits"`
	Alarms     []alarms.Alarm    `json:"alarms"`
	Incidents  []alarms.Incident `json:"incidents"`
	Dispatch   *tasks.View       `json:"dispatch"`
}

type dispatchMsg struct {
	Type       string      `json:"type"`
	ServerTime int64       `json:"server_time"`
	Dispatch   *tasks.View `json:"dispatch"`
}

// Dispatch is the part of the task manager the hub needs.
type Dispatch interface {
	View() *tasks.View
	TakeChanged() bool
}

type alarmsMsg struct {
	Type       string            `json:"type"`
	ServerTime int64             `json:"server_time"`
	Alarms     []alarms.Alarm    `json:"alarms"`
	Incidents  []alarms.Incident `json:"incidents"`
}

// Board is the part of the alarm engine the hub needs.
type Board interface {
	Board() ([]alarms.Alarm, []alarms.Incident)
	TakeChanged() bool
}

// Config is what the hub tells every console when it connects.
type Config struct {
	SiteID  string
	Demo    bool     // demo controls (fault injection) enabled
	Public  *Public  // set on the shared public demo
	Origins []string // browser origins allowed to connect, host[:port] patterns
	// Dispatch is the task manager; nil (or not started yet) means an empty task view.
	Dispatch Dispatch
}

// Public describes the shared public demo, for the console's banner.
type Public struct {
	ResetEveryS int `json:"reset_every_s"`
}

type robotsMsg struct {
	Type       string        `json:"type"`
	ServerTime int64         `json:"server_time"`
	Robots     []fleet.Robot `json:"robots"`
}

type client struct {
	send      chan []byte
	closeSlow func()
}

type Hub struct {
	store *fleet.Store
	board Board
	cfg   Config
	log   *slog.Logger
	now   func() time.Time

	// mu guards clients, and is held while taking changes from the store and broadcasting
	// them. Snapshots are taken under the same lock, so a client never receives a delta that
	// is older than its snapshot. Lock order: hub.mu, then the store's mutex.
	mu      sync.Mutex
	clients map[*client]struct{}
	stats   Stats // since the last TakeStats, guarded by mu
}

// Stats describe the fan-out since they were last taken (for the server log and load tests).
type Stats struct {
	Clients   int
	Messages  int64         // messages queued, counting each client separately
	Bytes     int64         // bytes queued, counting each client separately
	Dropped   int64         // slow consoles disconnected
	Flushes   int64         // flushes that sent something
	MaxFlush  time.Duration // longest flush: encode once, queue for every client
	TotalTime time.Duration // time spent flushing
}

// TakeStats returns the counters and starts new ones.
func (h *Hub) TakeStats() Stats {
	h.mu.Lock()
	defer h.mu.Unlock()
	s := h.stats
	s.Clients = len(h.clients)
	h.stats = Stats{}
	return s
}

// New creates a hub. Requests without an Origin header (non-browser clients) are allowed.
func New(store *fleet.Store, board Board, cfg Config, log *slog.Logger) *Hub {
	return &Hub{store: store, board: board, cfg: cfg, log: log, now: time.Now,
		clients: make(map[*client]struct{})}
}

// ServeHTTP upgrades the request to a WebSocket and streams fleet updates until it closes.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: h.cfg.Origins})
	if err != nil {
		h.log.Warn("websocket rejected", "err", err, "origin", r.Header.Get("Origin"))
		return // Accept has already written the error response
	}
	c := &client{
		send: make(chan []byte, sendBuffer),
		closeSlow: func() {
			conn.Close(websocket.StatusPolicyViolation, "connection too slow to keep up")
		},
	}
	h.register(c)
	defer h.unregister(c)

	// We don't expect messages from the browser yet. CloseRead keeps reading in the background
	// so pings and the close handshake work, and cancels ctx when the connection ends.
	ctx := conn.CloseRead(r.Context())
	for {
		select {
		case <-ctx.Done():
			return
		case msg := <-c.send:
			wctx, cancel := context.WithTimeout(ctx, writeTimeout)
			err := conn.Write(wctx, websocket.MessageText, msg)
			cancel()
			if err != nil {
				return
			}
		}
	}
}

func (h *Hub) register(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	al, inc := h.board.Board()
	c.send <- h.encode(snapshotMsg{Type: "snapshot", SiteID: h.cfg.SiteID,
		ServerTime: h.now().UnixMilli(), Robots: h.store.Snapshot(),
		Demo: h.cfg.Demo, Public: h.cfg.Public, Limits: alarms.Limits, Alarms: al, Incidents: inc, Dispatch: h.dispatchView()})
	h.clients[c] = struct{}{}
	h.log.Info("console connected", "clients", len(h.clients))
}

func (h *Hub) unregister(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.clients[c]; ok {
		delete(h.clients, c)
		h.log.Info("console disconnected", "clients", len(h.clients))
	}
}

// Flush sends one delta with every robot that changed since the previous flush, then the
// alarm board if it changed. Robots go first so an alarm never shows up before the
// telemetry that caused it.
func (h *Hub) Flush() {
	h.mu.Lock()
	defer h.mu.Unlock()
	began := time.Now()
	sent := h.stats.Messages
	defer func() {
		if h.stats.Messages > sent {
			d := time.Since(began)
			h.stats.Flushes++
			h.stats.TotalTime += d
			h.stats.MaxFlush = max(h.stats.MaxFlush, d)
		}
	}()
	now := h.now().UnixMilli()
	if changed := h.store.TakeChanges(); len(changed) > 0 {
		h.broadcast(robotsMsg{Type: "robots", ServerTime: now, Robots: changed})
	}
	if h.board.TakeChanged() {
		al, inc := h.board.Board()
		h.broadcast(alarmsMsg{Type: "alarms", ServerTime: now, Alarms: al, Incidents: inc})
	}
	if h.cfg.Dispatch != nil && h.cfg.Dispatch.TakeChanged() {
		h.broadcast(dispatchMsg{Type: "dispatch", ServerTime: now, Dispatch: h.dispatchView()})
	}
}

var emptyDispatch = &tasks.View{Tasks: []dispatch.Task{}, Commands: []tasks.Command{},
	Chargers: []tasks.Charger{}, ChargeQueue: []string{}}

func (h *Hub) dispatchView() *tasks.View {
	if h.cfg.Dispatch != nil {
		if v := h.cfg.Dispatch.View(); v != nil {
			return v
		}
	}
	return emptyDispatch
}

// broadcast queues msg for every client. Caller holds h.mu.
func (h *Hub) broadcast(v any) {
	if len(h.clients) == 0 {
		return
	}
	msg := h.encode(v)
	for c := range h.clients {
		select {
		case c.send <- msg:
			h.stats.Messages++
			h.stats.Bytes += int64(len(msg))
		default:
			h.stats.Dropped++
			delete(h.clients, c)
			go c.closeSlow()
			h.log.Warn("dropped a slow console", "clients", len(h.clients))
		}
	}
}

// Run flushes every interval until ctx is cancelled.
func (h *Hub) Run(ctx context.Context, every time.Duration) {
	tick := time.NewTicker(every)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			h.Flush()
		}
	}
}

// Clients is the number of connected consoles.
func (h *Hub) Clients() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients)
}

func (h *Hub) encode(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err) // our own message types always marshal
	}
	return b
}
