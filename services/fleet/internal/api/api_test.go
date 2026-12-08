package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
)

func get(t *testing.T, h http.Handler, path string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

func TestHealth(t *testing.T) {
	rec := get(t, NewHandler(ingest.NewStats(), func() bool { return false }), "/health")
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d", rec.Code)
	}
}

func TestStatusBeforeAndAfterTelemetry(t *testing.T) {
	stats := ingest.NewStats()
	h := NewHandler(stats, func() bool { return true })

	var before StatusResponse
	_ = json.Unmarshal(get(t, h, "/api/status").Body.Bytes(), &before)
	if before.MQTT != "connected" || before.RobotsSeen != 0 || before.LastTelemetryAt != nil {
		t.Errorf("before = %+v", before)
	}

	stats.Record("AMR-01", time.UnixMilli(5000), time.Time{})
	var after StatusResponse
	_ = json.Unmarshal(get(t, h, "/api/status").Body.Bytes(), &after)
	if after.RobotsSeen != 1 || after.LastTelemetryAt == nil || *after.LastTelemetryAt != 5000 {
		t.Errorf("after = %+v", after)
	}
}

func TestStatusRejectsWrongMethod(t *testing.T) {
	rec := httptest.NewRecorder()
	h := NewHandler(ingest.NewStats(), func() bool { return true })
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/status", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST status = %d, want 405", rec.Code)
	}
}
