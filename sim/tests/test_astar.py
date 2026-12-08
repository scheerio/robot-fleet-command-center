import random
from collections import deque
from collections.abc import Callable

from rfcc_sim.astar import astar
from rfcc_sim.site import Cell


def grid(size: int, density: float, rng: random.Random) -> set[Cell]:
    return {(x, y) for x in range(size) for y in range(size) if rng.random() < density}


Neighbors = Callable[[Cell], list[Cell]]


def neighbors_fn(size: int, walls: set[Cell]) -> Neighbors:
    def neighbors(c: Cell) -> list[Cell]:
        x, y = c
        cand = [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
        return [n for n in cand if 0 <= n[0] < size and 0 <= n[1] < size and n not in walls]

    return neighbors


def bfs_length(start: Cell, goal: Cell, neighbors: Neighbors) -> int | None:
    """Reference answer: breadth-first search always finds a shortest path on unit costs."""
    dist = {start: 0}
    q = deque([start])
    while q:
        c = q.popleft()
        if c == goal:
            return dist[c]
        for n in neighbors(c):
            if n not in dist:
                dist[n] = dist[c] + 1
                q.append(n)
    return None


def test_astar_matches_bfs_on_random_grids() -> None:
    rng = random.Random(42)
    checked = 0
    for _ in range(300):
        size = rng.randint(4, 12)
        walls = grid(size, 0.3, rng)
        free = [(x, y) for x in range(size) for y in range(size) if (x, y) not in walls]
        if len(free) < 2:
            continue
        start, goal = rng.sample(free, 2)
        nb = neighbors_fn(size, walls)
        path = astar(start, goal, nb)
        expected = bfs_length(start, goal, nb)
        if expected is None:
            assert path is None
            continue
        assert path is not None and len(path) == expected  # shortest
        # A real path: every step moves to an adjacent free cell, ending at the goal.
        prev = start
        for c in path:
            assert c in nb(prev)
            prev = c
        assert path[-1] == goal
        checked += 1
    assert checked > 150


def test_start_equals_goal() -> None:
    assert astar((1, 1), (1, 1), neighbors_fn(3, set())) == []


def test_temporary_obstacles_force_a_detour_but_the_goal_is_always_allowed() -> None:
    nb = neighbors_fn(3, set())
    # Block the middle column except the goal's row: the path must go around.
    blocked = {(1, 0), (1, 1)}
    path = astar((0, 0), (2, 0), nb, blocked=lambda c: c in blocked)
    assert path is not None and len(path) == 6 and not (set(path) & blocked)
    # Even if the goal itself is occupied, we still get a path to it (the robot waits there).
    assert astar((0, 0), (1, 0), nb, blocked=lambda c: c == (1, 0)) == [(1, 0)]
