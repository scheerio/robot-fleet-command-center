package telemetry

import (
	"os"
	"path/filepath"
	"testing"
)

// The shared fixtures live at the repo root, four levels up from this package.
func fixture(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "contracts", "fixtures", name))
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	return data
}

func TestParseTelemetryMatchesContractFixture(t *testing.T) {
	got, err := ParseTelemetry(fixture(t, "telemetry.valid.json"))
	if err != nil {
		t.Fatal(err)
	}
	if got.RobotID != "AMR-01" || got.State != "NAVIGATING" || got.Battery.SOC != 76.4 {
		t.Errorf("unexpected values: %+v", got)
	}
	if got.TaskID == nil || *got.TaskID != "T-0007" {
		t.Errorf("task_id = %v, want T-0007", got.TaskID)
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
