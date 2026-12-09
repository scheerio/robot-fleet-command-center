package alarms

import (
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

var t0 = time.UnixMilli(1_800_000_000_000)

func at(sec float64) time.Time { return t0.Add(time.Duration(sec * float64(time.Second))) }

func newEngine(t *testing.T) *Engine {
	t.Helper()
	s, err := site.Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	return NewEngine(s)
}

// healthy is a robot in Zone A with every value comfortably inside its limits.
func healthy(id string) telemetry.Telemetry {
	return telemetry.Telemetry{RobotID: id, Model: "AMR", State: "IDLE",
		Pose: telemetry.Pose{X: 10, Y: 12}, Battery: telemetry.Battery{SOC: 80, Temp: 30},
		MotorTempMax: 40, WifiRSSI: -60, LocConfidence: 0.97, ErrorCodes: []string{}}
}

func onBoard(e *Engine, robot, rule string) *Alarm {
	alarms, _ := e.Board()
	for _, a := range alarms {
		if a.RobotID == robot && a.Rule == rule {
			return &a
		}
	}
	return nil
}

func TestEvalLimitHysteresis(t *testing.T) {
	battery, motor := Limits[0], Limits[2] // low-side and high-side limits
	cases := []struct {
		name   string
		limit  Limit
		values []float64
		want   []Severity
	}{
		{"battery falls through yellow then red",
			battery, []float64{30, 24.9, 12.5, 11.9}, []Severity{OK, Yellow, Yellow, Red}},
		{"battery recovering must clear by 2 % before dropping a level",
			battery, []float64{11, 12.5, 13.9, 14.1, 26, 27.1}, []Severity{Red, Red, Red, Yellow, Yellow, OK}},
		{"motor rises through yellow and red",
			motor, []float64{60, 70.1, 85.5}, []Severity{OK, Yellow, Red}},
		{"motor cooling needs to drop 2 °C below each limit",
			motor, []float64{90, 84, 82.9, 69, 67.9}, []Severity{Red, Red, Yellow, Yellow, OK}},
		{"a jump from red straight back to normal clears fully",
			battery, []float64{10, 80}, []Severity{Red, OK}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			prev := OK
			for i, v := range c.values {
				prev = evalLimit(c.limit, v, prev)
				if prev != c.want[i] {
					t.Fatalf("value #%d (%v) → %v, want %v", i, v, prev, c.want[i])
				}
			}
		})
	}
}

func TestEveryRuleRaisesItsAlarm(t *testing.T) {
	cases := []struct {
		rule   string
		mutate func(*telemetry.Telemetry)
		want   Severity
	}{
		{BatteryLow, func(t *telemetry.Telemetry) { t.Battery.SOC = 20 }, Yellow},
		{BatteryLow, func(t *telemetry.Telemetry) { t.Battery.SOC = 8 }, Red},
		{BatteryTemp, func(t *telemetry.Telemetry) { t.Battery.Temp = 47 }, Yellow},
		{BatteryTemp, func(t *telemetry.Telemetry) { t.Battery.Temp = 60 }, Red},
		{MotorTemp, func(t *telemetry.Telemetry) { t.MotorTempMax = 75 }, Yellow},
		{MotorTemp, func(t *telemetry.Telemetry) { t.MotorTempMax = 95 }, Red},
		{WifiWeak, func(t *telemetry.Telemetry) { t.WifiRSSI = -75 }, Yellow},
		{WifiWeak, func(t *telemetry.Telemetry) { t.WifiRSSI = -85 }, Red},
		{Localization, func(t *telemetry.Telemetry) { t.LocConfidence = 0.7 }, Yellow},
		{Localization, func(t *telemetry.Telemetry) { t.LocConfidence = 0.4 }, Red},
		{EStop, func(t *telemetry.Telemetry) { t.State = "ESTOP"; t.ErrorCodes = []string{"E_BUMPER"} }, Red},
		{Fault, func(t *telemetry.Telemetry) { t.State = "FAULT"; t.ErrorCodes = []string{"E_MOTOR_OVERTEMP"} }, Red},
	}
	for _, c := range cases {
		t.Run(c.rule+"/"+c.want.String(), func(t *testing.T) {
			e := newEngine(t)
			tel := healthy("AMR-01")
			c.mutate(&tel)
			e.OnTelemetry(tel, at(0))
			alarms, _ := e.Board()
			if len(alarms) != 1 || alarms[0].Rule != c.rule || alarms[0].Severity != c.want {
				t.Fatalf("board = %+v, want one %s %v alarm", alarms, c.rule, c.want)
			}
			if alarms[0].Zone == nil || *alarms[0].Zone != "A" {
				t.Errorf("zone = %v, want A", alarms[0].Zone)
			}
			if alarms[0].Message == "" {
				t.Error("alarm has no message")
			}
		})
	}
}

func TestHealthyRobotRaisesNothing(t *testing.T) {
	e := newEngine(t)
	for s := range 200 {
		e.OnTelemetry(healthy("AMR-01"), at(float64(s)))
	}
	if alarms, _ := e.Board(); len(alarms) != 0 {
		t.Errorf("board = %+v", alarms)
	}
}

func TestLifecycleLatchClearAck(t *testing.T) {
	e := newEngine(t)
	tel := healthy("AMR-01")
	tel.MotorTempMax = 90 // red
	e.OnTelemetry(tel, at(0))
	tel.MotorTempMax = 75 // back to yellow: severity drops, peak stays red
	e.OnTelemetry(tel, at(1))
	a := onBoard(e, "AMR-01", MotorTemp)
	if a == nil || a.Severity != Yellow || a.Peak != Red || a.ClearedAt != nil {
		t.Fatalf("after cooling to yellow: %+v", a)
	}

	tel.MotorTempMax = 50 // cleared, but nobody has acknowledged: still on the board
	e.OnTelemetry(tel, at(2))
	if a = onBoard(e, "AMR-01", MotorTemp); a == nil || a.ClearedAt == nil {
		t.Fatalf("cleared alarm should stay until acknowledged: %+v", a)
	}

	if err := e.Ack(a.ID, "Ben", at(3)); err != nil {
		t.Fatal(err)
	}
	if onBoard(e, "AMR-01", MotorTemp) != nil {
		t.Error("cleared + acknowledged alarm should leave the board")
	}
}

func TestAckWhileActiveKeepsItUntilCleared(t *testing.T) {
	e := newEngine(t)
	tel := healthy("AMR-01")
	tel.Battery.SOC = 10
	e.OnTelemetry(tel, at(0))
	a := onBoard(e, "AMR-01", BatteryLow)
	_ = e.Ack(a.ID, "Ben", at(1))
	if a = onBoard(e, "AMR-01", BatteryLow); a == nil || a.AckedBy == nil || *a.AckedBy != "Ben" {
		t.Fatalf("acknowledged active alarm: %+v", a)
	}
	tel.Battery.SOC = 50
	e.OnTelemetry(tel, at(2))
	if onBoard(e, "AMR-01", BatteryLow) != nil {
		t.Error("should leave the board once it clears")
	}
}

func TestConditionReturningBeforeAckReopensTheSameAlarm(t *testing.T) {
	e := newEngine(t)
	tel := healthy("AMR-01")
	tel.WifiRSSI = -75
	e.OnTelemetry(tel, at(0))
	first := onBoard(e, "AMR-01", WifiWeak).ID
	tel.WifiRSSI = -60
	e.OnTelemetry(tel, at(1))
	tel.WifiRSSI = -76
	e.OnTelemetry(tel, at(2))
	alarms, _ := e.Board()
	if len(alarms) != 1 || alarms[0].ID != first || alarms[0].ClearedAt != nil {
		t.Errorf("board = %+v, want %s re-opened", alarms, first)
	}
}

func TestOffline(t *testing.T) {
	cases := []struct {
		name string
		run  func(e *Engine)
		want bool
	}{
		{"last will", func(e *Engine) { e.OnStatus("AMR-01", false, at(1)) }, true},
		{"silence for 5 s", func(e *Engine) { e.Tick(at(5)) }, true},
		{"4.9 s is not yet offline", func(e *Engine) { e.Tick(at(4.9)) }, false},
		{"status for an unknown robot is ignored", func(e *Engine) { e.OnStatus("AMR-99", false, at(1)) }, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			e := newEngine(t)
			e.OnTelemetry(healthy("AMR-01"), at(0))
			c.run(e)
			got := false
			alarms, _ := e.Board()
			for _, a := range alarms {
				got = got || (a.Rule == Offline && a.ClearedAt == nil)
			}
			if got != c.want {
				t.Errorf("offline alarm = %v, want %v (%+v)", got, c.want, alarms)
			}
		})
	}

	t.Run("telemetry clears it", func(t *testing.T) {
		e := newEngine(t)
		e.OnTelemetry(healthy("AMR-01"), at(0))
		e.OnStatus("AMR-01", false, at(1))
		e.OnTelemetry(healthy("AMR-01"), at(9))
		if a := onBoard(e, "AMR-01", Offline); a == nil || a.ClearedAt == nil {
			t.Errorf("offline alarm should be cleared (and await ack): %+v", a)
		}
	})
}

func TestStuck(t *testing.T) {
	cases := []struct {
		name string
		at   float64
		move float64 // metres moved by then
		want Severity
	}{
		{"waiting 29 s is fine", 29, 0, OK},
		{"30 s without progress", 30, 0, Yellow},
		{"90 s without progress", 90, 0.1, Red},
		{"creeping 0.3 m counts as progress", 45, 0.3, OK},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			e := newEngine(t)
			tel := healthy("AMR-01")
			tel.State = "NAVIGATING"
			e.OnTelemetry(tel, at(0))
			tel.Pose.X += c.move
			e.OnTelemetry(tel, at(c.at))
			got := OK
			if a := onBoard(e, "AMR-01", Stuck); a != nil && a.ClearedAt == nil {
				got = a.Severity
			}
			if got != c.want {
				t.Errorf("stuck = %v, want %v", got, c.want)
			}
		})
	}

	t.Run("stopping navigation clears it", func(t *testing.T) {
		e := newEngine(t)
		tel := healthy("AMR-01")
		tel.State = "NAVIGATING"
		e.OnTelemetry(tel, at(0))
		e.OnTelemetry(tel, at(40))
		tel.State = "WORKING"
		e.OnTelemetry(tel, at(41))
		if a := onBoard(e, "AMR-01", Stuck); a == nil || a.ClearedAt == nil {
			t.Errorf("want cleared stuck alarm, got %+v", a)
		}
	})
}

func TestIncidentGrouping(t *testing.T) {
	weak := func(id string, x, y float64) telemetry.Telemetry {
		tel := healthy(id)
		tel.Pose = telemetry.Pose{X: x, Y: y}
		tel.WifiRSSI = -76
		return tel
	}

	t.Run("six robots losing Wi-Fi in one zone make one incident", func(t *testing.T) {
		e := newEngine(t)
		for i, id := range []string{"AMR-01", "AMR-02", "AMR-03", "AMR-04", "HUM-01", "HUM-02"} {
			e.OnTelemetry(weak(id, 10+float64(i), 12), at(float64(i*5)))
		}
		alarms, incs := e.Board()
		if len(alarms) != 6 || len(incs) != 1 {
			t.Fatalf("alarms=%d incidents=%d, want 6 and 1", len(alarms), len(incs))
		}
		inc := incs[0]
		if len(inc.AlarmIDs) != 6 || len(inc.RobotIDs) != 6 || inc.Zone != "A" {
			t.Errorf("incident = %+v", inc)
		}
		if inc.SuggestedCause != "Likely Wi-Fi access point failure in Zone A" {
			t.Errorf("cause = %q", inc.SuggestedCause)
		}
	})

	t.Run("a single alarm stays standalone", func(t *testing.T) {
		e := newEngine(t)
		e.OnTelemetry(weak("AMR-01", 10, 12), at(0))
		if _, incs := e.Board(); len(incs) != 0 {
			t.Errorf("incidents = %+v", incs)
		}
	})

	t.Run("different zones or rules don't group", func(t *testing.T) {
		e := newEngine(t)
		e.OnTelemetry(weak("AMR-01", 10, 12), at(0)) // Zone A
		e.OnTelemetry(weak("AMR-02", 45, 12), at(1)) // Zone B
		hot := healthy("AMR-03")
		hot.MotorTempMax = 80 // Zone A, different rule
		e.OnTelemetry(hot, at(2))
		if _, incs := e.Board(); len(incs) != 0 {
			t.Errorf("incidents = %+v", incs)
		}
	})

	t.Run("alarms more than a minute apart don't group", func(t *testing.T) {
		e := newEngine(t)
		e.OnTelemetry(weak("AMR-01", 10, 12), at(0))
		e.OnTelemetry(weak("AMR-02", 11, 12), at(61))
		if _, incs := e.Board(); len(incs) != 0 {
			t.Errorf("incidents = %+v", incs)
		}
	})

	t.Run("acknowledging the incident acknowledges all its alarms, and it closes once cleared", func(t *testing.T) {
		e := newEngine(t)
		ids := []string{"AMR-01", "AMR-02", "AMR-03"}
		for i, id := range ids {
			e.OnTelemetry(weak(id, 10+float64(i), 12), at(float64(i)))
		}
		_, incs := e.Board()
		if err := e.AckIncident(incs[0].ID, "Ben", at(5)); err != nil {
			t.Fatal(err)
		}
		alarms, _ := e.Board()
		for _, a := range alarms {
			if a.AckedBy == nil {
				t.Errorf("%s not acknowledged", a.ID)
			}
		}
		for i, id := range ids {
			e.OnTelemetry(healthy(id), at(float64(10+i)))
		}
		alarms, incs = e.Board()
		if len(alarms) != 0 || len(incs) != 0 {
			t.Errorf("board should be empty: %d alarms, %d incidents", len(alarms), len(incs))
		}
	})
}

func TestAckUnknownIDs(t *testing.T) {
	e := newEngine(t)
	if err := e.Ack("AL-9999", "Ben", at(0)); err != ErrNotFound {
		t.Errorf("Ack = %v", err)
	}
	if err := e.AckIncident("IN-9999", "Ben", at(0)); err != ErrNotFound {
		t.Errorf("AckIncident = %v", err)
	}
}

func TestBoardOrderAndChangeTracking(t *testing.T) {
	e := newEngine(t)
	low := healthy("AMR-01")
	low.Battery.SOC = 20 // yellow
	e.OnTelemetry(low, at(0))
	crit := healthy("AMR-02")
	crit.Battery.SOC = 5 // red
	e.OnTelemetry(crit, at(1))
	if !e.TakeChanged() || e.TakeChanged() {
		t.Error("TakeChanged should report once per change")
	}
	alarms, _ := e.Board()
	if alarms[0].RobotID != "AMR-02" {
		t.Errorf("red should sort first: %s", alarms[0].RobotID)
	}
	_ = e.Ack(alarms[0].ID, "Ben", at(2))
	alarms, _ = e.Board()
	if alarms[0].RobotID != "AMR-01" {
		t.Errorf("unacknowledged should sort before acknowledged: %s", alarms[0].RobotID)
	}

	// The same value again changes nothing on the board.
	e.TakeChanged()
	e.OnTelemetry(low, at(3))
	if e.TakeChanged() {
		t.Error("an unchanged alarm should not mark the board changed")
	}
}

func TestTransitionsAreObserved(t *testing.T) {
	e := newEngine(t)
	e.ResumeIDs(41, 9)
	var got []string
	e.Observe(func(tr Transition) {
		id := ""
		if tr.Alarm != nil {
			id = tr.Alarm.ID
		} else {
			id = tr.Incident.ID
		}
		got = append(got, tr.Kind+" "+id+" "+tr.Actor)
	})
	tel := healthy("AMR-01")
	tel.MotorTempMax = 75
	e.OnTelemetry(tel, at(0)) // raised yellow
	tel.MotorTempMax = 90
	e.OnTelemetry(tel, at(1)) // red
	tel.MotorTempMax = 40
	e.OnTelemetry(tel, at(2)) // cleared
	tel.MotorTempMax = 75
	e.OnTelemetry(tel, at(3)) // back before the ack: the same alarm re-opens, now yellow (was red)
	_ = e.Ack("AL-0042", "Ben", at(4))
	other := healthy("AMR-02")
	other.MotorTempMax = 75
	e.OnTelemetry(other, at(5)) // same rule, same zone: incident
	want := []string{
		"alarm.raised AL-0042 ", "alarm.severity AL-0042 ", "alarm.cleared AL-0042 ",
		"alarm.reopened AL-0042 ", "alarm.severity AL-0042 ", "alarm.acked AL-0042 Ben",
		"alarm.raised AL-0043 ", "incident.opened IN-0010 ",
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("transitions:\n got %q\nwant %q", got, want)
	}
}

func TestExternalConditions(t *testing.T) {
	cases := []struct {
		name  string
		rule  string
		steps []Severity
		want  []bool // on the board after each step
	}{
		{"TASK_LATE raises and clears like any alarm", TaskLate, []Severity{Yellow, OK}, []bool{true, true}},
		{"NO_CHARGER stays until acknowledged", NoCharger, []Severity{OK, Yellow, OK}, []bool{false, true, true}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			e := newEngine(t)
			e.OnTelemetry(healthy("AMR-01"), at(0))
			for i, sev := range c.steps {
				e.SetCondition("AMR-01", c.rule, sev, "dispatcher says so", at(float64(i+1)))
				if got := onBoard(e, "AMR-01", c.rule) != nil; got != c.want[i] {
					t.Fatalf("step %d: on board = %v, want %v", i, got, c.want[i])
				}
			}
			a := onBoard(e, "AMR-01", c.rule)
			if a.ClearedAt == nil || a.Zone == nil || *a.Zone != "A" {
				t.Errorf("want a cleared alarm in zone A, got %+v", a)
			}
			if err := e.Ack(a.ID, "Ben", at(9)); err != nil || onBoard(e, "AMR-01", c.rule) != nil {
				t.Errorf("acked and cleared: should leave the board (err %v)", err)
			}
		})
	}
}
