package telemetry

import (
	"testing"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
)

func TestParseTelemetryMatchesContractFixture(t *testing.T) {
	raw := contracttest.Fixture(t, "telemetry.valid.json")
	got, err := ParseTelemetry(raw)
	if err != nil {
		t.Fatal(err)
	}
	if got.RobotID != "AMR-01" || got.State != "NAVIGATING" || got.Battery.SOC != 76.4 {
		t.Errorf("unexpected values: %+v", got)
	}
	if got.TaskID == nil || *got.TaskID != "T-0007" {
		t.Errorf("task_id = %v, want T-0007", got.TaskID)
	}
	if len(got.Path) != 3 || got.Path[0] != [2]float64{12.5, 9.5} {
		t.Errorf("path = %v", got.Path)
	}
	// Re-encoding our struct must still satisfy the schema (no renamed or missing fields).
	contracttest.ValidateValue(t, contracttest.Schema(t, "telemetry.schema.json"), got)
}

func TestFixturesMatchSchemas(t *testing.T) {
	for schema, fixture := range map[string]string{
		"telemetry.schema.json": "telemetry.valid.json",
		"status.schema.json":    "status.offline.json",
		"ws.schema.json":        "ws.snapshot.json",
	} {
		contracttest.Validate(t, contracttest.Schema(t, schema), contracttest.Fixture(t, fixture))
	}
}

func TestParseTelemetryRejectsUnknownFields(t *testing.T) {
	if _, err := ParseTelemetry([]byte(`{"robot_id":"AMR-01","surprise":1}`)); err == nil {
		t.Error("expected an error for an unknown field")
	}
}

func TestParseTelemetryRequiresRobotID(t *testing.T) {
	if _, err := ParseTelemetry([]byte(`{"seq":1}`)); err == nil {
		t.Error("expected an error for a missing robot_id")
	}
}

func TestRobotIDFromTopic(t *testing.T) {
	cases := []struct {
		topic  string
		wantID string
		wantOK bool
	}{
		{"fleet/atx1/robots/AMR-01/telemetry", "AMR-01", true},
		{"fleet/atx1/robots/HUM-03/status", "HUM-03", true},
		{"fleet/atx1/robots//telemetry", "", false},
		{"fleet/atx1/robots/AMR-01", "", false},
		{"other/atx1/robots/AMR-01/telemetry", "", false},
	}
	for _, c := range cases {
		id, ok := RobotIDFromTopic(c.topic)
		if id != c.wantID || ok != c.wantOK {
			t.Errorf("RobotIDFromTopic(%q) = (%q, %v), want (%q, %v)", c.topic, id, ok, c.wantID, c.wantOK)
		}
	}
}

func TestParseStatus(t *testing.T) {
	st, err := ParseStatus(contracttest.Fixture(t, "status.offline.json"))
	if err != nil || st.RobotID != "AMR-01" || st.Status != "offline" {
		t.Errorf("got %+v, %v", st, err)
	}
	if _, err := ParseStatus([]byte(`{"robot_id":"AMR-01","status":"asleep"}`)); err == nil {
		t.Error("unknown status should be rejected")
	}
}
