package dispatch

import (
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

func planner(t *testing.T) *Planner {
	t.Helper()
	s, err := site.Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	m, err := LoadModels(filepath.Join(contracttest.Dir(), "robot-models.json"))
	if err != nil {
		t.Fatal(err)
	}
	return NewPlanner(s, m)
}

func station(p *Planner, id string) site.Station {
	for _, s := range p.Site.Stations {
		if s.ID == id {
			return s
		}
	}
	panic(id)
}

func loc(label string, x, y float64) telemetry.Location {
	return telemetry.Location{Label: label, X: x, Y: y}
}

// tote is a MOVE_TOTE from a shelf spot in Zone A to PK-1.
func tote(p *Planner, id, prio string, created int64) *Task {
	return toteAt(p, id, prio, created, 60)
}

// toteAt is a tote task loading at shelf spot number spot.
func toteAt(p *Planner, id, prio string, created int64, spot int) *Task {
	sp := p.Site.ShelfSpots()[spot].Cell
	x, y := sp.Center()
	pk := station(p, "PK-1")
	pickup := loc("shelf", x, y)
	return &Task{ID: id, Kind: KindMoveTote, Priority: prio, Status: StatusQueued, Version: 1,
		Pickup: &pickup, Dropoff: loc("PK-1", pk.X, pk.Y), WorkS: 8, CreatedAt: created}
}

func amr(id string, x, y int, soc float64) Robot {
	return Robot{ID: id, Model: "AMR", State: "IDLE", Online: true, SOC: soc, Cell: site.Cell{X: x, Y: y}}
}

func TestEligibility(t *testing.T) {
	p := planner(t)
	task := tote(p, "T-0001", "P2", 0)
	charge := &Task{ID: "T-0002", Kind: KindCharge, Dropoff: loc("CH-1", 1.5, 10.5)}
	good := Estimate{Reachable: true, EnergyPct: 3, ToChargerP: 1}
	with := func(f func(*Robot)) Robot { r := amr("AMR-01", 10, 3, 60); f(&r); return r }
	hum := with(func(r *Robot) { r.ID, r.Model = "HUM-01", "HUM" })

	cases := []struct {
		name   string
		task   *Task
		robot  Robot
		est    Estimate
		rule   string // "" = eligible
		reason string // substring of the explanation
	}{
		{"idle AMR with charge takes a tote", task, with(func(*Robot) {}), good, "", ""},
		{"capability: a humanoid can't move totes", task, hum, good, RuleCapability, "can't do MOVE_TOTE"},
		{"online: offline robots get nothing", task, with(func(r *Robot) { r.Online = false }), good, RuleOnline, "offline"},
		{"idle: not while navigating", task, with(func(r *Robot) { r.State = "NAVIGATING" }), good, RuleIdle, "navigating"},
		{"idle: not while paused", task, with(func(r *Robot) { r.State = "PAUSED" }), good, RuleIdle, "paused"},
		{"idle: not while faulted", task, with(func(r *Robot) { r.State = "FAULT" }), good, RuleIdle, "faulted"},
		{"idle: not while e-stopped", task, with(func(r *Robot) { r.State = "ESTOP" }), good, RuleIdle, "e-stopped"},
		{"one task per robot", task, with(func(r *Robot) { r.TaskID = "T-0009" }), good, RuleOneTask, "already has T-0009"},
		{"re-checking its own task is fine", task, with(func(r *Robot) { r.TaskID = "T-0001" }), good, "", ""},
		{"charge threshold", task, with(func(r *Robot) { r.SOC = 29 }), good, RuleCharge, "needs charging"},
		{"reachable", task, with(func(*Robot) {}), Estimate{}, RuleReachable, "no route"},
		{"reserve: 3 + 1 + 10 fits in 14.5", task, with(func(r *Robot) { r.SOC = 30 }),
			Estimate{Reachable: true, EnergyPct: 15, ToChargerP: 4.5}, "", ""},
		{"reserve: task + charger trip + 10 % must fit", task, with(func(r *Robot) { r.SOC = 30 }),
			Estimate{Reachable: true, EnergyPct: 15, ToChargerP: 5.5}, RuleReserve, "can't cover"},
		{"a charge task skips the battery rules", charge, with(func(r *Robot) { r.SOC = 5 }), Estimate{}, "", ""},
		{"but still needs an idle robot", charge, with(func(r *Robot) { r.State = "PAUSED" }), Estimate{}, RuleIdle, "paused"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			v := Eligible(c.task, c.robot, p.Models[c.robot.Model], c.est)
			if v.OK != (c.rule == "") || v.Rule != c.rule || !strings.Contains(v.Reason, c.reason) {
				t.Errorf("got %+v, want rule %q with %q", v, c.rule, c.reason)
			}
		})
	}
}

func TestEstimate(t *testing.T) {
	p := planner(t)
	task := tote(p, "T-0001", "P2", 0)
	near, far := amr("AMR-01", 10, 8, 80), amr("AMR-02", 55, 3, 80)
	en := p.Estimate(task, near, p.Site.DistancesFrom(near.Cell))
	ef := p.Estimate(task, far, p.Site.DistancesFrom(far.Cell))
	if !en.Reachable || !ef.Reachable {
		t.Fatal("unreachable")
	}
	if en.ToStartS >= ef.ToStartS || en.DurationS >= ef.DurationS || en.EnergyPct >= ef.EnergyPct {
		t.Errorf("the nearer robot should be cheaper: near %+v far %+v", en, ef)
	}
	// A whole tote run is a few percent of battery and a minute or two: sanity, not precision.
	if en.EnergyPct < 0.3 || en.EnergyPct > 5 || en.DurationS < 20 || en.DurationS > 200 {
		t.Errorf("implausible estimate %+v", en)
	}
	// The same task for a humanoid (if it could) would be slower: speeds come from the models.
	h := near
	h.Model = "HUM"
	if eh := p.Estimate(task, h, p.Site.DistancesFrom(h.Cell)); eh.DurationS <= en.DurationS {
		t.Errorf("humanoid %v s should be slower than AMR %v s", eh.DurationS, en.DurationS)
	}
}

func TestPlan(t *testing.T) {
	p := planner(t)
	ids := func(ms []Match) []string {
		var out []string
		for _, m := range ms {
			out = append(out, m.Task.ID+">"+m.RobotID)
		}
		return out
	}
	shelf60, _ := PickupCell(tote(p, "T-X", "P2", 0))
	cases := []struct {
		name   string
		queue  []*Task
		robots []Robot
		busy   map[site.Cell]bool
		want   []string
		charge []string
	}{
		{"the robot that can start soonest wins",
			[]*Task{tote(p, "T-1", "P2", 0)},
			[]Robot{amr("AMR-FAR", 55, 3, 90), amr("AMR-NEAR", 12, 8, 50)}, nil,
			[]string{"T-1>AMR-NEAR"}, nil},
		{"a tie goes to the robot with more battery",
			[]*Task{tote(p, "T-1", "P2", 0)},
			[]Robot{amr("AMR-LOW", 12, 8, 50), amr("AMR-HIGH", 12, 8, 70)}, nil,
			[]string{"T-1>AMR-HIGH"}, nil},
		{"P1 is matched first, even if it is newer",
			[]*Task{tote(p, "T-P1", "P1", 9), tote(p, "T-P3", "P3", 1)},
			[]Robot{amr("AMR-01", 12, 8, 80)}, nil,
			[]string{"T-P1>AMR-01"}, nil},
		{"one task per robot per round",
			[]*Task{toteAt(p, "T-1", "P2", 0, 60), toteAt(p, "T-2", "P2", 1, 61)},
			[]Robot{amr("AMR-01", 12, 8, 80), amr("AMR-02", 40, 3, 80)}, nil,
			[]string{"T-1>AMR-01", "T-2>AMR-02"}, nil},
		{"one robot per pickup cell: the second task for a cell waits for a later round",
			[]*Task{toteAt(p, "T-1", "P2", 0, 60), toteAt(p, "T-2", "P2", 1, 60), toteAt(p, "T-3", "P2", 2, 61)},
			[]Robot{amr("AMR-01", 12, 8, 80), amr("AMR-02", 40, 3, 80)}, nil,
			[]string{"T-1>AMR-01", "T-3>AMR-02"}, nil},
		{"a pickup cell a robot is already heading to is skipped",
			[]*Task{toteAt(p, "T-1", "P2", 0, 60), toteAt(p, "T-2", "P2", 1, 61)},
			[]Robot{amr("AMR-01", 12, 8, 80)}, map[site.Cell]bool{shelf60: true},
			[]string{"T-2>AMR-01"}, nil},
		{"ineligible robots are skipped (busy, wrong model)",
			[]*Task{tote(p, "T-1", "P2", 0)},
			[]Robot{{ID: "HUM-01", Model: "HUM", State: "IDLE", Online: true, SOC: 90, Cell: site.Cell{X: 12, Y: 8}},
				{ID: "AMR-01", Model: "AMR", State: "WORKING", Online: true, SOC: 90, Cell: site.Cell{X: 12, Y: 8}}}, nil,
			nil, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, charge := p.Plan(c.queue, c.robots, c.busy)
			if !slices.Equal(ids(got), c.want) {
				t.Errorf("matches = %v, want %v", ids(got), c.want)
			}
			var gotCharge []string
			for id := range charge {
				gotCharge = append(gotCharge, id)
			}
			if !slices.Equal(gotCharge, c.charge) {
				t.Errorf("needCharge = %v, want %v", gotCharge, c.charge)
			}
		})
	}
}

func TestReserveFailureSendsRobotToCharge(t *testing.T) {
	// A long trip with a heavy energy model: battery above the threshold but not enough for
	// the task plus the reserve. Uses a hungrier copy of the AMR model to make that happen.
	p := planner(t)
	hungry := p.Models["AMR"]
	hungry.DrainMove *= 40
	p.Models = Models{"AMR": hungry, "HUM": p.Models["HUM"]}
	r := amr("AMR-01", 55, 3, 40)
	got, charge := p.Plan([]*Task{tote(p, "T-1", "P2", 0)}, []Robot{r}, nil)
	if len(got) != 0 || !charge["AMR-01"] {
		t.Fatalf("matches %v, needCharge %v: want no match and a trip to the charger", got, charge)
	}
	plan := p.PlanCharging([]Robot{r}, nil, charge)
	if _, ok := plan.Assign["AMR-01"]; !ok {
		t.Errorf("not sent to charge: %+v", plan)
	}
}

func TestPlanCharging(t *testing.T) {
	p := planner(t)
	chargers := p.Site.StationsOf("charger")
	allBusy := func(soc float64) []Docked {
		var d []Docked
		for i, ch := range chargers {
			d = append(d, Docked{RobotID: "AMR-9" + string(rune('0'+i)), Charger: ch.ID, SOC: soc, Charging: true})
		}
		return d
	}
	low := func(id string, soc float64, y int) Robot { return amr(id, 10, y, soc) }

	cases := []struct {
		name    string
		robots  []Robot
		docked  []Docked
		assign  map[string]string // robot -> charger
		release []string
		waiting []string
	}{
		{"nobody below the threshold, nothing to do",
			[]Robot{low("AMR-01", 31, 3)}, nil, map[string]string{}, nil, nil},
		{"a low robot goes to the nearest free charger",
			[]Robot{low("AMR-01", 25, 12)}, nil, map[string]string{"AMR-01": "CH-1"}, nil, nil},
		{"the nearest charger is taken: next nearest",
			[]Robot{low("AMR-01", 25, 12)}, []Docked{{RobotID: "AMR-50", Charger: "CH-1", SOC: 50}},
			map[string]string{"AMR-01": "CH-2"}, nil, nil},
		{"a busy robot finishes its task first",
			[]Robot{func() Robot { r := low("AMR-01", 25, 12); r.State = "NAVIGATING"; r.TaskID = "T-1"; return r }()},
			nil, map[string]string{}, nil, nil},
		{"offline robots aren't queued",
			[]Robot{func() Robot { r := low("AMR-01", 25, 12); r.Online = false; return r }()},
			nil, map[string]string{}, nil, nil},
		{"no free dock: wait, lowest battery first",
			[]Robot{low("AMR-02", 28, 3), low("AMR-01", 20, 4)}, allBusy(70),
			map[string]string{}, nil, []string{"AMR-01", "AMR-02"}},
		{"robots at 80 % or more give up their dock for waiting robots, fullest first",
			[]Robot{low("AMR-01", 20, 4)},
			append(allBusy(70)[:4], Docked{"AMR-81", "CH-5", 81, true}, Docked{"AMR-88", "CH-6", 88, true}),
			map[string]string{}, []string{"AMR-88"}, []string{"AMR-01"}},
		{"a robot still driving to its dock isn't released",
			[]Robot{low("AMR-01", 20, 4)},
			append(allBusy(70)[:5], Docked{"AMR-85", "CH-6", 85, false}),
			map[string]string{}, nil, []string{"AMR-01"}},
		{"nobody waiting: charge on to 90 %",
			nil, allBusy(85), map[string]string{}, nil, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := p.PlanCharging(c.robots, c.docked, nil)
			assign := map[string]string{}
			for r, ch := range got.Assign {
				assign[r] = ch.ID
			}
			if len(assign) != len(c.assign) {
				t.Errorf("assign = %v, want %v", assign, c.assign)
			}
			for r, ch := range c.assign {
				if assign[r] != ch {
					t.Errorf("assign = %v, want %v", assign, c.assign)
				}
			}
			if !slices.Equal(got.Release, c.release) || !slices.Equal(got.Waiting, c.waiting) {
				t.Errorf("release %v waiting %v, want %v %v", got.Release, got.Waiting, c.release, c.waiting)
			}
		})
	}
}

func TestQueueOrder(t *testing.T) {
	mk := func(id, prio string, requeues int, created int64) *Task {
		return &Task{ID: id, Priority: prio, Requeues: requeues, CreatedAt: created}
	}
	q := []*Task{mk("old-P3", "P3", 0, 1), mk("new-P2", "P2", 0, 9), mk("old-P2", "P2", 0, 2),
		mk("requeued-P2", "P2", 1, 50), mk("P1", "P1", 0, 99)}
	slices.SortFunc(q, func(a, b *Task) int {
		if Before(a, b) {
			return -1
		}
		return 1
	})
	var got []string
	for _, t := range q {
		got = append(got, t.ID)
	}
	want := []string{"P1", "requeued-P2", "old-P2", "new-P2", "old-P3"}
	if !slices.Equal(got, want) {
		t.Errorf("order = %v, want %v", got, want)
	}
}
