"""Robot models (contracts/robot-models.json): speeds, energy use and capabilities.

The simulator's physics and the fleet server's dispatcher read the same file, so the
dispatcher's travel-time and energy estimates can't drift from how the robots behave.
"""

import json
from dataclasses import dataclass
from pathlib import Path

from .messages import Model

DEFAULT_MODELS = Path(__file__).resolve().parents[3] / "contracts" / "robot-models.json"


@dataclass(frozen=True)
class ModelSpec:
    """Rates are % of battery per minute. Speeds in m/s, accelerations in m/s^2."""

    name: str
    capabilities: tuple[str, ...]
    max_speed: float
    accel: float
    drain_idle: float
    drain_move: float
    drain_work: float
    drain_per_kg: float  # extra drain per kg of payload while moving
    charge_rate: float


def load_models(path: Path = DEFAULT_MODELS) -> dict[Model, ModelSpec]:
    data = json.loads(path.read_text())["models"]
    return {
        "AMR": ModelSpec(**{**data["AMR"], "capabilities": tuple(data["AMR"]["capabilities"])}),
        "HUM": ModelSpec(**{**data["HUM"], "capabilities": tuple(data["HUM"]["capabilities"])}),
    }
