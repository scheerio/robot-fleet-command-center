"""Traffic deadlocks: robots that wait on each other in a circle must sort themselves out.

The deployed demo froze after hours of running when two robots met in an aisle, each one cell
short of its pickup spot, with each spot being the cell the other stood on (a swap). Each case
below sets up robots on chosen cells with chosen goals and checks that every robot reaches its
goal, without anyone giving up or colliding.
"""

import math

import pytest

from rfcc_sim.fleet import GIVE_UP_AFTER, Fleet, Robot
from rfcc_sim.messages import FaultRequest, Location, RobotCommand, TaskAssignment
from rfcc_sim.site import Cell, center, load_site
from rfcc_sim.standalone import StandaloneFleet

SITE = load_site()
PK1 = next(s for s in SITE.stations if s.id == "PK-1")
CH1 = next(s for s in SITE.stations if s.id == "CH-1")

# Zone A's lower aisle is two lanes, y = 11 and y = 12, between racks at y = 10 and y = 13.


def place(fleet: Fleet, r: Robot, c: Cell) -> None:
    del fleet.reserved[r.cell]
    r.cell, (r.x, r.y) = c, center(c)
    fleet.reserved[c] = r.id


def assign(fleet: Fleet, r: Robot, goal: Cell, n: int) -> None:
    x, y = center(goal)
    task = TaskAssignment(
        task_id=f"T-{n:04d}",
        kind="MOVE_TOTE",
        pickup=Location(label="shelf", x=x, y=y),
        dropoff=Location(label="PK-1", x=PK1.x, y=PK1.y),
        work_s=600,  # stay at the pickup once there, so "reached it" is easy to see
        until_soc=None,
    )
    cmd = RobotCommand(
        command_id=f"C-{n:04d}",
        robot_id=r.id,
        kind="ASSIGN_TASK",
        issued_at=0,
        task=task,
        task_id=None,
    )
    assert fleet.handle(cmd).result == "accepted"


def setup(robots: list[tuple[Cell, Cell | None]]) -> Fleet:
    """One robot per (start cell, goal) pair; a goal of None leaves the robot working where it
    stands for ten minutes (an obstacle that will move eventually, but not soon)."""
    fleet = Fleet(SITE, len(robots), 0, seed=1)
    for r, (start, _) in zip(fleet.robots, robots, strict=True):
        place(fleet, r, start)
    for n, (r, (_, goal)) in enumerate(zip(fleet.robots, robots, strict=True), start=1):
        if goal is None:
            r.state, r.timer = "WORKING", 600.0
        else:
            assign(fleet, r, goal, n)
    return fleet


CASES = {
    # The bug from the deployed demo: each robot's pickup is the other's cell.
    "swap in an aisle": [((18, 11), (19, 11)), ((19, 11), (18, 11))],
    # Head-on in one lane with the other lane taken next to them: someone has to back up.
    "head-on, other lane taken": [
        ((18, 11), (24, 11)),
        ((19, 11), (12, 11)),
        ((18, 12), None),
        ((19, 12), None),
    ],
    # A rotation: four robots in a 2x2 block, each heading for the next one's cell.
    "four-robot circle": [
        ((18, 11), (19, 11)),
        ((19, 11), (19, 12)),
        ((19, 12), (18, 12)),
        ((18, 12), (18, 11)),
    ],
}


@pytest.mark.parametrize("robots", CASES.values(), ids=CASES.keys())
def test_deadlocks_resolve(robots: list[tuple[Cell, Cell | None]]) -> None:
    fleet = setup(robots)
    reached: set[str] = set()
    for _ in range(int(GIVE_UP_AFTER * 10) - 10):  # all before anyone would give up
        fleet.step(0.1)
        for r, (_, goal) in zip(fleet.robots, robots, strict=True):
            if goal is not None and r.cell == goal:
                reached.add(r.id)
        cells = [r.cell for r in fleet.robots]
        assert len(cells) == len(set(cells)), "two robots in one cell"
    movers = {r.id for r, (_, goal) in zip(fleet.robots, robots, strict=True) if goal}
    assert reached == movers
    assert not [e for e in fleet.take_events() if e.event == "failed"]


def test_a_robot_waiting_on_one_that_wont_move_gives_up() -> None:
    """The last resort: the goal is held by a robot that's paused (an operator may never
    resume it). After GIVE_UP_AFTER seconds the task goes back to the server."""
    fleet = setup([((18, 11), (19, 11)), ((19, 11), None)])
    fleet.robots[1].state = "PAUSED"
    for _ in range(int(GIVE_UP_AFTER * 10) + 20):
        fleet.step(0.1)
    events = fleet.take_events()
    assert [(e.robot_id, e.event, e.reason) for e in events] == [
        ("AMR-01", "failed", "blocked by traffic")
    ]
    assert fleet.robots[0].task is None


def test_a_robot_waiting_on_an_obstacle_does_not_give_up() -> None:
    """Waiting behind an injected blocked aisle is the STUCK alarm demo: the robot must stay
    put (and keep its task) until the obstacle clears or an operator steps in."""
    fleet = setup([((14, 11), (24, 11))])
    r = fleet.robots[0]
    fleet.obstacles.add((16, 11))
    fleet.obstacle_timer = math.inf  # keep it there for the whole test
    for _ in range(int(GIVE_UP_AFTER * 10) + 50):
        fleet.step(0.1)
    assert r.waiting_on_obstacle and r.task is not None
    assert not fleet.take_events()


@pytest.mark.parametrize("state", ["WORKING", "CHARGING", "NAVIGATING"])
def test_a_robot_reboots_idle_whatever_it_was_doing(state: str) -> None:
    """A crash loses the task. Left WORKING with no steps the loop used to crash; left CHARGING
    the robot sat on a charger the dispatcher thought was free."""
    fleet = setup([((18, 11), (24, 11))])
    r = fleet.robots[0]
    if state == "CHARGING":
        place(fleet, r, (int(CH1.x), int(CH1.y)))
    r.state, r.timer = state, 5.0  # type: ignore[assignment]
    assert fleet.inject(FaultRequest(fault="ROBOT_CRASH", robot_id=r.id)).startswith("ROBOT")
    for _ in range(600):  # reboot (30 s) and a little more
        fleet.step(0.1)
    assert r.task is None
    assert r.state in ("IDLE", "NAVIGATING")


@pytest.mark.parametrize("seed", [1, 4])
def test_hours_of_traffic_with_faults_never_jam(seed: int) -> None:
    """A soak test: three simulated hours of the full fleet with random faults (crashes,
    blocked aisles, e-stops...). Before the deadlock fix both seeds had a robot frozen within
    two hours, and the deployed demo jammed completely overnight. Every hour must keep
    finishing work, and no robot may sit still while navigating for five minutes (a blocked
    aisle clears within that)."""
    fleet = StandaloneFleet(SITE, 24, 6, seed=seed, faults_per_hour=6)
    anchor: dict[str, tuple[float, float, int]] = {}
    for hour in range(3):
        done_before = sum(r.tasks_done for r in fleet.robots)
        for second in range(hour * 3600, (hour + 1) * 3600):
            for _ in range(10):
                fleet.step(0.1)
            for r in fleet.robots:
                last = anchor.get(r.id)
                if (
                    r.state != "NAVIGATING"
                    or last is None
                    or math.hypot(r.x - last[0], r.y - last[1]) > 0.2
                ):
                    anchor[r.id] = (r.x, r.y, second)
                assert second - anchor[r.id][2] < 300, f"{r.id} frozen at {r.cell}"
        assert sum(r.tasks_done for r in fleet.robots) - done_before > 500


def test_a_station_serves_robots_in_the_order_they_queued() -> None:
    """First come, first served at a busy station. AMR-02 queues first, north of PK-1;
    AMR-01 queues a second later from the west. AMR-01 is updated first each tick, so without
    the queue it would grab the station the moment it frees (a robot could wait through
    several others like this, long enough to raise a false STUCK alarm)."""
    fleet = Fleet(SITE, 3, 0, seed=1)
    late, early, occupant = fleet.robots
    station = (int(PK1.x), int(PK1.y))
    place(fleet, occupant, station)
    occupant.state, occupant.timer = "IDLE", 4.0  # leaves the station after 4 s
    place(fleet, early, (station[0], station[1] + 2))
    place(fleet, late, (station[0] - 2, station[1]))
    assign(fleet, early, station, 1)
    for _ in range(10):
        fleet.step(0.1)
    assign(fleet, late, station, 2)
    first = None
    for _ in range(200):
        fleet.step(0.1)
        for r in (early, late):
            if first is None and r.cell == station:
                first = r.id
    assert first == early.id
