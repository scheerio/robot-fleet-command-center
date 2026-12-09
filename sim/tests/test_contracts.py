"""The simulator's real output must satisfy the shared JSON Schemas in contracts/."""

import json
from pathlib import Path
from typing import Any, get_args

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from rfcc_sim.messages import (
    CommandAck,
    CommandKind,
    Fault,
    FaultRequest,
    RobotCommand,
    TaskEvent,
)
from rfcc_sim.models import DEFAULT_MODELS, load_models
from rfcc_sim.site import DEFAULT_SITE, load_site
from rfcc_sim.standalone import StandaloneFleet

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"


def registry() -> Registry[Any]:
    """Every schema, keyed by its $id, so cross-file $refs resolve without the network."""
    resources = []
    for f in sorted((CONTRACTS / "schemas").glob("*.json")):
        schema = json.loads(f.read_text())
        resources.append((schema["$id"], Resource.from_contents(schema)))
    return Registry().with_resources(resources)


def validator(name: str) -> Draft202012Validator:
    schema = json.loads((CONTRACTS / "schemas" / name).read_text())
    return Draft202012Validator(schema, registry=registry())


@pytest.mark.parametrize(
    ("schema", "fixture"),
    [
        ("telemetry.schema.json", "telemetry.valid.json"),
        ("status.schema.json", "status.offline.json"),
        ("ws.schema.json", "ws.snapshot.json"),
        ("fault.schema.json", "fault.ap.json"),
        ("ack.schema.json", "ack.json"),
        ("history.schema.json", "history.json"),
        ("kpis.schema.json", "kpis.json"),
        ("task.schema.json", "task.json"),
        ("command.schema.json", "command.assign.json"),
        ("command-ack.schema.json", "command-ack.json"),
        ("task-event.schema.json", "task-event.json"),
        ("command-request.schema.json", "command-request.json"),
        ("task-action.schema.json", "task-action.json"),
        ("dispatch-control.schema.json", "dispatch-control.json"),
        ("audit.schema.json", "audit.json"),
        ("ws.schema.json", "ws.dispatch.json"),
        ("replay.schema.json", "replay.json"),
    ],
)
def test_fixtures_match_schemas(schema: str, fixture: str) -> None:
    validator(schema).validate(json.loads((CONTRACTS / "fixtures" / fixture).read_text()))


def test_site_map_matches_schema() -> None:
    validator("site.schema.json").validate(json.loads(DEFAULT_SITE.read_text()))


def test_simulated_telemetry_matches_schema() -> None:
    v = validator("telemetry.schema.json")
    fleet = StandaloneFleet(load_site(), 8, 2, seed=3)
    for second in range(60):
        for _ in range(10):
            fleet.step(0.1)
        for r in fleet.robots:
            v.validate(json.loads(fleet.telemetry(r, second * 1000).model_dump_json()))


def test_fault_requests_match_contract() -> None:
    schema = json.loads((CONTRACTS / "schemas" / "fault.schema.json").read_text())
    assert set(schema["properties"]["fault"]["enum"]) == set(get_args(Fault))
    FaultRequest.model_validate_json((CONTRACTS / "fixtures" / "fault.ap.json").read_text())
    for fault in get_args(Fault):
        validator("fault.schema.json").validate(
            json.loads(FaultRequest(fault=fault).model_dump_json(exclude_none=True))
        )


def test_robot_models_match_schema() -> None:
    validator("robot-models.schema.json").validate(json.loads(DEFAULT_MODELS.read_text()))
    assert load_models()["HUM"].capabilities == ("PICK",)


def test_robot_messages_round_trip_the_fixtures() -> None:
    def fixture(name: str) -> str:
        return (CONTRACTS / "fixtures" / name).read_text()

    RobotCommand.model_validate_json(fixture("command.assign.json"))
    CommandAck.model_validate_json(fixture("command-ack.json"))
    TaskEvent.model_validate_json(fixture("task-event.json"))
    schema = json.loads((CONTRACTS / "schemas" / "command.schema.json").read_text())
    assert set(schema["properties"]["kind"]["enum"]) == set(get_args(CommandKind))


def test_simulated_acks_and_task_events_match_schemas() -> None:
    fleet = StandaloneFleet(load_site(), 4, 1, seed=2)
    cmd = RobotCommand.model_validate_json(
        (CONTRACTS / "fixtures" / "command.assign.json").read_text()
    )
    acks = [fleet.handle(cmd.model_copy(update={"robot_id": r.id})) for r in fleet.robots[:2]]
    acks.append(fleet.handle(cmd.model_copy(update={"robot_id": "AMR-01", "kind": "RESUME"})))
    for ack in acks:
        validator("command-ack.schema.json").validate(json.loads(ack.model_dump_json()))
    for _ in range(3000):
        fleet.step(0.1)
    events = fleet.take_events()
    assert {e.event for e in events} >= {"done"}
    for ev in events:
        validator("task-event.schema.json").validate(json.loads(ev.model_dump_json()))
