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
