// Package site loads the floor map (contracts/site-atx1.json). The server only needs zones,
// to say where an alarm happened and to group alarms into incidents.
package site

import (
	"encoding/json"
	"fmt"
	"os"
)

type Zone struct {
	ID   string     `json:"id"`
	Name string     `json:"name"`
	Rect [4]float64 `json:"rect"` // x, y, width, height in metres
}

type Site struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Zones []Zone `json:"zones"`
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
	return &s, nil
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
