package dispatch

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
)

// Model is one robot model's capabilities and energy use (contracts/robot-models.json, which
// the simulator's physics also reads, so estimates can't drift from how robots behave).
type Model struct {
	Name         string   `json:"name"`
	Capabilities []string `json:"capabilities"`
	MaxSpeed     float64  `json:"max_speed"`    // m/s
	Accel        float64  `json:"accel"`        // m/s^2
	DrainIdle    float64  `json:"drain_idle"`   // % per minute
	DrainMove    float64  `json:"drain_move"`   // % per minute while driving
	DrainWork    float64  `json:"drain_work"`   // % per minute while working
	DrainPerKg   float64  `json:"drain_per_kg"` // extra % per minute per kg carried
	ChargeRate   float64  `json:"charge_rate"`  // % per minute
}

// Can reports whether the model can do a task kind. Every robot can charge.
func (m Model) Can(kind string) bool {
	return kind == KindCharge || slices.Contains(m.Capabilities, kind)
}

// Models maps a model id (AMR, HUM) to its spec.
type Models map[string]Model

func LoadModels(path string) (Models, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read robot models: %w", err)
	}
	var doc struct {
		Models Models `json:"models"`
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("parse robot models: %w", err)
	}
	for _, id := range []string{"AMR", "HUM"} {
		if doc.Models[id].MaxSpeed <= 0 {
			return nil, fmt.Errorf("robot models: %s missing", id)
		}
	}
	return doc.Models, nil
}
