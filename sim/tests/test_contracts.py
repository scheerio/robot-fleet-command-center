"""The simulator's real output must satisfy the shared JSON Schemas in contracts/."""

import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from rfcc_sim.fleet import Fleet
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
