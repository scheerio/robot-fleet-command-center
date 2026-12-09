"""The floor map (contracts/site-atx1.json) as a grid the robots can plan on.

Cells are 1 m squares: cell (i, j) covers [i, i+1) x [j, j+1), with the origin at the
south-west corner, x east and y north. Racks block the cells they cover; everything else
inside the walls is drivable.
"""

import json
import math
from collections.abc import Iterator
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path
from typing import Any

Cell = tuple[int, int]

# sim/src/rfcc_sim/site.py -> repo root is three levels above the package directory.
DEFAULT_SITE = Path(__file__).resolve().parents[3] / "contracts" / "site-atx1.json"


@dataclass(frozen=True)
class Station:
    id: str
    kind: str  # pick | pack | dock | charger
    x: float
    y: float

    @property
    def cell(self) -> Cell:
        return (math.floor(self.x), math.floor(self.y))


def center(c: Cell) -> tuple[float, float]:
    return (c[0] + 0.5, c[1] + 0.5)


class Site:
    def __init__(self, data: dict[str, Any]) -> None:
        self.id: str = data["id"]
        self.width: int = data["width_m"]
        self.height: int = data["height_m"]
        self.zones: list[tuple[str, tuple[float, float, float, float]]] = [
            (z["id"], tuple(z["rect"])) for z in data["zones"]
        ]
        self.stations = [Station(s["id"], s["kind"], s["x"], s["y"]) for s in data["stations"]]
        # id -> (x, y)
        self.access_points: dict[str, tuple[float, float]] = {
            a["id"]: (a["x"], a["y"]) for a in data["access_points"]
        }
        blocked: set[Cell] = set()
        for rack in data["racks"]:
            x, y, w, h = rack["rect"]
            for i in range(math.floor(x), math.ceil(x + w)):
                for j in range(math.floor(y), math.ceil(y + h)):
                    blocked.add((i, j))
        self.blocked = frozenset(blocked)
        spots: set[Cell] = set()
        for area in data["parking"]:
            x, y, w, h = area["rect"]
            for i in range(math.floor(x), math.ceil(x + w)):
                for j in range(math.floor(y), math.ceil(y + h)):
                    spots.add((i, j))
        # Where idle robots wait, out of the way of stations and traffic.
        self.parking = frozenset(spots)

    def passable(self, c: Cell) -> bool:
        return 0 <= c[0] < self.width and 0 <= c[1] < self.height and c not in self.blocked

    def neighbors(self, c: Cell) -> Iterator[Cell]:
        """4-connected moves (no diagonals), so robots stay in lanes and can't cut rack corners."""
        x, y = c
        for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if self.passable(n):
                yield n

    @cached_property
    def shelf_spots(self) -> list[Cell]:
        """Aisle cells directly beside a rack: where a robot stops to load or pick."""
        spots = {
            (x, y + dy) for (x, y) in self.blocked for dy in (1, -1) if self.passable((x, y + dy))
        }
        return sorted(spots)

    def stations_of(self, kind: str) -> list[Station]:
        return [s for s in self.stations if s.kind == kind]

    def zone_at(self, x: float, y: float) -> str | None:
        for zid, (zx, zy, zw, zh) in self.zones:
            if zx <= x < zx + zw and zy <= y < zy + zh:
                return zid
        return None

    def nearest_ap_distance(self, x: float, y: float, down: frozenset[str] = frozenset()) -> float:
        """Distance to the nearest working access point (inf if every one is down)."""
        return min(
            (math.dist((x, y), xy) for ap, xy in self.access_points.items() if ap not in down),
            default=math.inf,
        )

    def ap_in_zone(self, zone: str) -> str | None:
        return next(
            (ap for ap, xy in self.access_points.items() if self.zone_at(*xy) == zone), None
        )

    @cached_property
    def aisles(self) -> list[list[Cell]]:
        """Cross-sections of the aisles between racks: vertical runs of free cells with a rack
        directly below and above. Blocking one run blocks that aisle at that point."""
        runs = []
        for x, y0 in self.shelf_spots:
            if (x, y0 - 1) not in self.blocked:
                continue
            run, y = [], y0
            while self.passable((x, y)):
                run.append((x, y))
                y += 1
            if (x, y) in self.blocked:
                runs.append(run)
        return runs


def load_site(path: Path = DEFAULT_SITE) -> Site:
    return Site(json.loads(path.read_text()))
