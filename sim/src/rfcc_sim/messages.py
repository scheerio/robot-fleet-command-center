"""Robot messages defined in contracts/schemas, as Pydantic models.

The JSON Schemas in contracts/ are the source of truth. These models mirror them by hand, and
tests/test_messages.py checks them against the shared fixtures so a drift fails CI.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SITE = "atx1"

Model = Literal["AMR", "HUM"]
State = Literal["IDLE", "NAVIGATING", "WORKING", "CHARGING", "PAUSED", "FAULT", "ESTOP"]


class _Strict(BaseModel):
    # Unknown fields are an error: they mean the sim and the server disagree on the contract.
    model_config = ConfigDict(extra="forbid", frozen=True)


class Pose(_Strict):
    x: float
    y: float
    theta: float


class Battery(_Strict):
    soc: float = Field(ge=0, le=100)
    temp: float


class Telemetry(_Strict):
    robot_id: str = Field(pattern=r"^(AMR|HUM)-[0-9]{2,3}$")
    model: Model
    seq: int = Field(ge=0)
    t: int
    pose: Pose
    speed: float = Field(ge=0)
    state: State
    battery: Battery
    motor_temp_max: float
    wifi_rssi: float
    loc_confidence: float = Field(ge=0, le=1)
    payload_kg: float = Field(ge=0)
    task_id: str | None
    error_codes: list[str]
    path: list[tuple[float, float]] = Field(max_length=64)


Fault = Literal[
    "MOTOR_OVERHEAT",
    "BATTERY_DEGRADATION",
    "LOCALIZATION_LOSS",
    "BLOCKED_AISLE",
    "AP_FAILURE",
    "BUMPER_ESTOP",
    "ROBOT_CRASH",
]
ROBOT_FAULTS: tuple[Fault, ...] = (
    "MOTOR_OVERHEAT",
    "BATTERY_DEGRADATION",
    "LOCALIZATION_LOSS",
    "BUMPER_ESTOP",
    "ROBOT_CRASH",
)


class FaultRequest(_Strict):
    """Demo fault injection (contracts/schemas/fault.schema.json), sent by the fleet server."""

    fault: Fault
    robot_id: str | None = Field(default=None, pattern=r"^(AMR|HUM)-[0-9]{2,3}$")
    zone: Literal["A", "B", "C", "D"] | None = None


FAULT_TOPIC = f"fleet/{SITE}/sim/faults"


TASK_ID = r"^T-[0-9]{4,}$"
COMMAND_ID = r"^C-[0-9]{4,}$"
ROBOT_ID = r"^(AMR|HUM)-[0-9]{2,3}$"
TaskKind = Literal["PICK", "MOVE_TOTE", "CHARGE"]
CommandKind = Literal[
    "ASSIGN_TASK", "PAUSE", "RESUME", "RETURN_TO_DOCK", "CANCEL_TASK", "ESTOP", "CLEAR_ESTOP"
]


class Location(_Strict):
    label: str
    x: float
    y: float


class TaskAssignment(_Strict):
    """The task a command asks the robot to run (contracts/schemas/command.schema.json)."""

    task_id: str = Field(pattern=TASK_ID)
    kind: TaskKind
    pickup: Location | None
    dropoff: Location
    work_s: float = Field(ge=0)
    until_soc: float | None = Field(ge=0, le=100)


class RobotCommand(_Strict):
    """Server -> robot on fleet/atx1/robots/{id}/commands (QoS 1)."""

    command_id: str = Field(pattern=COMMAND_ID)
    robot_id: str = Field(pattern=ROBOT_ID)
    kind: CommandKind
    issued_at: int
    task: TaskAssignment | None
    task_id: str | None = Field(pattern=TASK_ID)


class CommandAck(_Strict):
    """Robot -> server on fleet/atx1/robots/{id}/acks (QoS 1)."""

    command_id: str = Field(pattern=COMMAND_ID)
    robot_id: str = Field(pattern=ROBOT_ID)
    result: Literal["accepted", "rejected"]
    reason: str | None
    t: int


class TaskEvent(_Strict):
    """Robot -> server on fleet/atx1/robots/{id}/tasks (QoS 1): finished or gave up a task."""

    task_id: str = Field(pattern=TASK_ID)
    robot_id: str = Field(pattern=ROBOT_ID)
    event: Literal["done", "failed"]
    reason: str | None
    t: int


class Status(_Strict):
    robot_id: str
    status: Literal["online", "offline"]


def topic(robot_id: str, kind: str) -> str:
    """MQTT topic for one robot's messages, e.g. fleet/atx1/robots/AMR-01/telemetry."""
    return f"fleet/{SITE}/robots/{robot_id}/{kind}"
