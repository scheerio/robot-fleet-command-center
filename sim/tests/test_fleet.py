import itertools
import math

import pytest

from rfcc_sim.astar import astar
from rfcc_sim.fleet import CHARGED, Fleet
from rfcc_sim.site import load_site
from rfcc_sim.standalone import StandaloneFleet

SITE = load_site()


def run(fleet: Fleet, seconds: int) -> None:
    for _ in range(seconds * 10):
        fleet.step(0.1)


def test_site_is_coherent() -> None:
    assert len(SITE.shelf_spots) > 100
    assert len(SITE.stations_of("charger")) == 6
    # Every station sits on a drivable cell and can reach every other one.
    for s in SITE.stations:
        assert SITE.passable(s.cell), s.id
    a = SITE.stations[0]
    for s in SITE.stations[1:]:
        assert astar(a.cell, s.cell, SITE.neighbors) is not None, s.id


def test_parking_keeps_clear_of_stations() -> None:
    """Parked robots must never block a station or its doorstep, or parking would cause the
    very congestion it exists to avoid."""
    assert len(SITE.parking) >= 40, "30 robots need room to spread out"
    for c in SITE.parking:
        assert SITE.passable(c), c
        for s in SITE.stations:
            assert abs(c[0] - s.cell[0]) + abs(c[1] - s.cell[1]) > 1, (c, s.id)


def test_idle_robots_park_each_on_their_own_spot() -> None:
    """With no work, the whole fleet drives to parking: one robot per spot, none left in
    the shipping lanes or on a station."""
    fleet = Fleet(SITE, 24, 6, seed=3)
    run(fleet, 120)
    spots = [r.cell for r in fleet.robots]
    elsewhere = [r.id for r in fleet.robots if r.cell not in SITE.parking]
    assert not elsewhere, elsewhere
    assert len(set(spots)) == len(spots)
    assert all(r.state == "IDLE" and r.parked_at == r.cell for r in fleet.robots)


def test_same_seed_same_run() -> None:
    def trace(seed: int) -> list[str]:
        f = StandaloneFleet(SITE, 6, 2, seed)
        out = []
        for second in range(30):
            run(f, 1)
            out += [f.telemetry(r, second * 1000).model_dump_json() for r in f.robots]
        return out

    assert trace(5) == trace(5)
    assert trace(5) != trace(6)


@pytest.mark.slow
def test_thirty_robots_never_collide_and_keep_working() -> None:
    """Ten simulated minutes of the full fleet: no two robots closer than half a cell, every
    robot finishes tasks, and no robot waits long enough to raise a STUCK alarm (30 s
    without progress while navigating). Normal traffic must never look like a fault."""
    fleet = StandaloneFleet(SITE, 24, 6, seed=1)
    closest = math.inf
    anchor: dict[str, tuple[float, float, int]] = {}  # id -> (x, y, second progress was made)
    longest_wait = 0
    for second in range(600):
        run(fleet, 1)
        for r in fleet.robots:
            last = anchor.get(r.id)
            moved = last is None or math.hypot(r.x - last[0], r.y - last[1]) > 0.2
            if r.state != "NAVIGATING" or last is None or moved:
                anchor[r.id] = (r.x, r.y, second)
            else:
                longest_wait = max(longest_wait, second - last[2])
        for a, b in itertools.combinations(fleet.robots, 2):
            closest = min(closest, math.hypot(a.x - b.x, a.y - b.y))
        cells = [r.cell for r in fleet.robots]
        assert len(cells) == len(set(cells)), "two robots hold the same cell"
    assert closest >= 0.5 - 1e-6
    stuck = [r.id for r in fleet.robots if r.tasks_done == 0 and r.state != "CHARGING"]
    assert not stuck, f"never finished a task: {stuck}"
    assert longest_wait < 30, f"a robot waited {longest_wait} s in normal traffic"


def test_low_battery_robot_goes_to_charge_and_recovers() -> None:
    fleet = StandaloneFleet(SITE, 1, 0, seed=2)
    r = fleet.robots[0]
    r.soc, r.timer = 20.0, 0.0
    run(fleet, 1)
    assert r.task is not None and r.task.kind == "CHARGE"
    for _ in range(3600):
        run(fleet, 1)
        if r.soc >= CHARGED:
            break
    assert r.soc >= CHARGED
    run(fleet, 5)
    assert r.state != "CHARGING" and (r.task is None or r.task.kind != "CHARGE")
    assert r.tasks_done >= 1


def test_battery_drains_faster_moving_than_idle() -> None:
    fleet = StandaloneFleet(SITE, 2, 0, seed=4)
    mover, idler = fleet.robots
    mover.soc = idler.soc = 80.0
    idler.state = "PAUSED"  # never given work; drains at the idle rate
    run(fleet, 120)
    assert mover.soc < idler.soc < 80.0
