// Package api serves the fleet server's HTTP endpoints.
package api

import (
	"encoding/json"
	"net/http"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
)

// StatusResponse is GET /api/status (apps/web/src/status.ts mirrors it).
type StatusResponse struct {
	Status          string `json:"status"`
	MQTT            string `json:"mqtt"`
	RobotsSeen      int    `json:"robotsSeen"`
	LastTelemetryAt *int64 `json:"lastTelemetryAt"`
}

// NewHandler wires the routes. brokerUp is a function so tests don't need a real broker.
func NewHandler(stats *ingest.Stats, brokerUp func() bool) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/status", func(w http.ResponseWriter, _ *http.Request) {
		snap := stats.Snapshot()
		resp := StatusResponse{Status: "ok", MQTT: "disconnected", RobotsSeen: snap.RobotsSeen}
		if brokerUp() {
			resp.MQTT = "connected"
		}
		if !snap.LastTelemetry.IsZero() {
			ms := snap.LastTelemetry.UnixMilli()
			resp.LastTelemetryAt = &ms
		}
		writeJSON(w, resp)
	})
	return mux
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(v)
}
