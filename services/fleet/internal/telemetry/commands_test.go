package telemetry

import (
	"encoding/json"
	"testing"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
)

func TestRobotMessagesMatchContracts(t *testing.T) {
	ack, err := ParseCommandAck(contracttest.Fixture(t, "command-ack.json"))
	if err != nil || ack.Result != "rejected" || ack.Reason == nil {
		t.Fatalf("ack = %+v, %v", ack, err)
	}
	contracttest.ValidateValue(t, contracttest.Schema(t, "command-ack.schema.json"), ack)

	ev, err := ParseTaskEvent(contracttest.Fixture(t, "task-event.json"))
	if err != nil || ev.Event != "done" || ev.TaskID != "T-0042" {
		t.Fatalf("event = %+v, %v", ev, err)
	}
	contracttest.ValidateValue(t, contracttest.Schema(t, "task-event.schema.json"), ev)

	// What we send must satisfy the schema the robot validates against.
	var cmd RobotCommand
	if err := json.Unmarshal(contracttest.Fixture(t, "command.assign.json"), &cmd); err != nil {
		t.Fatal(err)
	}
	schema := contracttest.Schema(t, "command.schema.json")
	contracttest.ValidateValue(t, schema, cmd)
	id := "T-0042"
	contracttest.ValidateValue(t, schema, RobotCommand{CommandID: "C-0002", RobotID: "HUM-01",
		Kind: "CANCEL_TASK", IssuedAt: 1, TaskID: &id})
}

func TestRobotMessagesAreStrict(t *testing.T) {
	if _, err := ParseCommandAck([]byte(`{"command_id":"C-1","result":"maybe"}`)); err == nil {
		t.Error("unknown result accepted")
	}
	if _, err := ParseTaskEvent([]byte(`{"task_id":"T-1","event":"done","extra":1}`)); err == nil {
		t.Error("unknown field accepted")
	}
	if got := CommandTopic("AMR-01"); got != "fleet/atx1/robots/AMR-01/commands" {
		t.Errorf("CommandTopic = %q", got)
	}
}
