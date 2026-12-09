package history

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

func TestReplay(t *testing.T) {
	pool := migrated(t)
	ctx := context.Background()
	w := NewWriter(pool, quiet)
	from := time.Now().Add(-10 * time.Minute).Truncate(time.Second)
	to := from.Add(5 * time.Second)
	task := "T-0001"
	put := func(id string, sec int, x float64, state string, task *string) {
		w.Add(telemetry.Telemetry{RobotID: id, Model: "AMR", T: from.Add(time.Duration(sec) * time.Second).UnixMilli(),
			State: state, Pose: telemetry.Pose{X: x, Y: 8.5, Theta: 0.5}, Speed: 1.5,
			Battery: telemetry.Battery{SOC: 64.25, Temp: 30}, MotorTempMax: 40, WifiRSSI: -60,
			LocConfidence: 0.97, TaskID: task, ErrorCodes: []string{}})
	}
	put("AMR-01", -1, 9.0, "NAVIGATING", &task) // before the window
	put("AMR-01", 0, 10.004, "NAVIGATING", &task)
	put("AMR-01", 1, 11.5, "NAVIGATING", &task)
	put("AMR-01", 1, 11.5, "NAVIGATING", &task) // delivered twice
	put("AMR-01", 2, 13.0, "FAULT", nil)
	put("AMR-01", 3, 13.0, "FAULT", nil)
	put("AMR-01", 5, 13.0, "FAULT", nil) // at `to`: outside, the window is [from, to)
	put("AMR-02", 4, 30.0, "IDLE", nil)

	ev := func(sec float64, kind, robot, ref, actor string, details map[string]any) {
		w.AddEvent(Event{Time: from.Add(time.Duration(sec * float64(time.Second))), Kind: kind,
			RobotID: robot, Ref: ref, Actor: actor, Details: details})
	}
	alarm := func(sev string) map[string]any {
		return map[string]any{"rule": "MOTOR_TEMP", "severity": sev, "message": "Motor 74 °C"}
	}
	ev(-2, "alarm.raised", "AMR-01", "AL-0000", "", alarm("yellow")) // before the window
	ev(0.5, "fault.injected", "AMR-01", "", "Ben", map[string]any{"fault": "MOTOR_OVERHEAT"})
	ev(1, "alarm.raised", "AMR-01", "AL-0001", "", alarm("yellow"))
	ev(1.2, "alarm.severity", "AMR-01", "AL-0001", "", alarm("yellow")) // not red: no marker
	ev(2, "alarm.severity", "AMR-01", "AL-0001", "", alarm("red"))
	ev(2.1, "alarm.cleared", "AMR-02", "AL-0002", "", alarm("yellow")) // not a marker
	ev(2.5, "task.assigned", "AMR-02", "T-0002", "dispatcher", map[string]any{"summary": "dispatcher assigned T-0002"})
	ev(3, "task.assigned", "AMR-02", "T-0003", "Ana", map[string]any{"summary": "Ana assigned T-0003 to AMR-02"})
	ev(3, "command.issued", "AMR-02", "C-0007", "Ana", map[string]any{"command": "ASSIGN_TASK", "summary": "dup"})
	ev(3.5, "command.accepted", "AMR-02", "C-0007", "AMR-02", map[string]any{"summary": "AMR-02 accepted C-0007"})
	ev(4, "alarm.acked", "AMR-01", "AL-0001", "Ben", map[string]any{"message": "Motor 74 °C"})
	ev(4.5, "command.issued", "AMR-01", "C-0008", "Ben", map[string]any{"command": "PAUSE", "summary": "Ben: Pause → AMR-01"})
	w.Flush(ctx)

	r, err := NewQueries(pool).Replay(ctx, from, to)
	if err != nil {
		t.Fatal(err)
	}
	contracttest.ValidateValue(t, contracttest.Schema(t, "replay.schema.json"), r)
	if len(r.Robots) != 2 || r.Robots[0].RobotID != "AMR-01" || r.Robots[1].RobotID != "AMR-02" {
		t.Fatalf("robots = %+v", r.Robots)
	}
	a := r.Robots[0]
	if len(a.T) != 4 || a.T[0] != from.UnixMilli() || a.X[0] != 10 || a.X[2] != 13 || a.SOC[0] != 64.3 {
		t.Errorf("AMR-01 samples: t=%v x=%v soc=%v", a.T, a.X, a.SOC)
	}
	if len(a.Changes) != 2 || a.Changes[0].State != "NAVIGATING" || a.Changes[0].TaskID == nil ||
		a.Changes[1].State != "FAULT" || a.Changes[1].TaskID != nil || a.Changes[1].T != from.Add(2*time.Second).UnixMilli() {
		t.Errorf("AMR-01 changes = %+v", a.Changes)
	}
	var got []string
	for _, m := range r.Markers {
		got = append(got, m.Kind+": "+m.Label)
	}
	want := []string{
		"fault: Ben injected MOTOR_OVERHEAT on AMR-01",
		"alarm: AMR-01: Motor 74 °C",
		"alarm: AMR-01: Motor 74 °C (now red)",
		"operator: Ana assigned T-0003 to AMR-02",
		"operator: Ben acknowledged AL-0001 on AMR-01: Motor 74 °C",
		"operator: Ben: Pause → AMR-01",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("markers:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if m := r.Markers[2]; m.Severity == nil || *m.Severity != "red" || m.Rule == nil || *m.Rule != "MOTOR_TEMP" {
		t.Errorf("red marker = %+v", m)
	}
}
