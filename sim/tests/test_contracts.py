"""The simulator's real output must satisfy the shared JSON Schemas in contracts/."""

import json
from pathlib import Path
from typing import Any, get_args

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from rfcc_sim.fleet import Fleet
from rfcc_sim.messages import Fault, FaultRequest
from rfcc_sim.site import DEFAULT_SITE, load_site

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
    ],
)
def test_fixtures_match_schemas(schema: str, fixture: str) -> None:
    validator(schema).validate(json.loads((CONTRACTS / "fixtures" / fixture).read_text()))


def test_site_map_matches_schema() -> None:
    validator("site.schema.json").validate(json.loads(DEFAULT_SITE.read_text()))


def test_simulated_telemetry_matches_schema() -> None:
    v = validator("telemetry.schema.json")
    fleet = Fleet(load_site(), 8, 2, seed=3)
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
