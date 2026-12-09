package tasks

import (
	"fmt"
	"math"
	"math/rand/v2"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// Generator makes the background workload: a steady trickle of orders plus an order wave
// every few minutes (a batch released to the floor at once), and now and then a spike, the
// way real fulfilment work arrives. Rates scale with how many capable robots are online, so a
// 30-robot and a 200-robot fleet are both kept busy but not hopelessly behind.
type Generator struct {
	site     *site.Site
	shelves  []site.ShelfSpot
	rng      *rand.Rand
	nextWave time.Time
	waves    int
}

const (
	steadyLoad = 0.5 // steady orders keep ~50 % of capable robots busy...
	// (With waves the average is ~65-70 %: busy, with room to drain a wave before the next. At
	// 0.6 it was ~80 %, and with random arrivals the queue never emptied.)
	waveEvery  = 5 * time.Minute // ...and waves add bursts on top
	waveShare  = 0.3             // a wave is about 30 % of capable robots' worth of tasks
	spikeEvery = 4               // every 4th wave is a spike...
	spikeSize  = 2.5             // ...2.5x the size
	// Backlog cap per kind, in tasks per capable robot: past this, generating more only makes
	// an unreadable queue.
	maxBacklogPerRobot = 2.0
)

// typicalS is a robot's whole cycle per task, used only to size the order rate: drive to the
// pickup, work, drive to the station, hand over, plus waiting behind other robots at busy
// stations. Measured on the simulated fleet at full load (30 robots, M4): tote tasks took a
// median 94 s, picks 162 s. The first guess (75 s / 130 s, travel and work only) left out the
// queuing, so "60 % busy" was really ~100 % and the backlog never drained between waves.
var typicalS = map[string]float64{dispatch.KindMoveTote: 95, dispatch.KindPick: 165}

func NewGenerator(s *site.Site, seed uint64, now time.Time) *Generator {
	return &Generator{site: s, shelves: s.ShelfSpots(), rng: rand.New(rand.NewPCG(seed, seed^0x5eed)),
		nextWave: now.Add(30 * time.Second)}
}

// Demand is the state the generator sizes its orders from.
type Demand struct {
	Capable  map[string]int // online robots able to do each kind
	Queued   map[string]int // tasks of each kind waiting
	Load     map[string]int // open tasks per drop-off station label
	Workload float64        // multiplier (1 = normal; demo mode can change it)
}

// Spec is a task to create (the manager gives it an id and stores it).
type Spec struct {
	Kind     string
	Priority string
	Pickup   telemetry.Location
	Dropoff  telemetry.Location
	WorkS    float64
	Wave     bool
}

// Tick returns the orders that arrived during the last dt.
//
// Steady orders are a Poisson process: arrivals are independent, so the count in a window of
// dt seconds has a Poisson distribution with mean rate x dt. That gives realistic clumps and
// gaps instead of one order every N seconds.
func (g *Generator) Tick(now time.Time, dt time.Duration, d Demand) []Spec {
	var out []Spec
	wave, spike := false, false
	if !now.Before(g.nextWave) {
		g.waves++
		wave, spike = true, g.waves%spikeEvery == 0
		g.nextWave = now.Add(waveEvery)
	}
	for _, kind := range []string{dispatch.KindMoveTote, dispatch.KindPick} {
		n := d.Capable[kind]
		if n == 0 || d.Workload <= 0 {
			continue
		}
		room := int(math.Ceil(maxBacklogPerRobot*float64(n))) - d.Queued[kind]
		rate := d.Workload * steadyLoad * float64(n) / typicalS[kind] // tasks per second
		count := g.poisson(rate * dt.Seconds())
		burst := 0
		if wave {
			size := waveShare * float64(n) * d.Workload
			if spike {
				size *= spikeSize
			}
			burst = int(math.Round(size))
		}
		for i := 0; i < count+burst && i < room; i++ {
			out = append(out, g.order(kind, i >= count, d.Load))
		}
	}
	return out
}

func (g *Generator) order(kind string, wave bool, load map[string]int) Spec {
	sp := g.shelves[g.rng.IntN(len(g.shelves))]
	x, y := sp.Cell.Center()
	s := Spec{Kind: kind, Wave: wave,
		Pickup: telemetry.Location{Label: fmt.Sprintf("%s @ %d", sp.Rack, sp.Cell.X), X: x, Y: y}}
	stationKind := "pack"
	s.WorkS = 6 + g.rng.Float64()*6
	if kind == dispatch.KindPick {
		stationKind, s.WorkS = "pick", 12+g.rng.Float64()*13
	}
	s.WorkS = math.Round(s.WorkS*10) / 10
	// Send it to the least-loaded station of its kind (ties at random), and count it so the
	// rest of this batch spreads out too. One popular station with a long queue is how
	// warehouse traffic gridlocks.
	stations := g.site.StationsOf(stationKind)
	best, ties := -1, 0
	for i, st := range stations {
		switch {
		case best < 0 || load[st.ID] < load[stations[best].ID]:
			best, ties = i, 1
		case load[st.ID] == load[stations[best].ID]:
			ties++
			if g.rng.IntN(ties) == 0 {
				best = i
			}
		}
	}
	st := stations[best]
	load[st.ID]++
	s.Dropoff = telemetry.Location{Label: st.ID, X: st.X, Y: st.Y}
	// Mostly routine work; waves carry more urgent (P1) orders.
	r := g.rng.Float64()
	p1 := 0.1
	if wave {
		p1 = 0.25
	}
	switch {
	case r < p1:
		s.Priority = "P1"
	case r < 0.7:
		s.Priority = "P2"
	default:
		s.Priority = "P3"
	}
	return s
}

// poisson draws from a Poisson distribution (Knuth's method; fine for the small means here).
func (g *Generator) poisson(mean float64) int {
	limit, k, p := math.Exp(-mean), 0, 1.0
	for {
		p *= g.rng.Float64()
		if p <= limit {
			return k
		}
		k++
	}
}
