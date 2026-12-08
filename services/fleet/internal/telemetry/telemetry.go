// Package telemetry holds the robot messages defined in contracts/schemas, as Go types.
//
// The JSON Schemas in contracts/ are the source of truth; these structs mirror them by hand
// and telemetry_test.go checks them against the shared fixtures, so a drift fails CI.
package telemetry

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// Site is the MQTT topic segment for the fictional ATX-1 floor.
const Site = "atx1"

// Topic filters the server subscribes to. "+" matches exactly one topic level (the robot id).
const (
	TelemetryTopics = "fleet/" + Site + "/robots/+/telemetry"
	StatusTopics    = "fleet/" + Site + "/robots/+/status"
)

type Pose struct {
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Theta float64 `json:"theta"`
}

type Battery struct {
	SOC  float64 `json:"soc"`
	Temp float64 `json:"temp"`
}

// Telemetry is one 1 Hz sample from one robot.
type Telemetry struct {
	RobotID       string   `json:"robot_id"`
	Model         string   `json:"model"`
	Seq           int64    `json:"seq"`
	T             int64    `json:"t"`
	Pose          Pose     `json:"pose"`
	Speed         float64  `json:"speed"`
	State         string   `json:"state"`
	Battery       Battery  `json:"battery"`
	MotorTempMax  float64  `json:"motor_temp_max"`
	WifiRSSI      float64  `json:"wifi_rssi"`
	LocConfidence float64  `json:"loc_confidence"`
	PayloadKg     float64  `json:"payload_kg"`
	TaskID        *string  `json:"task_id"`
	ErrorCodes    []string `json:"error_codes"`
	// Path is the remaining route as [x, y] cell centres, next waypoint first.
	Path [][2]float64 `json:"path"`
}

// Status is a robot's retained online/offline message.
type Status struct {
	RobotID string `json:"robot_id"`
	Status  string `json:"status"`
}

// ParseTelemetry decodes one message strictly: unknown fields are an error, because they mean
// the simulator and server disagree about the contract.
func ParseTelemetry(data []byte) (Telemetry, error) {
	var t Telemetry
	dec := json.NewDecoder(strings.NewReader(string(data)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&t); err != nil {
		return Telemetry{}, fmt.Errorf("decode telemetry: %w", err)
	}
	if t.RobotID == "" {
		return Telemetry{}, errors.New("decode telemetry: missing robot_id")
	}
	return t, nil
}

// ParseStatus decodes a robot's online/offline message (contracts/schemas/status.schema.json).
func ParseStatus(data []byte) (Status, error) {
	var st Status
	dec := json.NewDecoder(strings.NewReader(string(data)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&st); err != nil {
		return Status{}, fmt.Errorf("decode status: %w", err)
	}
	if st.Status != "online" && st.Status != "offline" {
		return Status{}, fmt.Errorf("decode status: unknown status %q", st.Status)
	}
	return st, nil
}

// RobotIDFromTopic extracts {id} from "fleet/<site>/robots/{id}/<kind>".
func RobotIDFromTopic(topic string) (string, bool) {
	parts := strings.Split(topic, "/")
	if len(parts) != 5 || parts[0] != "fleet" || parts[2] != "robots" || parts[3] == "" {
		return "", false
	}
	return parts[3], true
}
