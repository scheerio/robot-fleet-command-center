/**
 * Label decluttering for the floor map. With 200 robots, labels drawn for every robot pile up
 * into an unreadable smear around busy stations. Each frame we place labels greedily in
 * priority order (selected robot, then robots with alarms, then the rest by id so the choice
 * is stable frame to frame) and skip any label whose box would overlap one already placed.
 * The robots themselves always draw; only text that would collide is dropped.
 *
 * Boxes are bucketed in a coarse grid, so each check looks at a few neighbours instead of
 * every placed label: about O(n) per frame rather than O(n²).
 */

export interface LabelCandidate {
  id: string;
  /** Box in screen pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Higher is placed first. */
  priority: number;
}

const CELL = 32;

export function placeLabels(candidates: readonly LabelCandidate[]): Set<string> {
  const order = [...candidates].sort(
    (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const grid = new Map<string, LabelCandidate[]>();
  const placed = new Set<string>();
  for (const c of order) {
    const x0 = Math.floor(c.x / CELL);
    const x1 = Math.floor((c.x + c.w) / CELL);
    const y0 = Math.floor(c.y / CELL);
    const y1 = Math.floor((c.y + c.h) / CELL);
    let clear = true;
    outer: for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        for (const o of grid.get(`${gx},${gy}`) ?? []) {
          if (c.x < o.x + o.w && o.x < c.x + c.w && c.y < o.y + o.h && o.y < c.y + c.h) {
            clear = false;
            break outer;
          }
        }
      }
    }
    if (!clear) continue;
    placed.add(c.id);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const k = `${gx},${gy}`;
        const cell = grid.get(k);
        if (cell) cell.push(c);
        else grid.set(k, [c]);
      }
    }
  }
  return placed;
}
