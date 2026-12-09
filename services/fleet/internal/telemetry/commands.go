package telemetry

import (
	"encoding/json"
	"fmt"
	"strings"
)

// Topics for commands (server -> robot) and the robot's answers (robot -> server).
const (
	AckTopics       = "fleet/" + Site + "/robots/+/acks"
	TaskEventTopics = "fleet/" + Site + "/robots/+/tasks"
)

// CommandTopic is where one robot listens for commands.
func CommandTopic(robotID string) string { return "fleet/" + Site + "/robots/" + robotID + "/commands" }

// Location is a place on the floor (contracts/schemas/task.schema.json#/$defs/location).
type Location struct {
	Label string  `json:"label"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
}

// TaskAssignment is the task inside an ASSIGN_TASK or RETURN_TO_DOCK command.
type TaskAssignment struct {
	TaskID   string    `json:"task_id"`
	Kind     string    `json:"kind"`
	Pickup   *Location `json:"pickup"`
	Dropoff  Location  `json:"dropoff"`
	WorkS    float64   `json:"work_s"`
	UntilSOC *float64  `json:"until_soc"`
}

// RobotCommand is server -> robot (contracts/schemas/command.schema.json).
type RobotCommand struct {
	CommandID string          `json:"command_id"`
	RobotID   string          `json:"robot_id"`
	Kind      string          `json:"kind"`
	IssuedAt  int64           `json:"issued_at"`
	Task      *TaskAssignment `json:"task"`
	TaskID    *string         `json:"task_id"`
}

// CommandAck is the robot's answer to a command (contracts/schemas/command-ack.schema.json).
type CommandAck struct {
	CommandID string  `json:"command_id"`
	RobotID   string  `json:"robot_id"`
	Result    string  `json:"result"` // accepted | rejected
	Reason    *string `json:"reason"`
	T         int64   `json:"t"`
}

// TaskEvent is the robot reporting a finished or dropped task
// (contracts/schemas/task-event.schema.json).
type TaskEvent struct {
	TaskID  string  `json:"task_id"`
	RobotID string  `json:"robot_id"`
	Event   string  `json:"event"` // done | failed
	Reason  *string `json:"reason"`
	T       int64   `json:"t"`
}

func decodeStrict(data []byte, v any, what string) error {
	dec := json.NewDecoder(strings.NewReader(string(data)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("decode %s: %w", what, err)
	}
	return nil
}

// ParseCommandAck decodes an ack strictly.
func ParseCommandAck(data []byte) (CommandAck, error) {
	var a CommandAck
	if err := decodeStrict(data, &a, "command ack"); err != nil {
		return CommandAck{}, err
	}
	if a.Result != "accepted" && a.Result != "rejected" {
		return CommandAck{}, fmt.Errorf("decode command ack: unknown result %q", a.Result)
	}
	return a, nil
}

// ParseTaskEvent decodes a task event strictly.
func ParseTaskEvent(data []byte) (TaskEvent, error) {
	var e TaskEvent
	if err := decodeStrict(data, &e, "task event"); err != nil {
		return TaskEvent{}, err
	}
	if e.Event != "done" && e.Event != "failed" {
		return TaskEvent{}, fmt.Errorf("decode task event: unknown event %q", e.Event)
	}
	return e, nil
}
