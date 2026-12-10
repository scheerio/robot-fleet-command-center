import type { Site } from '../contracts/site';
import type { Telemetry } from '../contracts/ws';
import { STATE_STYLE, type DisplayState } from '../fleet/states';

/** Maps floor metres to canvas pixels. y is flipped: north is up on screen. */
export interface View {
  scale: number; // px per metre
  ox: number;
  oy: number;
  heightM: number;
}

export function fitView(site: Site, widthPx: number, heightPx: number, margin = 16): View {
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
  zoneLabel: '#5b6878',
  rack: '#1c2836',
  rackEdge: '#2d3b4e',
  station: '#8b98a8',
  charger: '#a371f7',
  ap: '#3d4b5c',
  text: '#e6edf3',
};

const ZONE_FONT = '600 12px system-ui, sans-serif';
const SMALL_FONT = '10px ui-monospace, Menlo, monospace';

/** The floor: zones, racks, parking, stations, chargers and Wi-Fi access points. */
export function drawFloor(ctx: CanvasRenderingContext2D, site: Site, v: View): void {
  const s = v.scale;
  const rect = (r: readonly number[]) => {
    const [x, y, w, h] = r as [number, number, number, number];
    const [sx, sy] = toScreen(v, x, y + h);
    return [sx, sy, w * s, h * s] as const;
  };
  ctx.fillStyle = C.floor;
  ctx.fillRect(...rect([0, 0, site.width_m, site.height_m]));
  ctx.strokeStyle = C.wall;
  ctx.lineWidth = 2;
  ctx.strokeRect(...rect([0, 0, site.width_m, site.height_m]));

  ctx.font = ZONE_FONT;
  ctx.textBaseline = 'top';
  for (const z of site.zones) {
    const [x, y, w, h] = rect(z.rect);
    ctx.fillStyle = C.zone;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(139, 152, 168, 0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = C.zoneLabel;
    ctx.fillText(z.name, x + 6, y + 5);
  }

  for (const r of site.racks) {
    const [x, y, w, h] = rect(r.rect);
    ctx.fillStyle = C.rack;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = C.rackEdge;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  ctx.font = SMALL_FONT;
  ctx.textBaseline = 'middle';
  // Parking: where idle robots wait. Kept quiet (a faint strip, one tick per spot, a small P)
  // so it never competes with robots or alarms.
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
    ctx.fillStyle = C.zoneLabel;
    ctx.fillText('P', x + w + 4, y + h / 2); // a parking sign; the ids don't matter to operators
  }
  ctx.textAlign = 'left';
  for (const st of site.stations) {
    const [x, y] = toScreen(v, st.x, st.y);
    const half = 0.45 * s;
    if (st.kind === 'charger') {
      ctx.strokeStyle = C.charger;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
      ctx.fillStyle = C.charger;
      ctx.fillText('⚡', x - half - 14, y);
    } else {
      ctx.strokeStyle = C.station;
      ctx.lineWidth = 1;
      ctx.setLineDash(st.kind === 'dock' ? [3, 3] : []);
      ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
      ctx.setLineDash([]);
    }
    ctx.fillStyle = st.kind === 'charger' ? C.charger : C.station;
    const labelX = st.kind === 'pick' ? x - half - 4 : x + half + 4;
    ctx.textAlign = st.kind === 'pick' ? 'right' : 'left';
    ctx.fillText(st.id, labelX, st.kind === 'pack' ? y - half - 6 : y);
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
  }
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
}

/** Screen box of a robot's label, for decluttering (matches where drawRobot puts it). */
export function labelBox(v: View, r: RobotDraw): { x: number; y: number; w: number; h: number } {
  const [x, y] = toScreen(v, r.x, r.y);
  const size = (r.model === 'AMR' ? 0.82 : 0.78) * v.scale;
  // 10 px monospace is ~6 px per character; pad so neighbouring labels never touch.
  const w = shortId(r.id).length * 6 + 8;
  return { x: x - w / 2, y: y - size * 0.6 - 11, w, h: 12 };
}

/** A robot: square = tote AMR, circle = humanoid; a notch shows heading; fill shows state. */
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

  if (s >= 11 && r.label !== false) {
    ctx.font = SMALL_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = r.selected ? C.text : 'rgba(230, 237, 243, 0.7)';
    ctx.fillText(shortId(r.id), x, y - size * 0.6);
    ctx.textAlign = 'left';
  }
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
