import math
import random

from rfcc_sim import robot


def run(seed: int, steps: int) -> list[str]:
    rng = random.Random(seed)
    s = robot.initial_state("AMR-01", rng)
    out = []
    for i in range(steps):
        s = robot.step(s, 1.0)
        out.append(robot.telemetry(s, i * 1000, rng).model_dump_json())
    return out


def test_same_seed_same_run() -> None:
    assert run(7, 50) == run(7, 50)
    assert run(7, 50) != run(8, 50)


def test_patrol_stays_in_the_aisle_and_turns_around() -> None:
    rng = random.Random(1)
    s = robot.initial_state("AMR-01", rng)
    headings = set()
    for _ in range(200):
        s = robot.step(s, 1.0)
        assert robot.PATROL_X[0] <= s.x <= robot.PATROL_X[1]
        headings.add(s.heading)
    assert headings == {0.0, math.pi}  # went both ways


def test_battery_drains_while_moving() -> None:
    s = robot.initial_state("AMR-01", random.Random(1))
    later = s
    for _ in range(60):
        later = robot.step(later, 1.0)
    assert later.soc < s.soc
    assert later.seq == s.seq + 60
