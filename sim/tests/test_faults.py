"""Each injected fault must show up in telemetry the way the alarm engine expects (SPEC §5),
and every robot fault must wear off so the fleet recovers."""

import math
from collections.abc import Callable

import pytest

from rfcc_sim.fleet import Fleet, Robot
from rfcc_sim.messages import FaultRequest, Telemetry
from rfcc_sim.site import load_site
from rfcc_sim.standalone import StandaloneFleet

SITE = load_site()


def fleet() -> Fleet:
    f = StandaloneFleet(SITE, 24, 6, seed=3)
    run(f, 20)  # let everyone get going
    return f


def run(f: Fleet, seconds: float) -> None:
    for _ in range(round(seconds * 10)):
        f.step(0.1)


def robot(f: Fleet, rid: str) -> Robot:
    return next(r for r in f.robots if r.id == rid)


def watch(f: Fleet, rid: str, seconds: int) -> list[Telemetry]:
    out = []
    for s in range(seconds):
        run(f, 1)
        out.append(f.telemetry(robot(f, rid), s * 1000))
    return out


RobotCase = tuple[str, int, Callable[[list[Telemetry]], bool], str]

ROBOT_CASES: list[RobotCase] = [
    # fault, seconds to watch, what the telemetry must show, why
    (
        "MOTOR_OVERHEAT",
        120,
        lambda ts: max(t.motor_temp_max for t in ts) > 85 and any(t.state == "FAULT" for t in ts),
        "red motor temperature, then a thermal cut-out",
    ),
    (
        "BATTERY_DEGRADATION",
        120,
        lambda ts: ts[-1].battery.temp > 45 and "E_BATTERY_DEGRADED" in ts[-1].error_codes,
        "battery runs hot",
    ),
    (
        "LOCALIZATION_LOSS",
        30,
        lambda ts: min(t.loc_confidence for t in ts) < 0.6,
        "confidence falls below the red limit",
    ),
    (
        "BUMPER_ESTOP",
        5,
        lambda ts: all(t.state == "ESTOP" and t.speed == 0 for t in ts),
        "stopped in ESTOP",
    ),
]


@pytest.mark.parametrize(("fault", "seconds", "check", "why"), ROBOT_CASES)
def test_robot_fault_signature(
    fault: str, seconds: int, check: Callable[[list[Telemetry]], bool], why: str
) -> None:
    f = fleet()
    assert f.inject(FaultRequest.model_validate({"fault": fault, "robot_id": "AMR-05"})).endswith(
        "AMR-05"
    )
    assert check(watch(f, "AMR-05", seconds)), why


@pytest.mark.parametrize("fault", [c[0] for c in ROBOT_CASES] + ["ROBOT_CRASH"])
def test_robot_faults_wear_off(fault: str) -> None:
    f = fleet()
    f.inject(FaultRequest.model_validate({"fault": fault, "robot_id": "HUM-02"}))
    run(f, 400)
    r = robot(f, "HUM-02")
    t = f.telemetry(r, 0)
    assert r.crashed == 0
    assert t.state not in ("FAULT", "ESTOP")
    assert t.loc_confidence > 0.9
    assert t.error_codes == []


def test_crash_freezes_the_robot_then_it_reboots() -> None:
    f = fleet()
    f.inject(FaultRequest(fault="ROBOT_CRASH", robot_id="AMR-01"))
    r = robot(f, "AMR-01")
    before = (r.x, r.y)
    run(f, 10)
    assert r.crashed > 0 and (r.x, r.y) == before
    run(f, 25)
    assert r.crashed == 0


def test_ap_failure_weakens_wifi_in_that_zone_only() -> None:
    f = fleet()
    f.inject(FaultRequest(fault="AP_FAILURE", zone="A"))
    run(f, 1)
    in_a = [f.telemetry(r, 0) for r in f.robots if SITE.zone_at(r.x, r.y) == "A"]
    elsewhere = [f.telemetry(r, 0) for r in f.robots if SITE.zone_at(r.x, r.y) in ("B", "C", "D")]
    weak = [t for t in in_a if t.wifi_rssi < -72]
    # Robots near the zone's edge may still hear a neighbouring AP well; most can't.
    assert len(weak) >= 2 and len(weak) >= len(in_a) / 2, [t.wifi_rssi for t in in_a]
    assert all(t.wifi_rssi > -72 for t in elsewhere)
    run(f, 95)  # the AP comes back
    assert not f.aps_down


def test_normal_wifi_is_healthy_everywhere() -> None:
    worst = max(
        SITE.nearest_ap_distance(x + 0.5, y + 0.5)
        for x in range(SITE.width)
        for y in range(SITE.height)
        if SITE.passable((x, y))
    )
    assert -38 - 20 * math.log10(worst) > -66  # well above the -72 limit


def test_blocked_aisle_strands_robots_until_cleared() -> None:
    f = fleet()
    msg = f.inject(FaultRequest(fault="BLOCKED_AISLE", zone="B"))
    assert "zone B" in msg
    blocked = set(f.obstacles)
    assert blocked and all(SITE.zone_at(c[0] + 0.5, c[1] + 0.5) == "B" for c in blocked)
    waited: set[str] = set()
    for _ in range(110):
        run(f, 1)
        waited |= {r.id for r in f.robots if "E_OBSTACLE" in f.error_codes(r)}
        # Nobody ever drives through the pallet.
        assert not any(r.cell in blocked for r in f.robots)
    assert len(waited) >= 2, waited
    run(f, 15)
    assert not f.obstacles


def test_unknown_robot_is_reported_not_crashed() -> None:
    assert "no suitable robot" in fleet().inject(
        FaultRequest(fault="MOTOR_OVERHEAT", robot_id="AMR-99")
    )


def test_random_faults_are_seeded() -> None:
    def faults(seed: int) -> list[str]:
        f = StandaloneFleet(SITE, 8, 2, seed, faults_per_hour=600)
        run(f, 60)
        return [
            r.id
            for r in f.robots
            if r.bearing_fault or r.degraded or r.lost_loc or r.estop or r.crashed
        ] + sorted(f.aps_down)

    assert faults(4) == faults(4)
    assert faults(4)  # 10 per minute: something must have happened
