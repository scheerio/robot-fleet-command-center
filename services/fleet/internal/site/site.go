// Package site loads the floor map (contracts/site-atx1.json): zones, to say where an alarm
// happened and to group alarms into incidents; and the drivable grid, so the dispatcher can
// estimate how far a robot has to drive.
package site

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"sort"
)

type Zone struct {
	ID   string     `json:"id"`
	Name string     `json:"name"`
	Rect [4]float64 `json:"rect"` // x, y, width, height in metres
}

// Parking is an area where idle robots wait; every cell in it is one spot.
type Parking struct {
	ID   string     `json:"id"`
	Rect [4]float64 `json:"rect"`
}

type Rack struct {
	ID   string     `json:"id"`
	Zone string     `json:"zone"`
	Rect [4]float64 `json:"rect"`
}

type Station struct {
	ID   string  `json:"id"`
	Kind string  `json:"kind"` // pick | pack | dock | charger
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
}

// Cell is one 1 m grid square, by its integer coordinates.
type Cell struct{ X, Y int }

// CellAt returns the cell containing (x, y).
func CellAt(x, y float64) Cell { return Cell{int(math.Floor(x)), int(math.Floor(y))} }

// Center is the middle of the cell, in metres.
func (c Cell) Center() (float64, float64) { return float64(c.X) + 0.5, float64(c.Y) + 0.5 }

func (s Station) Cell() Cell { return CellAt(s.X, s.Y) }

type Site struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Width    int       `json:"width_m"`
	Height   int       `json:"height_m"`
	Zones    []Zone    `json:"zones"`
	Racks    []Rack    `json:"racks"`
	Stations []Station `json:"stations"`
	Parking  []Parking `json:"parking"`

	blocked []bool // per cell, row-major: inside a rack
}

func Load(path string) (*Site, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read site map: %w", err)
	}
	var s Site
	if err := json.Unmarshal(data, &s); err != nil {
		return nil, fmt.Errorf("parse site map: %w", err)
	}
	s.blocked = make([]bool, s.Width*s.Height)
	for _, r := range s.Racks {
		x, y, w, h := r.Rect[0], r.Rect[1], r.Rect[2], r.Rect[3]
		for i := int(math.Floor(x)); i < int(math.Ceil(x+w)); i++ {
			for j := int(math.Floor(y)); j < int(math.Ceil(y+h)); j++ {
				if s.inside(Cell{i, j}) {
					s.blocked[j*s.Width+i] = true
				}
			}
		}
	}
	return &s, nil
}

func (s *Site) inside(c Cell) bool { return c.X >= 0 && c.Y >= 0 && c.X < s.Width && c.Y < s.Height }

// Passable reports whether a robot can drive through the cell (on the floor, not in a rack).
func (s *Site) Passable(c Cell) bool { return s.inside(c) && !s.blocked[c.Y*s.Width+c.X] }

// StationsOf lists the stations of one kind, in map order.
func (s *Site) StationsOf(kind string) []Station {
	var out []Station
	for _, st := range s.Stations {
		if st.Kind == kind {
			out = append(out, st)
		}
	}
	return out
}

// ShelfSpot is an aisle cell directly beside a rack, where a robot stops to load or pick.
type ShelfSpot struct {
	Cell Cell
	Rack string
}

// ShelfSpots lists every shelf spot, sorted by cell (the simulator uses the same rule).
func (s *Site) ShelfSpots() []ShelfSpot {
	seen := map[Cell]string{}
	for _, r := range s.Racks {
		x, y, w, h := r.Rect[0], r.Rect[1], r.Rect[2], r.Rect[3]
		for i := int(math.Floor(x)); i < int(math.Ceil(x+w)); i++ {
			for _, c := range []Cell{{i, int(math.Floor(y)) - 1}, {i, int(math.Ceil(y + h))}} {
				if s.Passable(c) {
					seen[c] = r.ID
				}
			}
		}
	}
	out := make([]ShelfSpot, 0, len(seen))
	for c, rack := range seen {
		out = append(out, ShelfSpot{c, rack})
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i].Cell, out[j].Cell
		return a.X < b.X || (a.X == b.X && a.Y < b.Y)
	})
	return out
}

// Distances is a breadth-first search over the drivable grid from one or more cells: the
// number of 1 m steps (4-connected, like the robots drive) to every cell, or -1 where
// unreachable. On a grid with unit steps, BFS gives the same shortest paths as A*, for every
// cell at once, which is what the dispatcher wants (one search per idle robot per round).
type Distances struct {
	width int
	steps []int32
}

// To returns the number of steps to c, or -1 if c can't be reached.
func (d Distances) To(c Cell) int {
	if c.X < 0 || c.Y < 0 || c.X >= d.width || c.Y*d.width+c.X >= len(d.steps) {
		return -1
	}
	return int(d.steps[c.Y*d.width+c.X])
}

// DistancesFrom searches outward from all the given cells at once (a multi-source BFS: the
// result is the distance to the nearest of them).
func (s *Site) DistancesFrom(from ...Cell) Distances {
	d := Distances{width: s.Width, steps: make([]int32, s.Width*s.Height)}
	for i := range d.steps {
		d.steps[i] = -1
	}
	queue := make([]Cell, 0, len(d.steps))
	for _, c := range from {
		if s.inside(c) && d.steps[c.Y*s.Width+c.X] < 0 {
			d.steps[c.Y*s.Width+c.X] = 0
			queue = append(queue, c)
		}
	}
	for head := 0; head < len(queue); head++ {
		c := queue[head]
		next := d.steps[c.Y*s.Width+c.X] + 1
		for _, n := range [4]Cell{{c.X + 1, c.Y}, {c.X - 1, c.Y}, {c.X, c.Y + 1}, {c.X, c.Y - 1}} {
			if s.Passable(n) && d.steps[n.Y*s.Width+n.X] < 0 {
				d.steps[n.Y*s.Width+n.X] = next
				queue = append(queue, n)
			}
		}
	}
	return d
}

// ZoneAt returns the id of the zone containing (x, y), or "" outside every zone.
func (s *Site) ZoneAt(x, y float64) string {
	for _, z := range s.Zones {
		if x >= z.Rect[0] && x < z.Rect[0]+z.Rect[2] && y >= z.Rect[1] && y < z.Rect[1]+z.Rect[3] {
			return z.ID
		}
	}
	return ""
}

// ParkingSpots lists every parking cell, in map order.
func (s *Site) ParkingSpots() []Cell {
	var out []Cell
	for _, p := range s.Parking {
		x, y, w, h := p.Rect[0], p.Rect[1], p.Rect[2], p.Rect[3]
		for j := int(math.Floor(y)); j < int(math.Ceil(y+h)); j++ {
			for i := int(math.Floor(x)); i < int(math.Ceil(x+w)); i++ {
				out = append(out, Cell{i, j})
			}
		}
	}
	return out
}
