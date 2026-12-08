"""One simulated robot (M0: patrols back and forth along an aisle).

The robot is a pure function of (state, dt, rng): step() returns a new state and never reads
the clock or global randomness. Same seed → same run, which keeps tests deterministic and demos
repeatable. M1 replaces the patrol with A* navigation on the real floor map.
"""

import math
import random
from dataclasses import dataclass, replace

from .messages import Battery, Pose, Telemetry

PATROL_X = (5.0, 55.0)  # m, the aisle's ends
PATROL_Y = 10.0  # m
CRUISE_SPEED = 1.5  # m/s, an AMR's top speed
DRAIN_PER_SEC = 0.3 / 60  # %/s while moving (0.3 %/min)


@dataclass(frozen=True)
class RobotState:
    robot_id: str
    x: float
    heading: float  # rad: 0 = east, pi = west
    soc: float
    seq: int = 0


def initial_state(robot_id: str, rng: random.Random) -> RobotState:
    return RobotState(
        robot_id=robot_id, x=rng.uniform(*PATROL_X), heading=0.0, soc=rng.uniform(70, 95)
    )


def step(s: RobotState, dt: float) -> RobotState:
    """Advance dt seconds: drive along the aisle and turn around at each end."""
    direction = 1.0 if math.cos(s.heading) >= 0 else -1.0
    x = s.x + direction * CRUISE_SPEED * dt
    heading = s.heading
    lo, hi = PATROL_X
    if x >= hi:
        x, heading = hi - (x - hi), math.pi
    elif x <= lo:
        x, heading = lo + (lo - x), 0.0
    soc = max(0.0, s.soc - DRAIN_PER_SEC * dt)
    return replace(s, x=x, heading=heading, soc=soc, seq=s.seq + 1)


def telemetry(s: RobotState, now_ms: int, rng: random.Random) -> Telemetry:
    """The 1 Hz message for this state. Sensor readings get a little seeded noise."""
    return Telemetry(
        robot_id=s.robot_id,
        model="AMR",
        seq=s.seq,
        t=now_ms,
        pose=Pose(x=round(s.x, 3), y=PATROL_Y, theta=round(s.heading, 4)),
        speed=CRUISE_SPEED,
        state="NAVIGATING",
        battery=Battery(soc=round(s.soc, 2), temp=round(30 + rng.gauss(0, 0.2), 2)),
        motor_temp_max=round(45 + rng.gauss(0, 0.5), 1),
        wifi_rssi=round(-60 + rng.gauss(0, 1.5), 1),
        loc_confidence=round(min(1.0, 0.97 + rng.gauss(0, 0.01)), 3),
        payload_kg=0.0,
        task_id=None,
        error_codes=[],
    )
