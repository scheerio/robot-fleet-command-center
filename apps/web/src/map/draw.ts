import type { Site } from '../contracts/site';
import type { Telemetry } from '../contracts/ws';
import { STATE_STYLE, type DisplayState } from '../fleet/states';
import { cornerFor, type Box } from './labels';

/** Maps floor metres to canvas pixels. y is flipped: north is up on screen. */
export interface View {
  scale: number; // px per metre
  ox: number;
  oy: number;
  heightM: number;
}

export function fitView(site: Site, widthPx: number, heightPx: number, margin = 8): View {
  const scale = Math.min(
    (widthPx - 2 * margin) / site.width_m,
    (heightPx - 2 * margin) / site.height_m,
  );
  return {
    scale,
    ox: (widthPx - site.width_m * scale) / 2,
    oy: (heightPx - site.height_m * scale) / 2,
    heightM: site.height_m,
  };
}

export const toScreen = (v: View, x: number, y: number): [number, number] => [
  v.ox + x * v.scale,
  v.oy + (v.heightM - y) * v.scale,
];

export const toFloor = (v: View, px: number, py: number): [number, number] => [
  (px - v.ox) / v.scale,
  v.heightM - (py - v.oy) / v.scale,
];

const C = {
  floor: '#0e141b',
  wall: '#243040',
  zone: 'rgba(79, 195, 247, 0.035)',
  zoneLabel: '#7d8a9a',
  plate: 'rgba(14, 20, 27, 0.85)', // behind area names, so racks and strips never show through
  rack: '#1c2836',
  rackEdge: '#2d3b4e',
  station: '#8b98a8',
  charger: '#a371f7',
  ap: '#3d4b5c',
  text: '#e6edf3',
};

const ZONE_FONT = '600 12px system-ui, sans-serif';
const ZONE_FONT_SMALL = '600 10px system-ui, sans-serif';
const SMALL_FONT = '10px ui-monospace, Menlo, monospace';
/** Below this many px per metre robots are too small to label (about a 1100 px wide map). */
export const LABEL_MIN_SCALE = 9;
const MORE_FONT = '9px ui-monospace, Menlo, monospace';

/**
 * The floor: zones, racks, parking, stations, chargers and Wi-Fi access points. Returns the
 * screen boxes of the text it drew (station ids, area names), so robot labels can stay off them.
 */
export function drawFloor(ctx: CanvasRenderingContext2D, site: Site, v: View): Box[] {
  const s = v.scale;
  const rect = (r: readonly number[]) => {
    const [x, y, w, h] = r as [number, number, number, number];
    const [sx, sy] = toScreen(v, x, y + h);
    return [sx, sy, w * s, h * s] as const;
  };
  const box = (r: readonly number[]): Box => {
    const [x, y, w, h] = rect(r);
    return { x, y, w, h };
  };
  // Everything drawn on the floor, so the area names can be placed clear of it (see below).
  const taken: Box[] = [];
  const texts: Box[] = [];

  ctx.fillStyle = C.floor;
  ctx.fillRect(...rect([0, 0, site.width_m, site.height_m]));
  ctx.strokeStyle = C.wall;
  ctx.lineWidth = 2;
  ctx.strokeRect(...rect([0, 0, site.width_m, site.height_m]));

  for (const z of site.zones) {
    const [x, y, w, h] = rect(z.rect);
    ctx.fillStyle = C.zone;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(139, 152, 168, 0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  for (const r of site.racks) {
    const [x, y, w, h] = rect(r.rect);
    ctx.fillStyle = C.rack;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = C.rackEdge;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    taken.push({ x, y, w, h });
  }

  ctx.font = SMALL_FONT;
  ctx.textBaseline = 'middle';
  // Parking: where idle robots wait. Kept quiet (a faint strip, one tick per spot; the legend
  // names it) so it never competes with robots or alarms.
  for (const p of site.parking) {
    const [x, y, w, h] = rect(p.rect);
    ctx.fillStyle = 'rgba(139, 152, 168, 0.07)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(139, 152, 168, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < p.rect[2]; i++) {
      ctx.moveTo(Math.round(x + i * s) + 0.5, y + 2);
      ctx.lineTo(Math.round(x + i * s) + 0.5, y + h - 2);
    }
    ctx.stroke();
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    taken.push({ x: x - 2, y: y - 2, w: w + 4, h: h + 4 });
  }

  // Stations: a square each. Chargers carry a bolt inside and their id to the right (inside the
  // charging strip); the rest have their id centred above, clear of racks and walls (pick
  // stations sit at rack ends, docks on the wall).
  for (const st of site.stations) {
    const [x, y] = toScreen(v, st.x, st.y);
    const half = Math.max(4, 0.45 * s);
    const charger = st.kind === 'charger';
    ctx.strokeStyle = charger ? C.charger : C.station;
    ctx.lineWidth = charger ? 1.5 : 1;
    ctx.setLineDash(st.kind === 'dock' ? [3, 3] : []);
    ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
    ctx.setLineDash([]);
    ctx.fillStyle = charger ? C.charger : C.station;
    const tw = ctx.measureText(st.id).width;
    if (charger) {
      if (half >= 5) {
        ctx.textAlign = 'center';
        ctx.fillText('⚡', x, y + 0.5);
      }
      ctx.textAlign = 'left';
      ctx.fillText(st.id, x + half + 4, y);
      texts.push({ x: x + half + 3, y: y - 6, w: tw + 2, h: 12 });
      taken.push({ x: x - half, y: y - half, w: 2 * half + 4 + tw, h: 2 * half });
    } else {
      const ly = y - half - 7;
      ctx.textAlign = 'center';
      ctx.fillText(st.id, x, ly);
      texts.push({ x: x - tw / 2 - 1, y: ly - 6, w: tw + 2, h: 12 });
      taken.push({
        x: x - Math.max(half, tw / 2),
        y: ly - 6,
        w: Math.max(2 * half, tw),
        h: y + half - ly + 6,
      });
    }
  }
  ctx.textAlign = 'left';

  for (const ap of site.access_points) {
    const [x, y] = toScreen(v, ap.x, ap.y);
    ctx.strokeStyle = C.ap;
    ctx.lineWidth = 1.5;
    for (const r of [4, 8]) {
      ctx.beginPath();
      ctx.arc(x, y, r, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    }
    ctx.fillStyle = C.ap;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, 2 * Math.PI);
    ctx.fill();
    taken.push({ x: x - 9, y: y - 9, w: 18, h: 12 });
  }

  // Area names last, each on a small plate in the first corner of its area that's clear of
  // everything above. A name too wide for its area (the narrow charging strip on a small
  // screen) drops to a smaller font, then to the area's short id, rather than run into the
  // next area's name.
  ctx.textBaseline = 'middle';
  for (const z of site.zones) {
    const area = box(z.rect);
    let font = ZONE_FONT;
    let text = z.name;
    ctx.font = font;
    if (ctx.measureText(text).width + 20 > area.w) {
      font = ZONE_FONT_SMALL;
      ctx.font = font;
      if (ctx.measureText(text).width + 16 > area.w) text = z.id;
    }
    const w = ctx.measureText(text).width + 8;
    const spot = cornerFor(area, w, 16, 3, taken);
    texts.push(spot);
    ctx.fillStyle = C.plate;
    ctx.beginPath();
    ctx.roundRect(spot.x, spot.y, spot.w, spot.h, 3);
    ctx.fill();
    ctx.fillStyle = C.zoneLabel;
    ctx.font = font;
    ctx.fillText(text, spot.x + 4, spot.y + spot.h / 2 + 0.5);
  }
  return texts;
}

export interface RobotDraw {
  id: string;
  model: Telemetry['model'];
  state: DisplayState;
  x: number;
  y: number;
  theta: number;
  selected: boolean;
  /** Draw the id label (false when it would collide with another; see labels.ts). */
  label?: boolean;
  /** How many nearby robots' labels were hidden in favour of this one ("A05 +2"). */
  more?: number;
}

/** Screen box of a robot's label, for decluttering (matches where drawRobot puts it). */
export function labelBox(v: View, r: RobotDraw): { x: number; y: number; w: number; h: number } {
  const [x, y] = toScreen(v, r.x, r.y);
  const size = (r.model === 'AMR' ? 0.82 : 0.78) * v.scale;
  // 10 px monospace is ~6 px per character; pad so neighbouring labels never touch.
  const w = shortId(r.id).length * 6 + 8;
  return { x: x - w / 2, y: y - size * 0.6 - 11, w, h: 12 };
}

/** A robot: square = tote AMR, circle = humanoid; a notch shows heading; fill shows state. Its
 * label is drawn separately (drawRobotLabel), after all robots. */
export function drawRobot(ctx: CanvasRenderingContext2D, v: View, r: RobotDraw): void {
  const [x, y] = toScreen(v, r.x, r.y);
  const s = v.scale;
  const size = (r.model === 'AMR' ? 0.82 : 0.78) * s;
  const color = STATE_STYLE[r.state].color;
  const offline = r.state === 'OFFLINE';

  ctx.save();
  ctx.translate(x, y);
  if (r.selected) {
    ctx.strokeStyle = '#e6edf3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.95, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.rotate(-r.theta); // floor angles are counter-clockwise; canvas y points down
  ctx.beginPath();
  if (r.model === 'AMR') ctx.roundRect(-size / 2, -size / 2, size, size, size * 0.22);
  else ctx.arc(0, 0, size / 2, 0, 2 * Math.PI);
  if (offline) {
    ctx.setLineDash([3, 2]);
    ctx.strokeStyle = '#8b98a8';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ctx.fillStyle = color;
    ctx.fill();
    // Heading notch: a small dark triangle at the front edge.
    ctx.fillStyle = 'rgba(11, 15, 20, 0.75)';
    ctx.beginPath();
    ctx.moveTo(size * 0.42, 0);
    ctx.lineTo(size * 0.12, -size * 0.2);
    ctx.lineTo(size * 0.12, size * 0.2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * A robot's id label ("A05", "+2" when it stands for hidden neighbours). Drawn in a second pass,
 * after every robot body, so no robot covers another's label; a dark outline keeps the text
 * readable where it crosses a robot or a rack.
 */
export function drawRobotLabel(ctx: CanvasRenderingContext2D, v: View, r: RobotDraw): void {
  if (v.scale < LABEL_MIN_SCALE || r.label === false) return;
  const [x, y] = toScreen(v, r.x, r.y);
  const top = y - (r.model === 'AMR' ? 0.82 : 0.78) * v.scale * 0.6;
  const id = shortId(r.id);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.floor;
  ctx.font = SMALL_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.strokeText(id, x, top);
  ctx.fillStyle = r.selected ? C.text : 'rgba(230, 237, 243, 0.75)';
  ctx.fillText(id, x, top);
  if (r.more) {
    ctx.textAlign = 'left';
    ctx.font = MORE_FONT;
    const more = `+${r.more}`;
    const mx = x + id.length * 3 + 2;
    ctx.strokeText(more, mx, top);
    ctx.fillStyle = 'rgba(230, 237, 243, 0.5)';
    ctx.fillText(more, mx, top);
  }
  ctx.restore();
}

/**
 * A ring around a robot with an active alarm, in the alarm's color. Unacknowledged alarms
 * pulse (once a second) to pull the eye; once acknowledged the ring stays but holds still.
 * With reduced motion the pulse becomes a thicker steady ring.
 */
export function drawAlarmRing(
  ctx: CanvasRenderingContext2D,
  v: View,
  r: { x: number; y: number },
  color: string,
  unacked: boolean,
  nowMs: number,
  reducedMotion: boolean,
): void {
  const [x, y] = toScreen(v, r.x, r.y);
  const base = 0.75 * v.scale;
  ctx.save();
  ctx.strokeStyle = color;
  if (unacked && !reducedMotion) {
    const phase = (nowMs % 1000) / 1000; // 0 → 1 each second
    ctx.globalAlpha = 1 - phase;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, base * (1 + 0.8 * phase), 0, 2 * Math.PI);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.lineWidth = unacked && reducedMotion ? 3 : 1.5;
  ctx.beginPath();
  ctx.arc(x, y, base, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.restore();
}

/** "AMR-07" → "A07", "HUM-02" → "H02": compact labels for the map. */
export function shortId(id: string): string {
  const [model, num] = id.split('-');
  return `${(model ?? '?').charAt(0)}${num ?? ''}`;
}

/** The selected robot's remaining route, from where it's drawn now to its goal. */
export function drawPath(
  ctx: CanvasRenderingContext2D,
  v: View,
  from: { x: number; y: number },
  path: readonly (readonly [number, number])[],
): void {
  if (!path.length) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(79, 195, 247, 0.8)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(...toScreen(v, from.x, from.y));
  for (const [x, y] of path) ctx.lineTo(...toScreen(v, x, y));
  ctx.stroke();
  ctx.setLineDash([]);
  const [gx, gy] = path.at(-1)!;
  const [sx, sy] = toScreen(v, gx, gy);
  ctx.fillStyle = 'rgba(79, 195, 247, 0.9)';
  ctx.beginPath();
  ctx.arc(sx, sy, 4, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
}
