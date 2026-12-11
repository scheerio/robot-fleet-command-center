"""The simulated fleet: robots running the tasks the fleet server assigns, with traffic rules
and simple battery and thermal physics.

Robots don't decide what to do: the fleet server's dispatcher sends them tasks and operator
commands over MQTT (`Fleet.handle`), and they report back when a task is done or had to be
dropped (`Fleet.events`). Between tasks a robot drives to the nearest free parking spot from
the site map, so idle robots don't crowd the stations and aisles that working robots need.
If every spot is taken it at least moves off the station it's on.

Everything advances in `Fleet.step(dt)` and reads randomness only from the fleet's seeded RNG,
never the wall clock, so the same seed and the same sequence of calls give the same run. That
keeps tests deterministic and demos repeatable.

Traffic rule (cell reservations): a robot always holds the cell it's in, and must reserve the
next cell on its path before driving into it. Two robots can therefore never be in the same
cell. If the next cell stays taken for a few seconds (someone parked, or a head-on meeting in
an aisle), the robot replans around the cells other robots are holding. If there's no way
around, it backs off for a random 1-3 s and tries again.

That rule never lets two robots collide, but on its own it doesn't guarantee progress: robots
can wait on each other in a circle forever (a deadlock). The simplest case is a swap, which
froze the deployed demo after hours of running: two robots meet in an aisle, each one cell
short of its pickup spot, and each spot is the cell the other is standing on. Route planning
can't help, because the goal itself is taken. So when a robot can't get round, it follows the
chain of "who is waiting for whom". If the chain comes back to itself, the robots are
deadlocked, and only one robot in the circle acts (if they all did, two robots would detour at
once and meet head-on again in the next aisle): the lowest id among those able to make way. It
takes a detour if there is one, or else steps aside (or backs up) into a free neighbouring cell,
pausing there so the others go first; the rest of the circle waits for it. As a last resort, a
robot that has waited GIVE_UP_AFTER seconds for other robots gives its task back (reported as
failed, so the server requeues it) rather than wait forever. Waits for an injected obstacle
don't count: those robots should stay put and raise a STUCK alarm.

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
from .messages import (
    ROBOT_FAULTS,
    Battery,
    CommandAck,
    Fault,
    FaultRequest,
    Location,
    Model,
    Pose,
    RobotCommand,
    State,
    TaskAssignment,
    TaskEvent,
    Telemetry,
)
from .models import ModelSpec, load_models
from .site import Cell, Site, center

# Tote AMR: fast, efficient, carries up to 30 kg. Humanoid: slower, and picking with two arms
# costs more than walking. The numbers live in contracts/robot-models.json.
SPECS: dict[Model, ModelSpec] = load_models()

CHARGED = 90.0  # % : default end of a charge, if the task doesn't say
LEAVE_STATION_AFTER = 2.0  # s idle before heading to park (or at least off a station)
REPLAN_AFTER = 3.0  # s blocked before looking for another way round
GIVE_UP_AFTER = 120.0  # s waiting on other robots before giving the task back
YIELD_HOLD = 2.0  # s a robot that stepped aside waits there, so the others can go first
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


def cell_of(loc: Location) -> Cell:
    return (math.floor(loc.x), math.floor(loc.y))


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
    blocked_for: float = 0.0  # s blocked since the last replan
    traffic_wait: float = 0.0  # s waiting on other robots since it last entered a cell
    yield_at: Cell | None = None  # the cell it's stepping aside into, to break a deadlock
    hold: float = 0.0  # s left waiting there before carrying on
    task: TaskAssignment | None = None
    tasks_done: int = 0
    before_pause: State = "IDLE"  # state to return to on RESUME
    # Faults
    loc: float = 0.975  # localization confidence
    bearing_fault: bool = False
    degraded: float = 0.0  # seconds of battery degradation left
    lost_loc: float = 0.0  # seconds of localization loss left
    estop: float = 0.0  # seconds until the e-stop resets (inf: an operator must clear it)
    crashed: float = 0.0  # seconds until the robot finishes rebooting (no telemetry meanwhile)
    resume: State = "IDLE"  # state to return to after FAULT / ESTOP
    waiting_on_obstacle: bool = False
    parked_at: Cell | None = None  # the parking spot it has claimed (heading there or on it)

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
        self.station_queue: dict[Cell, list[str]] = {}  # station -> robots waiting, in order
        self.events: list[TaskEvent] = []  # task reports waiting to be published
        self.now_ms = 0  # wall-clock time for messages; the caller sets it before each step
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
            target = r.task.until_soc if r.task and r.task.until_soc is not None else CHARGED
            if r.soc >= target:
                self._finish_task(r)
                r.state, r.timer = "IDLE", LEAVE_STATION_AFTER
        elif r.state == "IDLE":
            r.timer -= dt
            if r.timer <= 0 and r.task is None:
                self._park(r)
        # PAUSED: hold position (and the cells it holds) until RESUME.

    # --- tasks and commands ---------------------------------------------------------------

    def handle(self, cmd: RobotCommand) -> CommandAck:
        """Apply a command from the fleet server and say whether the robot accepted it.

        A robot refuses what it can't safely do right now (e.g. a new task while e-stopped)
        and says why; the server shows the reason to the operator and, for a task, puts it
        back in the queue.
        """
        r = next((r for r in self.robots if r.id == cmd.robot_id), None)
        reason = "unknown robot" if r is None else self._apply(r, cmd)
        return CommandAck(
            command_id=cmd.command_id,
            robot_id=cmd.robot_id,
            result="accepted" if reason is None else "rejected",
            reason=reason,
            t=self.now_ms,
        )

    def _apply(self, r: Robot, cmd: RobotCommand) -> str | None:
        """Carry out the command; return None if accepted, else the reason it was rejected."""
        kind = cmd.kind
        if kind == "ESTOP":
            # An operator e-stop latches: unlike a bumper hit, it needs CLEAR_ESTOP.
            self._drop_task(r, "e-stopped by operator")
            if r.state != "ESTOP":
                self._halt(r, "ESTOP")
            r.estop = math.inf
            return None
        if kind == "CLEAR_ESTOP":
            if r.state != "ESTOP":
                return "robot isn't e-stopped"
            r.estop, r.state, r.timer = 0.0, "IDLE", LEAVE_STATION_AFTER
            return None
        if r.state == "ESTOP":
            return "robot is e-stopped"
        if r.state == "FAULT":
            return "robot is faulted"
        if kind == "PAUSE":
            if r.state != "PAUSED":  # pausing twice is harmless
                r.before_pause, r.state, r.speed = r.state, "PAUSED", 0.0
            return None
        if kind == "RESUME":
            if r.state != "PAUSED":
                return "robot isn't paused"
            r.state = r.before_pause
            return None
        if r.state == "PAUSED":
            return "robot is paused"
        if kind == "CANCEL_TASK":
            if r.task is None:
                return "no task to cancel"
            if cmd.task_id is not None and cmd.task_id != r.task.task_id:
                return f"running {r.task.task_id}, not {cmd.task_id}"
            self._drop_task(r, None)  # the server cancelled it, so no report is needed
            return None
        if kind == "ASSIGN_TASK":
            if r.task is not None:
                return f"busy with {r.task.task_id}"
            if cmd.task is None:
                return "no task in the command"
            self._start(r, cmd.task)
            return None
        # RETURN_TO_DOCK: drop whatever it was doing and go charge.
        if cmd.task is None or cmd.task.kind != "CHARGE":
            return "no charger given"
        self._drop_task(r, "returned to dock by operator")
        self._start(r, cmd.task)
        return None

    def _start(self, r: Robot, t: TaskAssignment) -> None:
        r.task = t
        r.parked_at = None  # off to work: the spot is free for someone else
        drop = cell_of(t.dropoff)
        if t.kind == "CHARGE" or t.pickup is None:
            r.legs = [Leg("goto", drop)]
        else:
            load = self.rng.uniform(8, 30) if r.model == "AMR" else self.rng.uniform(1, 4)
            r.legs = [
                Leg("goto", cell_of(t.pickup)),
                Leg("work", seconds=t.work_s, payload_after=load),
                Leg("goto", drop),
                Leg("work", seconds=self.rng.uniform(4, 6), payload_after=0.0),
            ]
        if r.state == "NAVIGATING":
            # On its way somewhere else (moving off a station): stop at the next cell centre,
            # where _next_leg picks up the new legs.
            r.path = []
        else:
            self._next_leg(r)

    def _drop_task(self, r: Robot, reason: str | None) -> None:
        """Abandon the current task. With a reason, report it as failed to the server."""
        if r.task is None:
            return
        if reason is not None:
            self._report(r, "failed", reason)
        r.task, r.legs, r.path = None, [], []  # finishes the cell it's entering, then stops
        r.yield_at = None
        if r.state in ("WORKING", "CHARGING"):
            r.state, r.timer = "IDLE", LEAVE_STATION_AFTER
        if r.resume in ("NAVIGATING", "WORKING", "CHARGING"):
            r.resume = "IDLE"  # nothing to go back to after a fault or e-stop
        if r.before_pause in ("WORKING", "CHARGING"):
            r.before_pause = "IDLE"

    def _finish_task(self, r: Robot) -> None:
        if r.task is not None:
            self._report(r, "done", None)
            r.task = None
            r.tasks_done += 1

    def _report(self, r: Robot, event: str, reason: str | None) -> None:
        assert r.task is not None
        self.events.append(
            TaskEvent(
                task_id=r.task.task_id,
                robot_id=r.id,
                event="done" if event == "done" else "failed",
                reason=reason,
                t=self.now_ms,
            )
        )

    def take_events(self) -> list[TaskEvent]:
        out, self.events = self.events, []
        return out

    def _park(self, r: Robot) -> None:
        """Head for the nearest free parking spot (by path distance, found with a breadth-first
        search from where the robot is). A spot is free if no other robot has claimed it or is
        standing on it. Claiming at the start, not on arrival, keeps two idle robots from
        racing to the same spot."""
        if r.cell in self.site.parking:
            r.parked_at = r.cell
            return
        taken = {o.parked_at for o in self.robots if o is not r and o.parked_at}
        seen, frontier = {r.cell}, [r.cell]
        while frontier:
            nxt = []
            for c in frontier:
                for n in self.site.neighbors(c):
                    if n in seen or n in self.obstacles:
                        continue
                    seen.add(n)
                    if n in self.site.parking and n not in taken and n not in self.reserved:
                        r.parked_at = n
                        r.legs = [Leg("goto", n)]
                        self._next_leg(r)
                        return
                    nxt.append(n)
            frontier = nxt
        self._leave_station(r)  # every spot taken: at least keep the station clear

    def _leave_station(self, r: Robot) -> None:
        """Never wait on a station: someone else probably needs it. Move to the nearest free
        cell that isn't a station or right next to one, so the doorstep stays clear too."""
        if r.cell not in self._all_stations:
            return
        r.timer = LEAVE_STATION_AFTER  # if nowhere is free, look again in a moment
        seen, frontier = {r.cell}, [r.cell]
        while frontier:
            nxt = []
            for c in frontier:
                for n in self.site.neighbors(c):
                    if n in seen or n in self.obstacles:
                        continue
                    seen.add(n)
                    near_station = any(
                        (n[0] + dx, n[1] + dy) in self._all_stations
                        for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))
                    )
                    if not near_station and n not in self.reserved:
                        r.legs = [Leg("goto", n)]
                        self._next_leg(r)
                        return
                    nxt.append(n)
            frontier = nxt

    def _station_busy(self, c: Cell, rid: str) -> bool:
        return c in self._work_stations and self.reserved.get(c, rid) != rid

    def _wait_for_station(self, r: Robot) -> bool:
        """Must r, two cells from a station, wait its turn? Stations serve robots first come,
        first served: r may go once the station is free and nobody queued before it. Without
        the queue, whoever happened to be closest when the station freed got in, and a robot
        approaching from the wrong side could wait through several others (long enough to
        raise a false STUCK alarm)."""
        if len(r.path) != 2 or r.path[1] not in self._work_stations:
            return False
        station = r.path[1]
        queue = [q for q in self.station_queue.get(station, []) if self._queued_at(q, station)]
        if not self._station_busy(station, r.id) and (not queue or queue[0] == r.id):
            self.station_queue[station] = [q for q in queue if q != r.id]
            return False
        if r.id not in queue:
            queue.append(r.id)
        self.station_queue[station] = queue
        return True

    def _queued_at(self, rid: str, station: Cell) -> bool:
        """Is the robot still waiting two cells back for this station? (It may have been
        given other work, paused or crashed since it joined the queue.)"""
        q = self._by_id[rid]
        return (
            q.state == "NAVIGATING"
            and q.crashed == 0
            and q.next_cell is None
            and len(q.path) == 2
            and q.path[1] == station
        )

    @cached_property
    def _by_id(self) -> dict[str, Robot]:
        return {r.id: r for r in self.robots}

    @cached_property
    def _work_stations(self) -> frozenset[Cell]:
        """Stations one robot uses at a time (admission control applies)."""
        kinds = ("pick", "pack", "charger")
        return frozenset(s.cell for s in self.site.stations if s.kind in kinds)

    @cached_property
    def _all_stations(self) -> frozenset[Cell]:
        return frozenset(s.cell for s in self.site.stations)

    def _next_leg(self, r: Robot) -> None:
        if not r.legs:
            t = r.task
            if t is not None and t.kind == "CHARGE" and r.cell == cell_of(t.dropoff):
                r.state = "CHARGING"
                return
            if t is not None:
                if r.cell == cell_of(t.dropoff):
                    self._finish_task(r)
                else:
                    self._drop_task(r, f"couldn't reach {t.dropoff.label}")
            r.state, r.timer = "IDLE", LEAVE_STATION_AFTER
            return
        leg = r.legs[0]
        if leg.kind == "work":
            r.state, r.timer = "WORKING", leg.seconds
            return
        assert leg.cell is not None
        r.legs.pop(0)
        r.path = astar(r.cell, leg.cell, self.site.neighbors) or []
        r.state, r.blocked_for, r.yield_at = "NAVIGATING", 0.0, None
        if not r.path and r.cell != leg.cell:  # unreachable: give the task back
            r.legs = []
            if r.task is not None:
                self._drop_task(r, f"no route to {leg.cell}")
            r.state, r.timer = "IDLE", 1.0

    def _drive(self, r: Robot, dt: float) -> bool:
        """Advance along the path for dt seconds. Returns True on arrival at the goal."""
        remaining = dt
        spec = r.spec
        max_speed = spec.max_speed * (0.3 if r.loc < LOC_SLOW else 1.0)
        r.waiting_on_obstacle = False
        while remaining > 1e-9:
            if r.next_cell is None:
                if r.hold > 0:
                    # Stepped aside to break a deadlock: let the others through first.
                    # Without the pause it would take back the cell it just gave up on the
                    # very same tick, before anyone else had a turn.
                    r.hold = max(0.0, r.hold - remaining)
                    r.speed = 0.0
                    return False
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
                if self._wait_for_station(r):
                    # Station admission control: wait two cells back until the station is
                    # free, so the doorstep stays clear and the robot working there can leave.
                    # Without this, waiting robots surround a station and nobody can move.
                    r.speed = 0.0
                    return False
                if not self._try_reserve(r, r.path[0]):
                    r.speed = 0.0
                    r.blocked_for += remaining
                    r.traffic_wait += remaining
                    if r.traffic_wait >= GIVE_UP_AFTER:
                        self._give_up(r)
                    elif r.blocked_for >= REPLAN_AFTER:
                        self._replan_around_traffic(r)
                    return False
                r.next_cell = r.path.pop(0)
                r.blocked_for = r.traffic_wait = 0.0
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
                if r.cell == r.yield_at:
                    r.yield_at, r.hold = None, YIELD_HOLD
            else:
                r.x += (tx - r.x) / dist * v * remaining
                r.y += (ty - r.y) / dist * v * remaining
                remaining = 0.0
            r.speed = v
        return False

    def _replan_around_traffic(self, r: Robot) -> None:
        goal = r.path[-1] if r.path else r.cell
        cycle = self._wait_cycle(r)
        if cycle and r.id != self._makes_way(cycle):
            # Deadlocked, and another robot in the circle will make way: wait for it. If both
            # took a detour at once they'd just meet head-on again in the next aisle.
            r.blocked_for = REPLAN_AFTER - self.rng.uniform(1, 3)
            return
        detour = self._detour(r)
        if detour:
            r.path, r.yield_at = detour, None
            r.blocked_for = 0.0
            self._others_hold(r, cycle)
            return
        if cycle and self._step_aside(r, goal):
            self._others_hold(r, cycle)
            return
        # No way round right now. Back off for a random moment before trying again, so two
        # robots blocking each other don't keep retrying in lockstep.
        r.blocked_for = REPLAN_AFTER - self.rng.uniform(1, 3)

    def _detour(self, r: Robot) -> list[Cell] | None:
        """A route to r's goal around every cell other robots hold, if there is one."""
        goal = r.path[-1] if r.path else r.cell
        occupied = {c for c, owner in self.reserved.items() if owner != r.id}
        detour = astar(r.cell, goal, self.site.neighbors, blocked=lambda c: c in occupied)
        return detour if detour and detour[0] not in occupied else None

    def _free_neighbours(self, r: Robot) -> list[Cell]:
        """Cells r could step aside into. Never a station: a robot leaving one would just
        step back in, and someone else is probably queuing for it."""
        return [
            n
            for n in self.site.neighbors(r.cell)
            if n not in self.reserved and n not in self.obstacles and n not in self._all_stations
        ]

    def _makes_way(self, cycle: list[str]) -> str:
        """Which robot in a deadlock acts: the lowest id among those that can (with a detour
        or a free cell to step into). A robot boxed in on all sides can't, so the next one
        does. If none can, the lowest id keeps trying (the others may free up a cell)."""
        for rid in sorted(cycle):
            o = self._by_id[rid]
            if self._free_neighbours(o) or self._detour(o):
                return rid
        return min(cycle)

    def _others_hold(self, r: Robot, cycle: list[str]) -> None:
        """r is making way in a deadlock: the rest of the circle restart their replan timers,
        so they wait for r to clear rather than making way at the same moment. (r has only
        picked its new route this tick and hasn't moved yet, so to them nothing has changed.)"""
        for o in self.robots:
            if o.id in cycle and o is not r:
                o.blocked_for = 0.0

    def _waiting_for(self, r: Robot) -> str | None:
        """The robot holding the cell r is waiting to enter, if r is stopped in traffic.
        Waiting for a busy station or for an obstacle isn't waiting on a robot: those robots
        don't replan, so counting them in a circle would leave the rest waiting for them."""
        if r.state != "NAVIGATING" or r.next_cell is not None or not r.path:
            return None
        if r.path[0] in self.obstacles:
            return None
        if len(r.path) == 2 and (
            self._station_busy(r.path[1], r.id) or r.id in self.station_queue.get(r.path[1], [])
        ):
            return None
        owner = self.reserved.get(r.path[0])
        return owner if owner != r.id else None

    def _wait_cycle(self, r: Robot) -> list[str]:
        """Follow "r waits for A, A waits for B, ..." (a wait-for graph). Returns the robots in
        the circle if the chain leads back to r (a deadlock), else an empty list. A chain that
        ends at a robot that isn't waiting (working, charging, parked) isn't a deadlock: that
        robot will move on by itself."""
        chain = [r.id]
        nxt = self._waiting_for(r)
        while nxt is not None and nxt not in chain:
            chain.append(nxt)
            nxt = self._waiting_for(self._by_id[nxt])
        return chain if nxt == r.id else []

    def _step_aside(self, r: Robot, goal: Cell) -> bool:
        """Yield in a deadlock: move into a free neighbouring cell (sideways, or back the way
        it came), preferring one the robot it's facing doesn't need, then carry on to the goal
        from there. Returns False if every neighbouring cell is taken."""
        blocker = self._by_id[self._waiting_for(r) or r.id]
        free = self._free_neighbours(r)
        if not free:
            return False
        out_of_way = [n for n in free if n not in blocker.path] or free
        side = self.rng.choice(sorted(out_of_way))
        rest = astar(side, goal, self.site.neighbors) or []
        r.path, r.yield_at = [side, *rest], side
        r.blocked_for = 0.0
        return True

    def _give_up(self, r: Robot) -> None:
        """Last resort after waiting GIVE_UP_AFTER seconds on other robots: hand the task back
        (the server requeues it and may pick a robot that can get there) and go park. It
        finishes nothing mid-cell: it's stopped at a cell centre, holding only that cell."""
        self._drop_task(r, "blocked by traffic")
        r.legs, r.path, r.parked_at, r.yield_at = [], [], None, None
        r.state, r.timer = "IDLE", LEAVE_STATION_AFTER
        r.blocked_for = r.traffic_wait = 0.0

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
            task_id=r.task.task_id if r.task else None,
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
                # A reboot loses the task. The robot can't say so (it's offline); the server
                # notices it went offline and puts the task back in the queue. It comes back up
                # idle: left WORKING with no steps it would crash the loop, and left CHARGING
                # it would sit on a charger the dispatcher believes is free.
                r.task, r.legs, r.path = None, [], []
                if r.state in ("WORKING", "CHARGING", "PAUSED"):
                    r.state = "IDLE"
                r.timer, r.resume, r.before_pause = LEAVE_STATION_AFTER, "IDLE", "IDLE"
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
        # A faulted or e-stopped robot gives its task back, so another robot can do it.
        self._drop_task(r, "motor over-temperature cut-out" if state == "FAULT" else "e-stop")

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
        return f"BLOCKED_AISLE at x={run[0][0]} in zone {zone}"

    def _site_faults(self, dt: float) -> None:
        if self.obstacles:
            self.obstacle_timer -= dt
            if self.obstacle_timer <= 0:
                self.obstacles = set()
        for ap in list(self.aps_down):
            self.aps_down[ap] -= dt
            if self.aps_down[ap] <= 0:
                del self.aps_down[ap]
