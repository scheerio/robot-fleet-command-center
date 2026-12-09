"""How a robot answers each command from the fleet server, in each state it can be in."""

from collections.abc import Callable

import pytest

from rfcc_sim.fleet import Fleet, Robot, cell_of
from rfcc_sim.messages import CommandKind, Location, RobotCommand, TaskAssignment
from rfcc_sim.site import center, load_site

SITE = load_site()
PK1 = next(s for s in SITE.stations if s.id == "PK-1")
CH1 = next(s for s in SITE.stations if s.id == "CH-1")


def run(f: Fleet, seconds: float) -> None:
    for _ in range(round(seconds * 10)):
        f.step(0.1)


def tote(task_id: str = "T-0001") -> TaskAssignment:
    shelf = SITE.shelf_spots[40]
    x, y = center(shelf)
    return TaskAssignment(
        task_id=task_id,
        kind="MOVE_TOTE",
        pickup=Location(label="shelf", x=x, y=y),
        dropoff=Location(label="PK-1", x=PK1.x, y=PK1.y),
        work_s=5,
        until_soc=None,
    )


def charge(until: float = 90) -> TaskAssignment:
    return TaskAssignment(
        task_id="T-0009",
        kind="CHARGE",
        pickup=None,
        dropoff=Location(label="CH-1", x=CH1.x, y=CH1.y),
        work_s=0,
        until_soc=until,
    )


def cmd(
    kind: CommandKind, task: TaskAssignment | None = None, task_id: str | None = None
) -> RobotCommand:
    return RobotCommand(
        command_id="C-0001",
        robot_id="AMR-01",
        kind=kind,
        issued_at=0,
        task=task,
        task_id=task_id,
    )


# Put the robot in a state before the command arrives.
def idle(f: Fleet, r: Robot) -> None:
    pass


def busy(f: Fleet, r: Robot) -> None:
    f.handle(cmd("ASSIGN_TASK", tote()))
    run(f, 2)


def paused(f: Fleet, r: Robot) -> None:
    busy(f, r)
    f.handle(cmd("PAUSE"))


def estopped(f: Fleet, r: Robot) -> None:
    f.handle(cmd("ESTOP"))


def faulted(f: Fleet, r: Robot) -> None:
    r.motor_temp, r.bearing_fault = 99.0, True
    run(f, 0.1)


Setup = Callable[[Fleet, Robot], None]
CASES: list[tuple[str, Setup, RobotCommand, str | None, str]] = [
    # name, starting state, command, rejection reason (None = accepted), state afterwards
    ("assign when idle", idle, cmd("ASSIGN_TASK", tote()), None, "NAVIGATING"),
    (
        "assign when busy",
        busy,
        cmd("ASSIGN_TASK", tote("T-0002")),
        "busy with T-0001",
        "NAVIGATING",
    ),
    ("assign when paused", paused, cmd("ASSIGN_TASK", tote("T-0002")), "robot is paused", "PAUSED"),
    ("assign when e-stopped", estopped, cmd("ASSIGN_TASK", tote()), "robot is e-stopped", "ESTOP"),
    ("assign when faulted", faulted, cmd("ASSIGN_TASK", tote()), "robot is faulted", "FAULT"),
    ("pause when busy", busy, cmd("PAUSE"), None, "PAUSED"),
    ("pause twice", paused, cmd("PAUSE"), None, "PAUSED"),
    ("pause when e-stopped", estopped, cmd("PAUSE"), "robot is e-stopped", "ESTOP"),
    ("resume when paused", paused, cmd("RESUME"), None, "NAVIGATING"),
    ("resume when not paused", busy, cmd("RESUME"), "robot isn't paused", "NAVIGATING"),
    ("cancel the running task", busy, cmd("CANCEL_TASK", task_id="T-0001"), None, "NAVIGATING"),
    (
        "cancel another task",
        busy,
        cmd("CANCEL_TASK", task_id="T-0002"),
        "running T-0001, not T-0002",
        "NAVIGATING",
    ),
    (
        "cancel with no task",
        idle,
        cmd("CANCEL_TASK", task_id="T-0001"),
        "no task to cancel",
        "IDLE",
    ),
    (
        "cancel when paused",
        paused,
        cmd("CANCEL_TASK", task_id="T-0001"),
        "robot is paused",
        "PAUSED",
    ),
    ("e-stop when busy", busy, cmd("ESTOP"), None, "ESTOP"),
    ("e-stop twice", estopped, cmd("ESTOP"), None, "ESTOP"),
    ("clear e-stop", estopped, cmd("CLEAR_ESTOP"), None, "IDLE"),
    ("clear e-stop when not stopped", idle, cmd("CLEAR_ESTOP"), "robot isn't e-stopped", "IDLE"),
    ("return to dock when busy", busy, cmd("RETURN_TO_DOCK", charge()), None, "NAVIGATING"),
    ("return to dock without a charger", idle, cmd("RETURN_TO_DOCK"), "no charger given", "IDLE"),
]


@pytest.mark.parametrize(
    ("name", "setup", "command", "reason", "after"), CASES, ids=[c[0] for c in CASES]
)
def test_command(
    name: str, setup: Setup, command: RobotCommand, reason: str | None, after: str
) -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    r.soc = 80
    setup(f, r)
    ack = f.handle(command)
    assert (ack.result, ack.reason) == ("rejected" if reason else "accepted", reason)
    assert ack.command_id == command.command_id
    assert r.state == after


def test_task_runs_to_done_and_reports_it() -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    f.handle(cmd("ASSIGN_TASK", tote()))
    assert f.telemetry(r, 0).task_id == "T-0001"
    for _ in range(300):
        run(f, 1)
        if r.task is None:
            break
    assert [(e.task_id, e.event) for e in f.take_events()] == [("T-0001", "done")]
    assert r.tasks_done == 1 and r.payload == 0
    assert f.telemetry(r, 0).task_id is None
    run(f, 30)
    assert r.cell != cell_of(Location(label="PK-1", x=PK1.x, y=PK1.y)), "it must not wait on PK-1"
    assert r.cell in SITE.parking and r.parked_at == r.cell, "between tasks it waits in parking"


def test_a_parked_robot_releases_its_spot_for_a_task() -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    run(f, 60)
    spot = r.cell
    assert spot in SITE.parking
    f.handle(cmd("ASSIGN_TASK", tote()))
    assert r.parked_at is None, "off to work: the spot is free for others"
    run(f, 3)
    assert r.cell != spot


def test_estop_gives_the_task_back_and_needs_clearing() -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    busy(f, r)
    f.handle(cmd("ESTOP"))
    [ev] = f.take_events()
    assert (ev.event, ev.reason) == ("failed", "e-stopped by operator")
    run(f, 60)
    assert r.state == "ESTOP", "an operator e-stop does not reset by itself"
    assert f.handle(cmd("CLEAR_ESTOP")).result == "accepted"
    run(f, 1)
    state: str = r.state  # (mypy narrowed r.state to "ESTOP" above)
    assert state == "IDLE" and r.task is None


def test_cancel_stops_the_robot_without_a_report() -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    busy(f, r)
    f.handle(cmd("CANCEL_TASK", task_id="T-0001"))
    run(f, 1)
    assert r.task is None and r.state == "IDLE" and r.speed == 0
    assert f.take_events() == []
    run(f, 60)  # then, with nothing to do, it goes to park
    assert r.cell in SITE.parking


def test_charge_task_ends_at_its_target() -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    r.soc = 50
    f.handle(cmd("ASSIGN_TASK", charge(until=60)))
    for _ in range(900):
        run(f, 1)
        if r.task is None:
            break
    assert 60 <= r.soc < 62
    assert [e.event for e in f.take_events()] == ["done"]
    run(f, 10)
    assert r.cell != (int(CH1.x), int(CH1.y)), "it must leave the charger for the next robot"


def test_return_to_dock_drops_the_current_task() -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    busy(f, r)
    f.handle(cmd("RETURN_TO_DOCK", charge()))
    [ev] = f.take_events()
    assert (ev.task_id, ev.event, ev.reason) == ("T-0001", "failed", "returned to dock by operator")
    assert r.task is not None and r.task.task_id == "T-0009"


def test_a_fault_gives_the_task_back() -> None:
    f = Fleet(SITE, 1, 0, seed=1)
    r = f.robots[0]
    busy(f, r)
    faulted(f, r)
    assert [(e.event, e.reason) for e in f.take_events()] == [
        ("failed", "motor over-temperature cut-out")
    ]
