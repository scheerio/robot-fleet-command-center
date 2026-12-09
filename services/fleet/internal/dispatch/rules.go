package dispatch

import (
	"fmt"
	"strings"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
)

const (
	// ChargeBelow sends a robot to charge before the 25 % low-battery alarm limit, so normal
	// operation never raises an alarm: an alarm should mean something is wrong.
	ChargeBelow = 30.0
	// ReserveMargin is kept on top of the task and the trip to a charger, in percentage
	// points of charge (not 10 % of the estimate, which would be a fraction of a point for a
	// short task and protect nothing).
	ReserveMargin = 10.0
	// ChargeTo is where a charge normally ends; ChargeShareAt is where a robot gives up its
	// dock early if another robot is waiting.
	ChargeTo      = 90.0
	ChargeShareAt = 80.0

	// Planning numbers: robots average below top speed (acceleration, turns, traffic), and
	// spend a few seconds handing over at the drop-off.
	speedFactor = 0.8
	dropWorkS   = 5.0
)

// maxPayloadKg is the heaviest load per task kind, so the energy estimate errs high.
var maxPayloadKg = map[string]float64{KindMoveTote: 30, KindPick: 4}

// Rule ids, in the order they're checked (a rejection names the first one that fails).
const (
	RuleCapability = "capability"
	RuleOnline     = "online"
	RuleIdle       = "idle"
	RuleOneTask    = "one_task"
	RuleCharge     = "charge_threshold"
	RuleReachable  = "reachable"
	RuleReserve    = "battery_reserve"
)

// Robot is what the rules need to know about one robot right now.
type Robot struct {
	ID     string
	Model  string
	State  string // from telemetry: IDLE, NAVIGATING, WORKING, CHARGING, PAUSED, FAULT, ESTOP
	Online bool
	SOC    float64
	Cell   site.Cell
	TaskID string // its active task on the server, "" if none
}

// Estimate is what a task would cost this robot.
type Estimate struct {
	Reachable  bool
	ToStartS   float64 // driving to the pickup (or the charger): the dispatcher's ranking key
	DurationS  float64 // from assignment to done
	EnergyPct  float64 // battery the task uses
	ToChargerP float64 // battery to drive from the drop-off to the nearest charger afterwards
}

// Verdict says whether a robot may take a task, and if not, which rule said no and why.
type Verdict struct {
	OK     bool
	Rule   string
	Reason string
}

func no(rule, format string, args ...any) Verdict {
	return Verdict{Rule: rule, Reason: fmt.Sprintf(format, args...)}
}

// Eligible applies SPEC §6's rules in order. The estimate is only looked at by the last two
// rules, so callers may pass a zero Estimate when they only need the cheap checks.
func Eligible(t *Task, r Robot, m Model, est Estimate) Verdict {
	switch {
	case !m.Can(t.Kind):
		return no(RuleCapability, "%s (%s) can't do %s tasks", r.ID, m.Name, t.Kind)
	case !r.Online:
		return no(RuleOnline, "%s is offline", r.ID)
	case r.State != "IDLE":
		return no(RuleIdle, "%s is %s, not idle", r.ID, stateWords(r.State))
	case r.TaskID != "" && r.TaskID != t.ID:
		return no(RuleOneTask, "%s already has %s", r.ID, r.TaskID)
	}
	if t.Kind == KindCharge {
		return Verdict{OK: true}
	}
	switch {
	case r.SOC < ChargeBelow:
		return no(RuleCharge, "%s needs charging (%.0f %% is below %.0f %%)", r.ID, r.SOC, ChargeBelow)
	case !est.Reachable:
		return no(RuleReachable, "%s has no route to %s", r.ID, where(t))
	case est.EnergyPct+est.ToChargerP+ReserveMargin > r.SOC:
		return no(RuleReserve, "%s's battery (%.0f %%) can't cover the task (%.1f %%), the trip to a charger (%.1f %%) and the %.0f %% reserve",
			r.ID, r.SOC, est.EnergyPct, est.ToChargerP, ReserveMargin)
	}
	return Verdict{OK: true}
}

func where(t *Task) string {
	if t.Pickup != nil {
		return t.Pickup.Label
	}
	return t.Dropoff.Label
}

func stateWords(s string) string {
	switch s {
	case "ESTOP":
		return "e-stopped"
	case "FAULT":
		return "faulted"
	}
	return strings.ToLower(s)
}

// Planner estimates tasks on one floor. Distances from every station and to the nearest
// charger are searched once up front; distances from a robot are searched per planning round.
type Planner struct {
	Site      *site.Site
	Models    Models
	toCharger site.Distances               // to the nearest charger, from any cell
	from      map[site.Cell]site.Distances // from each station (drop-offs and chargers)
}

func NewPlanner(s *site.Site, m Models) *Planner {
	p := &Planner{Site: s, Models: m, from: map[site.Cell]site.Distances{}}
	var chargers []site.Cell
	for _, st := range s.Stations {
		p.from[st.Cell()] = s.DistancesFrom(st.Cell())
		if st.Kind == "charger" {
			chargers = append(chargers, st.Cell())
		}
	}
	p.toCharger = s.DistancesFrom(chargers...)
	return p
}

// Estimate prices a task for a robot, given the distances from where the robot is now.
//
// Energy follows the same model the simulator's physics uses (contracts/robot-models.json):
// % per minute driving (more when loaded), working, plus the drive from the drop-off to the
// nearest charger, so a robot never takes a job that would strand it.
func (p *Planner) Estimate(t *Task, r Robot, fromRobot site.Distances) Estimate {
	m := p.Models[r.Model]
	drop := site.CellAt(t.Dropoff.X, t.Dropoff.Y)
	v := m.MaxSpeed * speedFactor
	minutes := func(steps int) float64 { return float64(steps) / v / 60 }

	if t.Kind == KindCharge || t.Pickup == nil {
		d := fromRobot.To(drop)
		if d < 0 {
			return Estimate{}
		}
		return Estimate{Reachable: true, ToStartS: float64(d) / v, DurationS: float64(d) / v,
			EnergyPct: minutes(d) * m.DrainMove}
	}
	pick := site.CellAt(t.Pickup.X, t.Pickup.Y)
	d1 := fromRobot.To(pick)
	dropField, ok := p.from[drop]
	if !ok {
		dropField = p.Site.DistancesFrom(drop)
	}
	d2 := dropField.To(pick) // the grid is undirected: drop -> pick = pick -> drop
	d3 := p.toCharger.To(drop)
	if d1 < 0 || d2 < 0 || d3 < 0 {
		return Estimate{}
	}
	workMin := (t.WorkS + dropWorkS) / 60
	return Estimate{
		Reachable: true,
		ToStartS:  float64(d1) / v,
		DurationS: float64(d1+d2)/v + t.WorkS + dropWorkS,
		EnergyPct: minutes(d1)*m.DrainMove + minutes(d2)*(m.DrainMove+m.DrainPerKg*maxPayloadKg[t.Kind]) +
			workMin*m.DrainWork,
		ToChargerP: minutes(d3) * m.DrainMove,
	}
}
