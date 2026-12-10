package tasks

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

func TestResetCommands(t *testing.T) {
	r := func(id, state string, online bool) dispatch.Robot {
		return dispatch.Robot{ID: id, State: state, Online: online}
	}
	cases := []struct {
		name   string
		robots []dispatch.Robot
		want   []ResetCommand
	}{
		{"nothing to undo", []dispatch.Robot{r("AMR-01", "IDLE", true), r("AMR-02", "NAVIGATING", true)}, nil},
		{"paused robot is resumed", []dispatch.Robot{r("AMR-01", "PAUSED", true)}, []ResetCommand{{"AMR-01", "RESUME"}}},
		{"e-stop is cleared", []dispatch.Robot{r("AMR-01", "ESTOP", true)}, []ResetCommand{{"AMR-01", "CLEAR_ESTOP"}}},
		{"faults heal on their own", []dispatch.Robot{r("AMR-01", "FAULT", true)}, nil},
		{"offline robots are skipped", []dispatch.Robot{r("AMR-01", "ESTOP", false)}, nil},
		{"in robot-id order", []dispatch.Robot{r("HUM-01", "PAUSED", true), r("AMR-09", "ESTOP", true)},
			[]ResetCommand{{"AMR-09", "CLEAR_ESTOP"}, {"HUM-01", "RESUME"}}},
	}
	for _, c := range cases {
		if got := ResetCommands(c.robots); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

func TestDemoResetUndoesOperatorActions(t *testing.T) {
	r := newRig(t, "AMR-01@12.5,8.5", "AMR-02@30.5,3.5", "AMR-03@40.5,3.5")
	ctx := context.Background()
	if err := r.m.SetAutoDispatch(ctx, false, "Visitor"); err != nil {
		t.Fatal(err)
	}
	if err := r.m.SetWorkload(ctx, 3, "Visitor"); err != nil {
		t.Fatal(err)
	}
	r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State = "PAUSED" })
	r.fleet.set("AMR-02", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State = "ESTOP" })

	if err := r.m.DemoReset(ctx); err != nil {
		t.Fatal(err)
	}
	r.do(func() {
		if !r.m.auto || r.m.workload != 1 {
			t.Errorf("auto = %v, workload = %v; want on, 1", r.m.auto, r.m.workload)
		}
	})
	var got []string
	for _, c := range r.cmds() {
		got = append(got, c.RobotID+" "+c.Kind)
	}
	if strings.Join(got, ", ") != "AMR-01 RESUME, AMR-02 CLEAR_ESTOP" {
		t.Errorf("commands = %v", got)
	}
	// The robots obey; a reset with nothing left to undo sends nothing and logs nothing.
	r.fleet.set("AMR-01", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State = "IDLE" })
	r.fleet.set("AMR-02", func(t *telemetry.Telemetry, _ *fleet.Robot) { t.State = "IDLE" })
	events := len(r.eventKinds())
	if err := r.m.DemoReset(ctx); err != nil {
		t.Fatal(err)
	}
	if n, ev := len(r.cmds()), len(r.eventKinds()); n != 2 || ev != events {
		t.Errorf("quiet reset: %d commands (want 2), %d events (want %d)", n, ev, events)
	}
}
