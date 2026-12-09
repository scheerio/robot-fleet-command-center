"""A stand-in for the fleet server's dispatcher, so the simulator can run on its own.

`StandaloneFleet` hands idle robots random work (and sends low robots to a free charger)
through the same `handle(RobotCommand)` path the real server uses. Tests use it to exercise
traffic, charging and faults without a server; `rfcc-sim --standalone` runs it for demos.
It is deliberately simple: the real dispatching rules live in the Go server (SPEC §6).
"""

from .fleet import Fleet, Robot
from .messages import Location, RobotCommand, TaskAssignment
from .site import Station, center

LOW_BATTERY = 30.0  # % : go charge before the 25 % low-battery alarm limit


class StandaloneFleet(Fleet):
    next_id = 0  # per instance once incremented (self.next_id += 1 shadows the class value)

    def step(self, dt: float) -> None:
        for r in self.robots:
            if r.task is None and r.state == "IDLE" and r.crashed == 0:
                self._give_work(r)
        super().step(dt)

    def _give_work(self, r: Robot) -> None:
        if r.soc < LOW_BATTERY:
            busy = {r.task.dropoff.label for r in self.robots if r.task}
            free = [s for s in self.site.stations_of("charger") if s.id not in busy]
            if not free:
                return
            dock = min(free, key=lambda s: abs(s.x - r.x) + abs(s.y - r.y))
            self._assign(r, "CHARGE", None, dock, 0.0, 90.0)
            return
        shelf = self.rng.choice(self.site.shelf_spots)
        x, y = center(shelf)
        pickup = Location(label=f"shelf {shelf[0]},{shelf[1]}", x=x, y=y)
        if r.model == "AMR":
            self._assign(r, "MOVE_TOTE", pickup, self._least_busy("pack"), self.rng.uniform(6, 12))
        else:
            self._assign(r, "PICK", pickup, self._least_busy("pick"), self.rng.uniform(12, 25))

    def _assign(
        self,
        r: Robot,
        kind: str,
        pickup: Location | None,
        to: Station,
        work_s: float,
        until_soc: float | None = None,
    ) -> None:
        self.next_id += 1
        task = TaskAssignment.model_validate(
            {
                "task_id": f"T-{self.next_id:04d}",
                "kind": kind,
                "pickup": pickup,
                "dropoff": Location(label=to.id, x=to.x, y=to.y),
                "work_s": work_s,
                "until_soc": until_soc,
            }
        )
        cmd = RobotCommand(
            command_id=f"C-{self.next_id:04d}",
            robot_id=r.id,
            kind="ASSIGN_TASK",
            issued_at=self.now_ms,
            task=task,
            task_id=None,
        )
        self.handle(cmd)

    def _least_busy(self, kind: str) -> Station:
        """The station with the fewest robots heading to it (ties at random). Spreading the
        load keeps queues short; the server's task generator does the same."""
        stations = self.site.stations_of(kind)
        load = {s.id: 0 for s in stations}
        for r in self.robots:
            if r.task and r.task.dropoff.label in load:
                load[r.task.dropoff.label] += 1
        least = min(load.values())
        return self.rng.choice([s for s in stations if load[s.id] == least])
