package dispatch

import (
	"sort"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
)

// Match pairs a task with the robot that should do it.
type Match struct {
	Task     *Task
	RobotID  string
	Estimate Estimate
}

// Plan matches queued tasks to robots for one dispatch round.
//
// Greedy, in queue order (P1 first): each task goes to the eligible robot that can *start*
// it soonest (drive time to the pickup), ties to the robot with more battery. Greedy isn't
// globally optimal (an optimal assignment would solve the whole cost matrix at once, e.g.
// with the Hungarian algorithm), but it is predictable, cheap and respects priority strictly,
// which matters more to operators than a few seconds saved. No preemption: a robot already
// working keeps its task even if a P1 arrives.
//
// One robot per pickup cell: a task whose shelf cell another robot is already heading to (an
// active task, or one matched earlier this round) waits in the queue for a later round. Two
// robots can't load from the same cell at once anyway, so the second would only queue in the
// aisle; enough of those turn an aisle into a car park (it happened on the live demo, when
// leftover tasks from a jam sent 27 robots to about 10 cells).
//
// queue must be sorted (see Before). busy holds the pickup cells of active tasks. needCharge
// collects robots that failed only the battery reserve rule: they should go and charge rather
// than wait for a smaller task.
func (p *Planner) Plan(queue []*Task, robots []Robot, busy map[site.Cell]bool) (matches []Match, needCharge map[string]bool) {
	needCharge = map[string]bool{}
	taken := map[string]bool{}
	claimed := map[site.Cell]bool{}
	for c := range busy {
		claimed[c] = true
	}
	fields := map[string]site.Distances{} // one BFS per candidate robot per round, lazily
	for _, t := range queue {
		pickup, hasPickup := PickupCell(t)
		if hasPickup && claimed[pickup] {
			continue
		}
		best, bestEst := -1, Estimate{}
		for i, r := range robots {
			if taken[r.ID] {
				continue
			}
			m := p.Models[r.Model]
			if v := Eligible(t, r, m, Estimate{Reachable: true}); !v.OK && v.Rule != RuleReserve {
				continue // cheap rules first; skip the search for robots that can't take it anyway
			}
			f, ok := fields[r.ID]
			if !ok {
				f = p.Site.DistancesFrom(r.Cell)
				fields[r.ID] = f
			}
			est := p.Estimate(t, r, f)
			if v := Eligible(t, r, m, est); !v.OK {
				if v.Rule == RuleReserve {
					needCharge[r.ID] = true
				}
				continue
			}
			if best < 0 || est.ToStartS < bestEst.ToStartS ||
				(est.ToStartS == bestEst.ToStartS && r.SOC > robots[best].SOC) {
				best, bestEst = i, est
			}
		}
		if best >= 0 {
			if hasPickup {
				claimed[pickup] = true
			}
			taken[robots[best].ID] = true
			delete(needCharge, robots[best].ID)
			matches = append(matches, Match{Task: t, RobotID: robots[best].ID, Estimate: bestEst})
		}
	}
	return matches, needCharge
}

// Docked is a robot with an active charge task at a charger.
type Docked struct {
	RobotID  string
	Charger  string
	SOC      float64
	Charging bool // arrived and charging (not still driving there)
}

// ChargePlan is one round of charger scheduling.
type ChargePlan struct {
	Assign  map[string]site.Station // robot id -> the charger it should go to
	Release []string                // charging robots that should give up their dock now
	Waiting []string                // robots still waiting for a dock, lowest battery first
}

// PlanCharging schedules the docks (6 for 30 robots, so they're a shared resource):
//
//   - Who needs to charge: idle, online robots with no task and less than ChargeBelow, or
//     whose battery can't cover any task with its reserve (needCharge from Plan). A busy robot
//     finishes its task first; the reserve rule guarantees it has the charge to.
//   - Who goes first: lowest battery first, each to the nearest free dock.
//   - Sharing: if robots are still waiting, robots charging at ChargeShareAt or more give up
//     their dock (fullest first), at most one per waiting robot. Otherwise a robot charges
//     to ChargeTo and its task ends by itself.
func (p *Planner) PlanCharging(robots []Robot, docked []Docked, needCharge map[string]bool) ChargePlan {
	plan := ChargePlan{Assign: map[string]site.Station{}}
	busy := map[string]bool{}
	for _, d := range docked {
		busy[d.Charger] = true
	}
	var queue []Robot
	for _, r := range robots {
		if r.Online && r.State == "IDLE" && r.TaskID == "" && (r.SOC < ChargeBelow || needCharge[r.ID]) {
			queue = append(queue, r)
		}
	}
	sort.SliceStable(queue, func(i, j int) bool {
		if queue[i].SOC != queue[j].SOC {
			return queue[i].SOC < queue[j].SOC
		}
		return queue[i].ID < queue[j].ID
	})
	for _, r := range queue {
		var best *site.Station
		bestD := -1
		f := p.Site.DistancesFrom(r.Cell)
		for _, ch := range p.Site.StationsOf("charger") {
			if busy[ch.ID] {
				continue
			}
			if d := f.To(ch.Cell()); d >= 0 && (bestD < 0 || d < bestD) {
				c := ch
				best, bestD = &c, d
			}
		}
		if best == nil {
			plan.Waiting = append(plan.Waiting, r.ID)
			continue
		}
		busy[best.ID] = true
		plan.Assign[r.ID] = *best
	}
	if len(plan.Waiting) > 0 {
		var full []Docked
		for _, d := range docked {
			if d.Charging && d.SOC >= ChargeShareAt {
				full = append(full, d)
			}
		}
		sort.SliceStable(full, func(i, j int) bool { return full[i].SOC > full[j].SOC })
		for i := 0; i < len(full) && i < len(plan.Waiting); i++ {
			plan.Release = append(plan.Release, full[i].RobotID)
		}
	}
	return plan
}

// PickupCell is the cell a task loads at, if it has a pickup (charge tasks don't).
func PickupCell(t *Task) (site.Cell, bool) {
	if t.Pickup == nil {
		return site.Cell{}, false
	}
	return site.CellAt(t.Pickup.X, t.Pickup.Y), true
}
