"""A* shortest paths on the floor grid.

A* explores cells in order of f = g + h, where g is the cost so far and h a guess of the cost
still to go. With 4-connected unit-cost moves, the Manhattan distance |dx| + |dy| never
overestimates the true remaining cost (it's admissible), which is what guarantees A* returns
a shortest path. It also explores far fewer cells than breadth-first search, because cells
pointing away from the goal get large f values and are rarely expanded.
"""

import heapq
import itertools
from collections.abc import Callable, Iterable

from .site import Cell


def manhattan(a: Cell, b: Cell) -> int:
    return abs(a[0] - b[0]) + abs(a[1] - b[1])


def astar(
    start: Cell,
    goal: Cell,
    neighbors: Callable[[Cell], Iterable[Cell]],
    blocked: Callable[[Cell], bool] = lambda _: False,
) -> list[Cell] | None:
    """Shortest path from start to goal, excluding start and ending at goal.

    `blocked` adds temporary obstacles (e.g. cells other robots occupy) on top of the map.
    Returns [] if start == goal and None if the goal can't be reached.
    """
    if start == goal:
        return []
    # The counter breaks ties between equal f values in insertion order, which keeps the
    # search deterministic (heapq would otherwise compare cells).
    tie = itertools.count()
    open_heap: list[tuple[int, int, Cell]] = [(manhattan(start, goal), next(tie), start)]
    came_from: dict[Cell, Cell] = {}
    g: dict[Cell, int] = {start: 0}
    while open_heap:
        _, _, cur = heapq.heappop(open_heap)
        if cur == goal:
            path = [cur]
            while path[-1] in came_from and came_from[path[-1]] != start:
                path.append(came_from[path[-1]])
            path.reverse()
            return path
        for n in neighbors(cur):
            if n != goal and blocked(n):
                continue
            cost = g[cur] + 1
            if cost < g.get(n, 1 << 30):
                g[n] = cost
                came_from[n] = cur
                heapq.heappush(open_heap, (cost + manhattan(n, goal), next(tie), n))
    return None
