package site

import (
	"path/filepath"
	"testing"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
)

func TestZoneAt(t *testing.T) {
	s, err := Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		x, y float64
		want string
	}{{10, 10, "A"}, {50, 30, "D"}, {2, 20, "CHG"}, {30, 2, "SHIP"}, {-1, 5, ""}}
	for _, c := range cases {
		if got := s.ZoneAt(c.x, c.y); got != c.want {
			t.Errorf("ZoneAt(%v, %v) = %q, want %q", c.x, c.y, got, c.want)
		}
	}
}

func TestGrid(t *testing.T) {
	s, err := Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	if got := len(s.StationsOf("charger")); got != 6 {
		t.Errorf("chargers = %d, want 6", got)
	}
	spots := s.ShelfSpots()
	if len(spots) < 100 {
		t.Fatalf("only %d shelf spots", len(spots))
	}
	for _, sp := range spots {
		if !s.Passable(sp.Cell) || sp.Rack == "" {
			t.Fatalf("bad shelf spot %+v", sp)
		}
	}
	pk1 := s.StationsOf("pack")[0].Cell()
	d := s.DistancesFrom(pk1)
	if d.To(pk1) != 0 {
		t.Error("distance to itself must be 0")
	}
	// Every station can reach every other one, and a step to a neighbour is 1.
	for _, st := range s.Stations {
		if d.To(st.Cell()) < 0 {
			t.Errorf("%s unreachable from PK-1", st.ID)
		}
	}
	if got := d.To(Cell{pk1.X + 1, pk1.Y}); got != 1 {
		t.Errorf("neighbour distance = %d, want 1", got)
	}
	// Racks are walls: going from one side of a rack to the other takes a detour.
	a, b := spots[0].Cell, Cell{spots[0].Cell.X, spots[0].Cell.Y + 2}
	if s.Passable(b) && s.DistancesFrom(a).To(b) <= 2 {
		t.Errorf("drove through a rack from %v to %v", a, b)
	}
	if s.DistancesFrom(a).To(Cell{-1, 0}) != -1 {
		t.Error("off the map must be unreachable")
	}
}

// Parking must be drivable and must not block a station or its doorstep, or parked robots
// would cause the very congestion they're parked to avoid.
func TestParkingSpots(t *testing.T) {
	s, err := Load(filepath.Join(contracttest.Dir(), "site-atx1.json"))
	if err != nil {
		t.Fatal(err)
	}
	spots := s.ParkingSpots()
	if len(spots) < 40 {
		t.Fatalf("%d parking spots; 30 robots need room to spread out", len(spots))
	}
	for _, c := range spots {
		if !s.Passable(c) {
			t.Errorf("parking spot %v is inside a rack or off the floor", c)
		}
		for _, st := range s.Stations {
			sc := st.Cell()
			if d := abs(c.X-sc.X) + abs(c.Y-sc.Y); d <= 1 {
				t.Errorf("parking spot %v is on or beside station %s", c, st.ID)
			}
		}
	}
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}
