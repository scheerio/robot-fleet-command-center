// Package hub pushes live fleet state to browsers over WebSockets.
//
// Each browser gets one snapshot when it connects, then a "robots" message every flush
// interval (100 ms) listing only the robots that changed. Batching like this keeps the message
// rate fixed no matter how many robots there are, at the cost of up to 100 ms extra latency.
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

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
)

const (
	sendBuffer   = 32 // messages; 3 s of deltas at 100 ms
	writeTimeout = 5 * time.Second
)

type snapshotMsg struct {
	Type       string        `json:"type"`
	SiteID     string        `json:"site_id"`
	ServerTime int64         `json:"server_time"`
	Robots     []fleet.Robot `json:"robots"`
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
	store   *fleet.Store
	siteID  string
	origins []string
	log     *slog.Logger
	now     func() time.Time

	// mu guards clients, and is held while taking changes from the store and broadcasting
	// them. Snapshots are taken under the same lock, so a client never receives a delta that
	// is older than its snapshot. Lock order: hub.mu, then the store's mutex.
	mu      sync.Mutex
	clients map[*client]struct{}
}

// New creates a hub. origins are the browser origins allowed to connect (host[:port] patterns,
// e.g. "localhost:5273"); requests without an Origin header (non-browser clients) are allowed.
func New(store *fleet.Store, siteID string, origins []string, log *slog.Logger) *Hub {
	return &Hub{store: store, siteID: siteID, origins: origins, log: log, now: time.Now,
		clients: make(map[*client]struct{})}
}

// ServeHTTP upgrades the request to a WebSocket and streams fleet updates until it closes.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: h.origins})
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
	c.send <- h.encode(snapshotMsg{Type: "snapshot", SiteID: h.siteID,
		ServerTime: h.now().UnixMilli(), Robots: h.store.Snapshot()})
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

// Flush sends one delta with everything that changed since the previous flush.
func (h *Hub) Flush() {
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := h.store.TakeChanges()
	if len(changed) == 0 || len(h.clients) == 0 {
		return
	}
	msg := h.encode(robotsMsg{Type: "robots", ServerTime: h.now().UnixMilli(), Robots: changed})
	for c := range h.clients {
		select {
		case c.send <- msg:
		default:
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
