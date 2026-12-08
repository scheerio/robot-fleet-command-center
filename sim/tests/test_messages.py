import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from rfcc_sim.messages import Status, Telemetry, topic

FIXTURES = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def test_telemetry_matches_contract_fixture() -> None:
    raw = (FIXTURES / "telemetry.valid.json").read_text()
    t = Telemetry.model_validate_json(raw)
    assert t.robot_id == "AMR-01"
    assert t.battery.soc == 76.4
    # Round-trips to exactly the fixture's JSON: same field names, nothing extra.
    assert json.loads(t.model_dump_json()) == json.loads(raw)


def test_status_matches_contract_fixture() -> None:
    s = Status.model_validate_json((FIXTURES / "status.offline.json").read_text())
    assert s.status == "offline"


def test_unknown_fields_are_rejected() -> None:
    raw = json.loads((FIXTURES / "telemetry.valid.json").read_text())
    raw["surprise"] = 1
    with pytest.raises(ValidationError):
        Telemetry.model_validate(raw)


def test_topic() -> None:
    assert topic("HUM-02", "telemetry") == "fleet/atx1/robots/HUM-02/telemetry"
