// Package api serves the fleet server's HTTP endpoints.
package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
)

// StatusResponse is GET /api/status.
type StatusResponse struct {
	Status          string `json:"status"`
	MQTT            string `json:"mqtt"`
	RobotsSeen      int    `json:"robotsSeen"`
	LastTelemetryAt *int64 `json:"lastTelemetryAt"`
}

// AckRequest is the body of the acknowledge endpoints (contracts/schemas/ack.schema.json).
type AckRequest struct {
	Operator string `json:"operator"`
}

// FaultRequest is a demo fault injection (contracts/schemas/fault.schema.json).
type FaultRequest struct {
	Fault   string `json:"fault"`
	RobotID string `json:"robot_id,omitempty"`
	Zone    string `json:"zone,omitempty"`
}

var (
	Faults  = []string{"MOTOR_OVERHEAT", "BATTERY_DEGRADATION", "LOCALIZATION_LOSS", "BLOCKED_AISLE", "AP_FAILURE", "BUMPER_ESTOP", "ROBOT_CRASH"}
	robotID = regexp.MustCompile(`^(AMR|HUM)-[0-9]{2,3}$`)
)

// FaultCooldown limits fault injection to one per second (the public demo is shared).
const FaultCooldown = time.Second

// History is the part of the history store the API reads.
type History interface {
	RobotHistory(ctx context.Context, robotID string, window time.Duration, to time.Time) (*history.History, error)
	FleetKPIs(ctx context.Context, window time.Duration, now time.Time) (*history.KPIs, error)
}

// Deps is everything the handlers need. Functions instead of concrete types keep tests free
// of a real broker.
type Deps struct {
	Stats        *ingest.Stats
	BrokerUp     func() bool
	Alarms       *alarms.Engine
	Demo         bool
	PublishFault func([]byte) error
	Log          *slog.Logger
	Now          func() time.Time
	// History answers chart and KPI queries once HistoryReady reports true (the database is
	// reachable and migrated). Until then those endpoints return 503; live views still work.
	History      History
	HistoryReady func() bool
	// RecordEvent stores an event (e.g. an injected fault) in the history. May be nil.
	RecordEvent func(history.Event)
}

type handler struct {
	Deps
	mu        sync.Mutex
	lastFault time.Time
}

// NewHandler wires the routes.
func NewHandler(d Deps) http.Handler {
	if d.Now == nil {
		d.Now = time.Now
	}
	h := &handler{Deps: d}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/status", h.status)
	mux.HandleFunc("POST /api/alarms/{id}/ack", h.ack(d.Alarms.Ack, "alarm"))
	mux.HandleFunc("POST /api/incidents/{id}/ack", h.ack(d.Alarms.AckIncident, "incident"))
	mux.HandleFunc("GET /api/robots/{id}/history", h.robotHistory)
	mux.HandleFunc("GET /api/kpis", h.kpis)
	if d.Demo {
		// Demo endpoints don't exist at all outside demo mode (SPEC §13).
		mux.HandleFunc("POST /api/demo/faults", h.fault)
	}
	return mux
}

func (h *handler) status(w http.ResponseWriter, _ *http.Request) {
	snap := h.Stats.Snapshot()
	resp := StatusResponse{Status: "ok", MQTT: "disconnected", RobotsSeen: snap.RobotsSeen}
	if h.BrokerUp() {
		resp.MQTT = "connected"
	}
	if !snap.LastTelemetry.IsZero() {
		ms := snap.LastTelemetry.UnixMilli()
		resp.LastTelemetryAt = &ms
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *handler) ack(fn func(id, operator string, now time.Time) error, kind string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req AckRequest
		if err := decodeStrict(r, &req); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		req.Operator = strings.TrimSpace(req.Operator)
		if n := len([]rune(req.Operator)); n < 1 || n > 40 {
			writeError(w, http.StatusBadRequest, "operator must be 1-40 characters")
			return
		}
		id := r.PathValue("id")
		if err := fn(id, req.Operator, h.Now()); errors.Is(err, alarms.ErrNotFound) {
			writeError(w, http.StatusNotFound, kind+" not found")
			return
		} else if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		// The audit log for now; M3 moves it into the database.
		h.Log.Info("audit: acknowledged", "kind", kind, "id", id, "operator", req.Operator)
		w.WriteHeader(http.StatusNoContent)
	}
}

func (h *handler) fault(w http.ResponseWriter, r *http.Request) {
	var req FaultRequest
	if err := decodeStrict(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	switch {
	case !slices.Contains(Faults, req.Fault):
		writeError(w, http.StatusBadRequest, "unknown fault")
		return
	case req.RobotID != "" && !robotID.MatchString(req.RobotID):
		writeError(w, http.StatusBadRequest, "bad robot_id")
		return
	case req.Zone != "" && !slices.Contains([]string{"A", "B", "C", "D"}, req.Zone):
		writeError(w, http.StatusBadRequest, "zone must be A, B, C or D")
		return
	}

	h.mu.Lock()
	now := h.Now()
	if now.Sub(h.lastFault) < FaultCooldown {
		h.mu.Unlock()
		w.Header().Set("Retry-After", "1")
		writeError(w, http.StatusTooManyRequests, "one fault per second")
		return
	}
	h.lastFault = now
	h.mu.Unlock()

	payload, _ := json.Marshal(req)
	if err := h.PublishFault(payload); err != nil {
		writeError(w, http.StatusServiceUnavailable, "simulator unreachable: "+err.Error())
		return
	}
	h.Log.Info("audit: fault injected", "fault", req.Fault, "robot", req.RobotID, "zone", req.Zone)
	if h.RecordEvent != nil {
		h.RecordEvent(history.Event{Time: now, Kind: "fault.injected", RobotID: req.RobotID,
			Details: map[string]any{"fault": req.Fault, "zone": req.Zone}})
	}
	w.WriteHeader(http.StatusAccepted)
}

// queryTimeout bounds every history query, so a slow database can't pile up requests.
const queryTimeout = 5 * time.Second

func (h *handler) robotHistory(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !robotID.MatchString(id) {
		writeError(w, http.StatusBadRequest, "bad robot id")
		return
	}
	minutes, ok := intParam(w, r, "minutes", 60, 15, 1440)
	if !ok || !h.historyReady(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	hist, err := h.History.RobotHistory(ctx, id, time.Duration(minutes)*time.Minute, h.Now())
	if err != nil {
		h.Log.Warn("history query failed", "err", err, "robot", id)
		writeError(w, http.StatusServiceUnavailable, "history query failed")
		return
	}
	writeJSON(w, http.StatusOK, hist)
}

func (h *handler) kpis(w http.ResponseWriter, r *http.Request) {
	minutes, ok := intParam(w, r, "minutes", 60, 5, 1440)
	if !ok || !h.historyReady(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	k, err := h.History.FleetKPIs(ctx, time.Duration(minutes)*time.Minute, h.Now())
	if err != nil {
		h.Log.Warn("kpi query failed", "err", err)
		writeError(w, http.StatusServiceUnavailable, "kpi query failed")
		return
	}
	writeJSON(w, http.StatusOK, k)
}

func (h *handler) historyReady(w http.ResponseWriter) bool {
	if h.History == nil || h.HistoryReady == nil || !h.HistoryReady() {
		w.Header().Set("Retry-After", "5")
		writeError(w, http.StatusServiceUnavailable, "history database not ready")
		return false
	}
	return true
}

// intParam reads an optional integer query parameter within [lo, hi].
func intParam(w http.ResponseWriter, r *http.Request, name string, def, lo, hi int) (int, bool) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return def, true
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v < lo || v > hi {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("%s must be an integer from %d to %d", name, lo, hi))
		return 0, false
	}
	return v, true
}

// decodeStrict reads a small JSON body and rejects unknown fields and trailing data.
func decodeStrict(r *http.Request, v any) error {
	body, err := io.ReadAll(io.LimitReader(r.Body, 4096))
	if err != nil {
		return err
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("bad request body: %w", err)
	}
	if dec.More() {
		return errors.New("bad request body: trailing data")
	}
	return nil
}

func writeError(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
