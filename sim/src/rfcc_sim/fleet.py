"""The simulated fleet: robots running errands on the floor, with traffic rules and simple
battery and thermal physics.

Everything advances in `Fleet.step(dt)` and reads randomness only from the fleet's seeded RNG,
never the wall clock, so the same seed and the same sequence of calls give the same run. That
keeps tests deterministic and demos repeatable.

Traffic rule (cell reservations): a robot always holds the cell it's in, and must reserve the
next cell on its path before driving into it. Two robots can therefore never be in the same
cell. If the next cell stays taken for a few seconds (someone parked, or a head-on meeting in
an aisle), the robot replans around the cells other robots are holding. If there's no way
around, it backs off for a random 1-3 s and tries again, which breaks symmetric standoffs.
"""

import math
import random
from dataclasses import dataclass, field
from typing import Literal

from .astar import astar
from .messages import Battery, Model, Pose, State, Telemetry
from .site import Cell, Site, Station, center

# --- robot models -------------------------------------------------------------------------
# Rates are % of battery per minute. Speeds in m/s, accelerations in m/s^2.


@dataclass(frozen=True)
class ModelSpec:
    max_speed: float
    accel: float
    drain_idle: float
    drain_move: float
    drain_work: float
    drain_per_kg: float  # extra drain per kg of payload while moving
    charge_rate: float


SPECS: dict[Model, ModelSpec] = {
    # Tote AMR: fast, efficient, carries up to 30 kg.
    "AMR": ModelSpec(1.5, 1.0, 0.15, 0.5, 0.3, 0.01, 3.0),
    # Humanoid: slower, and picking with two arms costs more than walking.
    "HUM": ModelSpec(0.8, 0.6, 0.25, 0.9, 1.1, 0.02, 2.0),
}

LOW_BATTERY = 25.0  # % : finish the current errand, then go charge
CRITICAL_BATTERY = 12.0  # % : too low to start an errand; wait for a free charger
CHARGED = 90.0  # % : leave the charger
REPLAN_AFTER = 3.0  # s blocked before looking for another way round
MAX_PATH_POINTS = 64  # telemetry carries at most this many waypoints
TAU_BATTERY = 400.0  # s, battery temperature time constant
TAU_MOTOR = 150.0  # s, motor / joint temperature time constant

Kind = Literal["goto", "work"]


@dataclass
class Leg:
    """One step of an errand: drive to a cell, or work in place for a while."""

    kind: Kind
    cell: Cell | None = None
    seconds: float = 0.0
    payload_after: float | None = None  # kg carried once this leg finishes


@dataclass
class Robot:
    id: str
    model: Model
    cell: Cell
    x: float
    y: float
    theta: float = 0.0
    speed: float = 0.0
    state: State = "IDLE"
    soc: float = 80.0
    battery_temp: float = 24.0
    motor_temp: float = 30.0
    payload: float = 0.0
    seq: int = 0
    next_cell: Cell | None = None
    path: list[Cell] = field(default_factory=list)
    legs: list[Leg] = field(default_factory=list)
    timer: float = 0.0  # seconds left in the current IDLE / WORKING period
    blocked_for: float = 0.0
    charger: Station | None = None
    errands_done: int = 0

    @property
    def spec(self) -> ModelSpec:
        return SPECS[self.model]


# --- relaxation ---------------------------------------------------------------------------


def relax(value: float, target: float, tau: float, dt: float) -> float:
    """First-order lag: move `value` toward `target` with time constant tau.

    After tau seconds the gap has shrunk to 1/e (~37 %). Temperatures in real machines behave
    this way: they chase a target set by the current load, quickly at first, then slowly.
    """
    return target + (value - target) * math.exp(-dt / tau)


# --- the fleet ----------------------------------------------------------------------------


class Fleet:
    def __init__(self, site: Site, n_amr: int, n_hum: int, seed: int) -> None:
        self.site = site
        self.rng = random.Random(seed)
        self.reserved: dict[Cell, str] = {}  # cell -> id of the robot holding it
        self.chargers_claimed: dict[str, str] = {}  # charger id -> robot id
        self.robots: list[Robot] = []
        # Start everyone on distinct free cells in the shipping and charging areas.
        start_cells = [
            (i, j)
            for i in range(site.width)
            for j in range(site.height)
            if site.passable((i, j)) and site.zone_at(i + 0.5, j + 0.5) in ("SHIP", "CHG")
        ]
        self.rng.shuffle(start_cells)
        ids: list[tuple[Model, str]] = [("AMR", f"AMR-{k:02d}") for k in range(1, n_amr + 1)]
        ids += [("HUM", f"HUM-{k:02d}") for k in range(1, n_hum + 1)]
        for (model, rid), c in zip(ids, start_cells, strict=False):
            x, y = center(c)
            r = Robot(rid, model, c, x, y, soc=self.rng.uniform(40, 95))
            r.timer = self.rng.uniform(0, 5)
            self.reserved[c] = rid
            self.robots.append(r)

    # --- per-tick update ----------------------------------------------------------------

    def step(self, dt: float) -> None:
        for r in self.robots:
            self._behave(r, dt)
            self._physics(r, dt)

    def _behave(self, r: Robot, dt: float) -> None:
        if r.state == "NAVIGATING":
            if self._drive(r, dt):
                self._next_leg(r)
        elif r.state == "WORKING":
            r.timer -= dt
            if r.timer <= 0:
                leg = r.legs.pop(0)
                if leg.payload_after is not None:
                    r.payload = leg.payload_after
                self._next_leg(r)
        elif r.state == "CHARGING":
            if r.soc >= CHARGED:
                self._release_charger(r)
                r.state, r.timer = "IDLE", self.rng.uniform(1, 3)
        elif r.state == "IDLE":
            r.timer -= dt
            if r.timer <= 0:
                self._plan_next(r)

    def _plan_next(self, r: Robot) -> None:
        """Pick the robot's next job: charge if low, otherwise a new errand."""
        if r.soc < LOW_BATTERY and self._claim_charger(r):
            assert r.charger is not None
            r.legs = [Leg("goto", r.charger.cell)]
        elif r.soc < CRITICAL_BATTERY:
            r.timer = 5.0  # every charger is taken: stay put and ask again shortly
            return
        else:
            r.legs = self._errand(r)
        self._next_leg(r)

    def _errand(self, r: Robot) -> list[Leg]:
        shelf = self.rng.choice(self.site.shelf_spots)
        if r.model == "AMR":
            # Fetch a tote from a shelf and take it to a pack-out station.
            pack = self.rng.choice(self.site.stations_of("pack"))
            return [
                Leg("goto", shelf),
                Leg("work", seconds=self.rng.uniform(6, 12), payload_after=self.rng.uniform(8, 30)),
                Leg("goto", pack.cell),
                Leg("work", seconds=self.rng.uniform(4, 6), payload_after=0.0),
            ]
        # Humanoid: pick items from a shelf and drop them at a pick station.
        pick = self.rng.choice(self.site.stations_of("pick"))
        return [
            Leg("goto", shelf),
            Leg("work", seconds=self.rng.uniform(12, 25), payload_after=self.rng.uniform(1, 4)),
            Leg("goto", pick.cell),
            Leg("work", seconds=self.rng.uniform(4, 6), payload_after=0.0),
        ]

    def _next_leg(self, r: Robot) -> None:
        if not r.legs:
            if r.charger is not None and r.cell == r.charger.cell:
                r.state = "CHARGING"
                return
            r.errands_done += 1
            r.state, r.timer = "IDLE", self.rng.uniform(1, 4)
            return
        leg = r.legs[0]
        if leg.kind == "work":
            r.state, r.timer = "WORKING", leg.seconds
            return
        assert leg.cell is not None
        r.legs.pop(0)
        r.path = astar(r.cell, leg.cell, self.site.neighbors) or []
        r.state, r.blocked_for = "NAVIGATING", 0.0
        if not r.path and r.cell != leg.cell:  # unreachable: skip this errand
            r.legs = []
            r.state, r.timer = "IDLE", 1.0

    def _drive(self, r: Robot, dt: float) -> bool:
        """Advance along the path for dt seconds. Returns True on arrival at the goal."""
        remaining = dt
        spec = r.spec
        while remaining > 1e-9:
            if r.next_cell is None:
                if not r.path:
                    r.speed = 0.0
                    return True
                if not self._try_reserve(r, r.path[0]):
                    r.speed = 0.0
                    r.blocked_for += remaining
                    if r.blocked_for >= REPLAN_AFTER:
                        self._replan_around_traffic(r)
                    return False
                r.next_cell = r.path.pop(0)
                r.blocked_for = 0.0
            tx, ty = center(r.next_cell)
            dist = math.hypot(tx - r.x, ty - r.y)
            # Accelerate toward max speed, but slow down in time to stop at the goal:
            # v^2 = 2 a d is the fastest speed from which you can still stop within d.
            to_goal = dist + len(r.path)
            v = min(spec.max_speed, r.speed + spec.accel * remaining)
            v = min(v, math.sqrt(2 * spec.accel * to_goal))
            v = max(v, 0.05)  # never creep so slowly that we never arrive
            if dist > 1e-9:
                r.theta = math.atan2(ty - r.y, tx - r.x)
            if v * remaining >= dist:
                # Reach the next cell's centre; hand back the cell we just left.
                r.x, r.y = tx, ty
                self._release(r.cell, r.id)
                r.cell, r.next_cell = r.next_cell, None
                remaining -= dist / v
            else:
                r.x += (tx - r.x) / dist * v * remaining
                r.y += (ty - r.y) / dist * v * remaining
                remaining = 0.0
            r.speed = v
        return False

    def _replan_around_traffic(self, r: Robot) -> None:
        goal = r.path[-1] if r.path else r.cell
        occupied = {c for c, owner in self.reserved.items() if owner != r.id}
        detour = astar(r.cell, goal, self.site.neighbors, blocked=lambda c: c in occupied)
        if detour and detour[0] not in occupied:
            r.path = detour
            r.blocked_for = 0.0
        else:
            # No way round right now. Back off for a random moment before trying again, so two
            # robots blocking each other don't keep retrying in lockstep.
            r.blocked_for = REPLAN_AFTER - self.rng.uniform(1, 3)

    # --- reservations and chargers ------------------------------------------------------

    def _try_reserve(self, r: Robot, c: Cell) -> bool:
        owner = self.reserved.get(c)
        if owner is None or owner == r.id:
            self.reserved[c] = r.id
            return True
        return False

    def _release(self, c: Cell, rid: str) -> None:
        if self.reserved.get(c) == rid:
            del self.reserved[c]

    def _claim_charger(self, r: Robot) -> bool:
        free = [s for s in self.site.stations_of("charger") if s.id not in self.chargers_claimed]
        if not free:
            return False
        nearest = min(free, key=lambda s: abs(s.x - r.x) + abs(s.y - r.y))
        self.chargers_claimed[nearest.id] = r.id
        r.charger = nearest
        return True

    def _release_charger(self, r: Robot) -> None:
        if r.charger is not None:
            self.chargers_claimed.pop(r.charger.id, None)
            r.charger = None

    # --- physics ------------------------------------------------------------------------

    def _physics(self, r: Robot, dt: float) -> None:
        spec = r.spec
        if r.state == "CHARGING":
            rate = spec.charge_rate * (0.4 if r.soc > 80 else 1.0)  # taper near full
        elif r.state == "NAVIGATING" and r.speed > 0:
            rate = -(spec.drain_move + spec.drain_per_kg * r.payload)
        elif r.state == "WORKING":
            rate = -spec.drain_work
        else:
            rate = -spec.drain_idle
        r.soc = min(100.0, max(0.0, r.soc + rate * dt / 60))

        effort = r.speed / spec.max_speed
        battery_target = 24 + (10 if r.state == "CHARGING" else 0) + 4 * effort
        r.battery_temp = relax(r.battery_temp, battery_target, TAU_BATTERY, dt)
        if r.model == "AMR":
            motor_target = 30 + 20 * effort + 0.3 * r.payload
        else:  # humanoid arm joints heat up while picking
            motor_target = 32 + 12 * effort + (22 if r.state == "WORKING" else 0)
        r.motor_temp = relax(r.motor_temp, motor_target, TAU_MOTOR, dt)

    # --- telemetry ----------------------------------------------------------------------

    def telemetry(self, r: Robot, now_ms: int) -> Telemetry:
        """The 1 Hz message for this robot. Sensor readings get a little seeded noise."""
        r.seq += 1
        g = self.rng.gauss
        # Wi-Fi: free-space-like fall-off with distance to the nearest access point.
        d = self.site.nearest_ap_distance(r.x, r.y)
        rssi = -38 - 20 * math.log10(max(d, 1.0)) + g(0, 1.5)
        ahead = ([r.next_cell] if r.next_cell else []) + r.path
        return Telemetry(
            robot_id=r.id,
            model=r.model,
            seq=r.seq,
            t=now_ms,
            pose=Pose(x=round(r.x, 3), y=round(r.y, 3), theta=round(r.theta, 4)),
            speed=round(r.speed, 3),
            state=r.state,
            battery=Battery(soc=round(r.soc, 2), temp=round(r.battery_temp + g(0, 0.1), 2)),
            motor_temp_max=round(r.motor_temp + g(0, 0.3), 1),
            wifi_rssi=round(rssi, 1),
            loc_confidence=round(min(1.0, max(0.0, 0.975 + g(0, 0.008))), 3),
            payload_kg=round(r.payload, 1),
            task_id=None,
            error_codes=[],
            path=[center(c) for c in ahead[:MAX_PATH_POINTS]],
        )
