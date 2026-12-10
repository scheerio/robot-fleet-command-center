// Package api serves the fleet server's HTTP endpoints.
package api

import (
	"bytes"
	"compress/gzip"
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
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/tasks"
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

// TaskActionRequest is the body of the assign and cancel endpoints (task-action.schema.json).
type TaskActionRequest struct {
	Operator string `json:"operator"`
	Version  int    `json:"version"`
	RobotID  string `json:"robot_id,omitempty"`
}

// CommandRequest is the body of POST /api/robots/{id}/commands (command-request.schema.json).
type CommandRequest struct {
	Operator string `json:"operator"`
	Command  string `json:"command"`
	Confirm  string `json:"confirm,omitempty"`
}

// DispatchControlRequest is the body of POST /api/dispatch (dispatch-control.schema.json).
type DispatchControlRequest struct {
	Operator     string   `json:"operator"`
	AutoDispatch *bool    `json:"auto_dispatch,omitempty"`
	Workload     *float64 `json:"workload,omitempty"`
}

var (
	taskID  = regexp.MustCompile(`^T-[0-9]{4,}$`)
	Faults  = []string{"MOTOR_OVERHEAT", "BATTERY_DEGRADATION", "LOCALIZATION_LOSS", "BLOCKED_AISLE", "AP_FAILURE", "BUMPER_ESTOP", "ROBOT_CRASH"}
	robotID = regexp.MustCompile(`^(AMR|HUM)-[0-9]{2,3}$`)
)

// FaultCooldown limits fault injection to one per second (the public demo is shared).
const FaultCooldown = time.Second

// History is the part of the history store the API reads.
type History interface {
	RobotHistory(ctx context.Context, robotID string, window time.Duration, to time.Time) (*history.History, error)
	FleetKPIs(ctx context.Context, window time.Duration, now time.Time) (*history.KPIs, error)
	Audit(ctx context.Context, limit int, robotID string, operatorOnly bool) (*history.AuditLog, error)
	Replay(ctx context.Context, from, to time.Time) (*history.Replay, error)
}

// Tasks is the task manager's operator interface.
type Tasks interface {
	Assign(ctx context.Context, taskID, robotID string, version int, operator string) (dispatch.Task, error)
	Cancel(ctx context.Context, taskID string, version int, operator string) (dispatch.Task, error)
	Command(ctx context.Context, robotID, kind, operator string) (tasks.Command, error)
	SetAutoDispatch(ctx context.Context, on bool, operator string) error
	SetWorkload(ctx context.Context, w float64, operator string) error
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
	// Tasks runs tasks and commands. Its calls return tasks.ErrNotReady until it has started.
	Tasks Tasks
	// Public: a shared public demo. Every POST is rate-limited per visitor (ratelimit.go).
	Public bool
	// TrustProxy: requests arrive through our reverse proxy, so X-Forwarded-For names the
	// visitor. Never set this when the server is reachable directly.
	TrustProxy bool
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
	mux.HandleFunc("GET /api/audit", h.audit)
	mux.HandleFunc("GET /api/replay", h.replay)
	mux.HandleFunc("POST /api/tasks/{id}/assign", h.taskAction(true))
	mux.HandleFunc("POST /api/tasks/{id}/cancel", h.taskAction(false))
	mux.HandleFunc("POST /api/robots/{id}/commands", h.command)
	mux.HandleFunc("POST /api/dispatch", h.dispatchControl)
	if d.Demo {
		// Demo endpoints don't exist at all outside demo mode (SPEC §13).
		mux.HandleFunc("POST /api/demo/faults", h.fault)
	}
	if d.Public {
		return rateLimited(mux, d.TrustProxy, d.Now)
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
		if !validOperator(w, &req.Operator) {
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
		// The alarm engine records the ack in the events table (the audit log); this is the log line.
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

func validOperator(w http.ResponseWriter, op *string) bool {
	*op = strings.TrimSpace(*op)
	if n := len([]rune(*op)); n < 1 || n > 40 {
		writeError(w, http.StatusBadRequest, "operator must be 1-40 characters")
		return false
	}
	return true
}

// taskError maps the task manager's errors to HTTP statuses.
func taskError(w http.ResponseWriter, err error) {
	code := http.StatusInternalServerError
	switch {
	case errors.Is(err, tasks.ErrNotFound):
		code = http.StatusNotFound
	case errors.Is(err, tasks.ErrConflict), errors.Is(err, tasks.ErrRefused), errors.Is(err, tasks.ErrRobotBusy):
		code = http.StatusConflict // the state changed or doesn't allow it: refresh and decide again
	case errors.Is(err, tasks.ErrRejected):
		code = http.StatusUnprocessableEntity // the dispatch rules say no; the message says why
	case errors.Is(err, tasks.ErrNotReady):
		w.Header().Set("Retry-After", "5")
		code = http.StatusServiceUnavailable
	}
	msg := err.Error()
	if errors.Is(err, tasks.ErrRejected) || errors.Is(err, tasks.ErrRefused) {
		_, msg, _ = strings.Cut(msg, ": ") // drop the "rejected: " / "refused: " prefix
	}
	writeError(w, code, msg)
}

func (h *handler) taskAction(assign bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		var req TaskActionRequest
		switch err := decodeStrict(r, &req); {
		case err != nil:
			writeError(w, http.StatusBadRequest, err.Error())
			return
		case !taskID.MatchString(id):
			writeError(w, http.StatusBadRequest, "bad task id")
			return
		case !validOperator(w, &req.Operator):
			return
		case req.Version < 1:
			writeError(w, http.StatusBadRequest, "version is required")
			return
		case assign && !robotID.MatchString(req.RobotID):
			writeError(w, http.StatusBadRequest, "robot_id is required")
			return
		case !assign && req.RobotID != "":
			writeError(w, http.StatusBadRequest, "cancel takes no robot_id")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
		defer cancel()
		var t dispatch.Task
		var err error
		if assign {
			t, err = h.Tasks.Assign(ctx, id, req.RobotID, req.Version, req.Operator)
		} else {
			t, err = h.Tasks.Cancel(ctx, id, req.Version, req.Operator)
		}
		if err != nil {
			taskError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, t)
	}
}

func (h *handler) command(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req CommandRequest
	switch err := decodeStrict(r, &req); {
	case err != nil:
		writeError(w, http.StatusBadRequest, err.Error())
		return
	case !robotID.MatchString(id):
		writeError(w, http.StatusBadRequest, "bad robot id")
		return
	case !validOperator(w, &req.Operator):
		return
	case !slices.Contains(tasks.OperatorCommands, req.Command):
		writeError(w, http.StatusBadRequest, "unknown command")
		return
	case req.Command == "CLEAR_ESTOP" && req.Confirm != id:
		// Releasing an e-stop lets a robot move again: make the operator type which one.
		writeError(w, http.StatusBadRequest, "to clear an e-stop, type the robot id ("+id+") to confirm")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	c, err := h.Tasks.Command(ctx, id, req.Command, req.Operator)
	if err != nil {
		taskError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, c)
}

func (h *handler) dispatchControl(w http.ResponseWriter, r *http.Request) {
	var req DispatchControlRequest
	switch err := decodeStrict(r, &req); {
	case err != nil:
		writeError(w, http.StatusBadRequest, err.Error())
		return
	case !validOperator(w, &req.Operator):
		return
	case req.AutoDispatch == nil && req.Workload == nil:
		writeError(w, http.StatusBadRequest, "set auto_dispatch or workload")
		return
	case req.Workload != nil && !h.Demo:
		writeError(w, http.StatusForbidden, "workload can only be changed in demo mode")
		return
	case req.Workload != nil && (*req.Workload < 0 || *req.Workload > 3):
		writeError(w, http.StatusBadRequest, "workload must be 0-3")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	if req.AutoDispatch != nil {
		if err := h.Tasks.SetAutoDispatch(ctx, *req.AutoDispatch, req.Operator); err != nil {
			taskError(w, err)
			return
		}
	}
	if req.Workload != nil {
		if err := h.Tasks.SetWorkload(ctx, *req.Workload, req.Operator); err != nil {
			taskError(w, err)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *handler) audit(w http.ResponseWriter, r *http.Request) {
	limit, ok := intParam(w, r, "limit", 100, 1, 500)
	if !ok {
		return
	}
	robot := r.URL.Query().Get("robot_id")
	if robot != "" && !robotID.MatchString(robot) {
		writeError(w, http.StatusBadRequest, "bad robot_id")
		return
	}
	scope := r.URL.Query().Get("scope")
	if scope != "" && scope != "operator" && scope != "all" {
		writeError(w, http.StatusBadRequest, "scope must be operator or all")
		return
	}
	if !h.historyReady(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	log, err := h.History.Audit(ctx, limit, robot, scope != "all")
	if err != nil {
		h.Log.Warn("audit query failed", "err", err)
		writeError(w, http.StatusServiceUnavailable, "audit query failed")
		return
	}
	writeJSON(w, http.StatusOK, log)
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

func (h *handler) replay(w http.ResponseWriter, r *http.Request) {
	from, okFrom := msParam(r, "from")
	to, okTo := msParam(r, "to")
	switch {
	case !okFrom || !okTo:
		writeError(w, http.StatusBadRequest, "from and to are required (Unix ms)")
		return
	case !to.After(from):
		writeError(w, http.StatusBadRequest, "to must be after from")
		return
	case to.Sub(from) > history.MaxReplay:
		writeError(w, http.StatusBadRequest, fmt.Sprintf("at most %d minutes per replay", int(history.MaxReplay.Minutes())))
		return
	}
	if !h.historyReady(w) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	rep, err := h.History.Replay(ctx, from, to)
	if err != nil {
		h.Log.Warn("replay query failed", "err", err)
		writeError(w, http.StatusServiceUnavailable, "replay query failed")
		return
	}
	writeJSONCompressed(w, r, rep)
}

func msParam(r *http.Request, name string) (time.Time, bool) {
	v, err := strconv.ParseInt(r.URL.Query().Get(name), 10, 64)
	if err != nil || v <= 0 {
		return time.Time{}, false
	}
	return time.UnixMilli(v), true
}

// writeJSONCompressed gzips large responses (a replay is ~1 MB of JSON, ~10x smaller gzipped)
// when the client accepts it. Plain compress/gzip from the standard library.
func writeJSONCompressed(w http.ResponseWriter, r *http.Request, v any) {
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		writeJSON(w, http.StatusOK, v)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Encoding", "gzip")
	w.Header().Add("Vary", "Accept-Encoding")
	gz := gzip.NewWriter(w)
	_ = json.NewEncoder(gz).Encode(v)
	_ = gz.Close()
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
