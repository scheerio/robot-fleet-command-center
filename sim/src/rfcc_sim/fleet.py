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

Faults (injected from the console in demo mode, or at random with --faults-per-hour) are
modelled as physical causes, not as alarms: a failing bearing heats a motor, a dead access
point weakens the Wi-Fi signal. The fleet server then has to *detect* them from telemetry,
exactly as it would with real robots.
"""

import math
import random
from dataclasses import dataclass, field
from functools import cached_property
from typing import Literal, get_args

from .astar import astar
from .messages import ROBOT_FAULTS, Battery, Fault, FaultRequest, Model, Pose, State, Telemetry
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

# Go charge *before* the 25 % low-battery alarm limit, so normal operation never alarms. An
# alarm should mean something is wrong (a degraded pack, no free charger), not "robot is busy".
LOW_BATTERY = 30.0  # % : finish the current errand, then go charge
CRITICAL_BATTERY = 12.0  # % : too low to start an errand; wait for a free charger
CHARGED = 90.0  # % : leave the charger
REPLAN_AFTER = 3.0  # s blocked before looking for another way round
MAX_PATH_POINTS = 64  # telemetry carries at most this many waypoints
TAU_BATTERY = 400.0  # s, battery temperature time constant
TAU_MOTOR = 150.0  # s, motor / joint temperature time constant

# Faults. Durations are in seconds.
BEARING_TARGET = 110.0  # °C a failing bearing drives the motor toward...
TAU_BEARING = 60.0  # ...quickly: overheats in about a minute
MOTOR_CUTOUT = 95.0  # °C the motor controller cuts power (robot goes to FAULT)
MOTOR_RESUME = 65.0  # °C cool enough to restart
DEGRADED_SECONDS = 300.0  # battery degradation: 4x drain, runs ~30 °C hotter
TAU_DEGRADED = 40.0  # s, a failing cell heats up fast
LOC_LOST_SECONDS = 60.0  # localization loss; confidence sinks toward 0.4
LOC_SLOW = 0.8  # below this confidence the robot creeps at 30 % speed
BLOCKED_SECONDS = 120.0  # dropped pallet stays until someone moves it
AP_DOWN_SECONDS = 90.0
AP_FALLBACK_DB = 18.0  # signal from the next AP over has to cross racks
ESTOP_SECONDS = 20.0  # bumper e-stop until reset
CRASH_SECONDS = 30.0  # robot computer reboots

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
    # Faults
    loc: float = 0.975  # localization confidence
    bearing_fault: bool = False
    degraded: float = 0.0  # seconds of battery degradation left
    lost_loc: float = 0.0  # seconds of localization loss left
    estop: float = 0.0  # seconds until the e-stop resets
    crashed: float = 0.0  # seconds until the robot finishes rebooting (no telemetry meanwhile)
    resume: State = "IDLE"  # state to return to after FAULT / ESTOP
    waiting_on_obstacle: bool = False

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
    def __init__(
        self, site: Site, n_amr: int, n_hum: int, seed: int, faults_per_hour: float = 0.0
    ) -> None:
        self.site = site
        self.rng = random.Random(seed)
        self.faults_per_hour = faults_per_hour
        self.obstacles: set[Cell] = set()  # on the floor but not on the robots' shared map
        self.obstacle_timer = 0.0
        self.aps_down: dict[str, float] = {}  # access point id -> seconds until it's back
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
        self._site_faults(dt)
        # Random faults: a Poisson process, i.e. each tick has a small, constant chance.
        if self.faults_per_hour > 0 and self.rng.random() < self.faults_per_hour * dt / 3600:
            fault = self.rng.choice(get_args(Fault))
            self.inject(FaultRequest(fault=fault))
        for r in self.robots:
            if r.crashed > 0:
                # Frozen in place, still holding its cells, until the reboot finishes.
                r.crashed = max(0.0, r.crashed - dt)
                r.speed = 0.0
                continue
            self._behave(r, dt)
            self._physics(r, dt)

    def _behave(self, r: Robot, dt: float) -> None:
        if r.bearing_fault and r.motor_temp >= MOTOR_CUTOUT and r.state != "ESTOP":
            # The motor controller protects itself: power off until it cools down.
            r.bearing_fault = False
            self._halt(r, "FAULT")
        if r.state == "FAULT":
            if r.motor_temp < MOTOR_RESUME:
                r.state = r.resume
            return
        if r.state == "ESTOP":
            r.estop -= dt
            if r.estop <= 0:
                r.state = r.resume
            return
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

    def _errand(self, r: Robot, shelf: Cell | None = None) -> list[Leg]:
        shelf = shelf or self.rng.choice(self.site.shelf_spots)
        if r.model == "AMR":
            # Fetch a tote from a shelf and take it to a pack-out station.
            pack = self._least_busy("pack")
            return [
                Leg("goto", shelf),
                Leg("work", seconds=self.rng.uniform(6, 12), payload_after=self.rng.uniform(8, 30)),
                Leg("goto", pack.cell),
                Leg("work", seconds=self.rng.uniform(4, 6), payload_after=0.0),
            ]
        # Humanoid: pick items from a shelf and drop them at a pick station.
        pick = self._least_busy("pick")
        return [
            Leg("goto", shelf),
            Leg("work", seconds=self.rng.uniform(12, 25), payload_after=self.rng.uniform(1, 4)),
            Leg("goto", pick.cell),
            Leg("work", seconds=self.rng.uniform(4, 6), payload_after=0.0),
        ]

    def _station_busy(self, c: Cell, rid: str) -> bool:
        return c in self._work_stations and self.reserved.get(c, rid) != rid

    @cached_property
    def _work_stations(self) -> frozenset[Cell]:
        return frozenset(s.cell for s in self.site.stations if s.kind in ("pick", "pack"))

    def _least_busy(self, kind: str) -> Station:
        """The station of this kind with the fewest robots at it or on their way (ties at
        random). Spreading the load keeps queues short; one popular station with a long queue
        is how warehouse traffic gridlocks."""
        stations = self.site.stations_of(kind)
        load = {s.cell: 0 for s in stations}
        for r in self.robots:
            targets = {leg.cell for leg in r.legs if leg.cell is not None}
            if r.path:
                targets.add(r.path[-1])
            if r.state == "WORKING":
                targets.add(r.cell)
            for c in targets & load.keys():
                load[c] += 1
        least = min(load.values())
        return self.rng.choice([s for s in stations if load[s.cell] == least])

    def _next_leg(self, r: Robot) -> None:
        if not r.legs:
            if r.charger is not None and r.cell == r.charger.cell:
                r.state = "CHARGING"
                return
            r.errands_done += 1
            # Never park on a station: someone else is probably queuing for it. Pause briefly
            # only out on the floor.
            on_station = any(s.cell == r.cell for s in self.site.stations)
            r.state, r.timer = "IDLE", 0.0 if on_station else self.rng.uniform(1, 4)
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
        max_speed = spec.max_speed * (0.3 if r.loc < LOC_SLOW else 1.0)
        r.waiting_on_obstacle = False
        while remaining > 1e-9:
            if r.next_cell is None:
                if not r.path:
                    r.speed = 0.0
                    return True
                if r.path[0] in self.obstacles:
                    # The lidar sees something the map doesn't have. Like most warehouse AMRs,
                    # the robot won't leave its planned lane on its own: it stops and waits for
                    # the way to clear (or for an operator), which shows up as STUCK.
                    r.speed = 0.0
                    r.waiting_on_obstacle = True
                    return False
                if len(r.path) == 2 and self._station_busy(r.path[1], r.id):
                    # Station admission control: wait two cells back until the station is
                    # free, so the doorstep stays clear and the robot working there can leave.
                    # Without this, waiting robots surround a station and nobody can move.
                    r.speed = 0.0
                    return False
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
            v = min(max_speed, r.speed + spec.accel * remaining)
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
        if r.degraded > 0:
            r.degraded = max(0.0, r.degraded - dt)
            if rate < 0:
                rate *= 4  # a failing cell: the pack empties four times as fast
        r.soc = min(100.0, max(0.0, r.soc + rate * dt / 60))

        effort = r.speed / spec.max_speed
        battery_target = 24 + (10 if r.state == "CHARGING" else 0) + 4 * effort
        if r.degraded > 0:
            battery_target += 30  # ...and the extra internal resistance turns into heat
        r.battery_temp = relax(
            r.battery_temp, battery_target, TAU_DEGRADED if r.degraded else TAU_BATTERY, dt
        )
        if r.model == "AMR":
            motor_target = 30 + 20 * effort + 0.3 * r.payload
        else:  # humanoid arm joints heat up while picking
            motor_target = 32 + 12 * effort + (22 if r.state == "WORKING" else 0)
        if r.bearing_fault:
            r.motor_temp = relax(r.motor_temp, BEARING_TARGET, TAU_BEARING, dt)
        else:
            r.motor_temp = relax(r.motor_temp, motor_target, TAU_MOTOR, dt)

        # Localization: confidence sinks while lost, then recovers in a few seconds once the
        # robot re-matches its scan to the map.
        if r.lost_loc > 0:
            r.lost_loc = max(0.0, r.lost_loc - dt)
            r.loc = relax(r.loc, 0.4, 8.0, dt)
        else:
            r.loc = relax(r.loc, 0.975, 3.0, dt)

    # --- telemetry ----------------------------------------------------------------------

    def telemetry(self, r: Robot, now_ms: int) -> Telemetry:
        """The 1 Hz message for this robot. Sensor readings get a little seeded noise."""
        r.seq += 1
        g = self.rng.gauss
        # Wi-Fi: free-space-like fall-off with distance to the nearest access point.
        down = frozenset(self.aps_down)
        d = self.site.nearest_ap_distance(r.x, r.y, down)
        rssi = -38 - 20 * math.log10(max(d, 1.0)) + g(0, 1.5)
        if any(
            self.site.zone_at(*self.site.access_points[ap]) == self.site.zone_at(r.x, r.y)
            for ap in down
        ):
            rssi -= AP_FALLBACK_DB  # this zone's AP is dead; the next one is behind racks
        rssi = max(rssi, -95.0)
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
            loc_confidence=round(min(1.0, max(0.0, r.loc + g(0, 0.008))), 3),
            payload_kg=round(r.payload, 1),
            task_id=None,
            error_codes=self.error_codes(r),
            path=[center(c) for c in ahead[:MAX_PATH_POINTS]],
        )

    def error_codes(self, r: Robot) -> list[str]:
        codes = []
        if r.state == "FAULT" or (r.bearing_fault and r.motor_temp > 70):
            codes.append("E_MOTOR_OVERTEMP")
        if r.degraded > 0:
            codes.append("E_BATTERY_DEGRADED")
        if r.loc < LOC_SLOW:
            codes.append("E_LOCALIZATION")
        if r.state == "ESTOP":
            codes.append("E_BUMPER")
        if r.waiting_on_obstacle:
            codes.append("E_OBSTACLE")
        return codes

    # --- faults ---------------------------------------------------------------------------

    def inject(self, req: FaultRequest) -> str:
        """Apply a fault and return a one-line description (for the log)."""
        if req.fault in ROBOT_FAULTS:
            r = self._fault_target(req)
            if r is None:
                return f"{req.fault}: no suitable robot"
            if req.fault == "MOTOR_OVERHEAT":
                r.bearing_fault = True
            elif req.fault == "BATTERY_DEGRADATION":
                r.degraded = DEGRADED_SECONDS
            elif req.fault == "LOCALIZATION_LOSS":
                r.lost_loc = LOC_LOST_SECONDS
            elif req.fault == "BUMPER_ESTOP":
                r.estop = ESTOP_SECONDS
                self._halt(r, "ESTOP")
            elif req.fault == "ROBOT_CRASH":
                r.crashed = CRASH_SECONDS
            return f"{req.fault} on {r.id}"

        zone: str = req.zone or self.rng.choice(["A", "B", "C", "D"])
        if req.fault == "AP_FAILURE":
            ap = self.site.ap_in_zone(zone)
            if ap is None:
                return f"AP_FAILURE: zone {zone} has no access point"
            self.aps_down[ap] = AP_DOWN_SECONDS
            return f"AP_FAILURE: {ap} down in zone {zone}"
        return self._block_aisle(zone)

    def _fault_target(self, req: FaultRequest) -> Robot | None:
        if req.robot_id is not None:
            r = next((r for r in self.robots if r.id == req.robot_id), None)
            return r if r is not None and r.crashed == 0 else None
        ok = [r for r in self.robots if r.crashed == 0 and r.state not in ("FAULT", "ESTOP")]
        if req.fault == "BUMPER_ESTOP":  # bumpers get hit while driving
            ok = [r for r in ok if r.state == "NAVIGATING"] or ok
        return self.rng.choice(ok) if ok else None

    def _halt(self, r: Robot, state: State) -> None:
        r.resume = r.state if r.state not in ("FAULT", "ESTOP") else r.resume
        r.state, r.speed = state, 0.0

    def _block_aisle(self, zone: str) -> str:
        """Drop a pallet across an aisle in the zone: the one most robots are about to use."""
        candidates = [
            run
            for run in self.site.aisles
            if self.site.zone_at(*center(run[0])) == zone
            and not any(c in self.reserved for c in run)
        ]
        if not candidates:
            return f"BLOCKED_AISLE: no free aisle in zone {zone}"

        def traffic(run: list[Cell]) -> int:
            cells = set(run)
            return sum(1 for r in self.robots if cells & set(r.path))

        self.rng.shuffle(candidates)
        run = max(candidates, key=traffic)
        self.obstacles = set(run)
        self.obstacle_timer = BLOCKED_SECONDS
        # Make sure the demo shows something: if fewer than two robots were heading through,
        # the picks that were queued behind the pallet go to idle robots.
        sent = []
        if traffic(run) < 2:
            x, (y0, y1) = run[0][0], (run[0][1], run[-1][1])
            for r in [r for r in self.robots if r.state == "IDLE" and r.crashed == 0][:3]:
                far = [
                    c
                    for c in self.site.shelf_spots
                    if y0 <= c[1] <= y1 and (c[0] - x) * (r.x - x) < 0 and abs(c[0] - x) >= 3
                ]
                if far:
                    r.legs = self._errand(r, self.rng.choice(far))
                    self._next_leg(r)
                    sent.append(r.id)
        return f"BLOCKED_AISLE at x={run[0][0]} in zone {zone}" + (
            f" (sent {', '.join(sent)})" if sent else ""
        )

    def _site_faults(self, dt: float) -> None:
        if self.obstacles:
            self.obstacle_timer -= dt
            if self.obstacle_timer <= 0:
                self.obstacles = set()
        for ap in list(self.aps_down):
            self.aps_down[ap] -= dt
            if self.aps_down[ap] <= 0:
                del self.aps_down[ap]
