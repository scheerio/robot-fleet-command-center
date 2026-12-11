/**
 * Label decluttering for the floor map. With 200 robots, labels drawn for every robot pile up
 * into an unreadable smear around busy stations. Each frame we place labels greedily in
 * priority order (selected robot, then robots with alarms, then the rest by id so the choice
 * is stable frame to frame) and skip any label whose box would overlap one already placed.
 * The robots themselves always draw; only text that would collide is dropped. Each dropped
 * label is credited to the shown label that blocked it, so a crowd reads "A05 +2".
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

/** Returns the ids whose labels are shown, each with how many hidden labels it stands for. */
export function placeLabels(candidates: readonly LabelCandidate[]): Map<string, number> {
  const order = [...candidates].sort(
    (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const grid = new Map<string, LabelCandidate[]>();
  const placed = new Map<string, number>();
  for (const c of order) {
    const x0 = Math.floor(c.x / CELL);
    const x1 = Math.floor((c.x + c.w) / CELL);
    const y0 = Math.floor(c.y / CELL);
    const y1 = Math.floor((c.y + c.h) / CELL);
    let blocker: LabelCandidate | null = null;
    outer: for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        for (const o of grid.get(`${gx},${gy}`) ?? []) {
          if (c.x < o.x + o.w && o.x < c.x + c.w && c.y < o.y + o.h && o.y < c.y + c.h) {
            blocker = o;
            break outer;
          }
        }
      }
    }
    if (blocker) {
      placed.set(blocker.id, (placed.get(blocker.id) ?? 0) + 1);
      continue;
    }
    placed.set(c.id, 0);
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

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where to put an area's name ("Zone A"): the first inside corner of the area (top-left,
 * top-right, bottom-right, bottom-left) where a w×h label clears every obstacle (racks,
 * parking strips, stations and their labels). Falls back to top-left if every corner is
 * taken. Fixes names drawn under a parking strip, or running into the next area's name.
 */
export function cornerFor(
  area: Box,
  w: number,
  h: number,
  pad: number,
  obstacles: readonly Box[],
): Box {
  const left = area.x + pad;
  const right = area.x + area.w - pad - w;
  const top = area.y + pad;
  const bottom = area.y + area.h - pad - h;
  const corners = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom }, // diagonal from top-left, so it can't stack against the next area's name
    { x: left, y: bottom },
  ].map((c) => ({ ...c, w, h }));
  return corners.find((c) => !obstacles.some((o) => overlaps(c, o))) ?? corners[0]!;
}
