// Package api serves the fleet server's HTTP endpoints.
package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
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
	w.WriteHeader(http.StatusAccepted)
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
