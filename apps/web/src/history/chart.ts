import type { RobotHistory } from '../contracts/history';
import type { Limit } from '../contracts/ws';

export type Channel = keyof RobotHistory['series'];

export interface ChannelSpec {
  channel: Channel;
  label: string;
  unit: string;
  /** Multiply stored values for display (localization is stored 0-1, shown in %). */
  scale: number;
  decimals: number;
  /** Fixed y range in display units, or null to fit the data and the limits. */
  fixed: [number, number] | null;
}

export const CHANNELS: ChannelSpec[] = [
  { channel: 'battery.soc', label: 'Battery', unit: '%', scale: 1, decimals: 1, fixed: [0, 100] },
  {
    channel: 'battery.temp',
    label: 'Battery temp',
    unit: '°C',
    scale: 1,
    decimals: 1,
    fixed: null,
  },
  {
    channel: 'motor_temp_max',
    label: 'Motor / joint temp',
    unit: '°C',
    scale: 1,
    decimals: 1,
    fixed: null,
  },
  { channel: 'wifi_rssi', label: 'Wi-Fi', unit: 'dBm', scale: 1, decimals: 0, fixed: null },
  {
    channel: 'loc_confidence',
    label: 'Localization',
    unit: '%',
    scale: 100,
    decimals: 1,
    fixed: [0, 100],
  },
];

/** Limit thresholds in display units, worst last: [{ level, value }]. */
export function thresholds(
  limit: Limit | undefined,
  scale: number,
): Array<{ level: 'yellow' | 'red'; value: number }> {
  if (!limit) return [];
  const out: Array<{ level: 'yellow' | 'red'; value: number }> = [];
  for (const [level, v] of [
    ['yellow', limit.yellow_low ?? limit.yellow_high],
    ['red', limit.red_low ?? limit.red_high],
  ] as const) {
    if (v !== null) out.push({ level, value: v * scale });
  }
  return out;
}

/**
 * The y range: fixed for percentages; otherwise the data's min-max widened to include every
 * limit, so the operator always sees how much headroom is left. Padded by 5 %.
 */
export function yDomain(
  spec: ChannelSpec,
  min: number[],
  max: number[],
  limits: number[],
): [number, number] {
  if (spec.fixed) return spec.fixed;
  const values = [...min, ...max].map((v) => v * spec.scale).concat(limits);
  if (!values.length) return [0, 1];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < 1e-9) [lo, hi] = [lo - 1, hi + 1];
  const pad = (hi - lo) * 0.05;
  return [lo - pad, hi + pad];
}

/**
 * About `count` round tick values inside [lo, hi] (1, 2, 2.5 or 5 x 10^n steps), and always
 * at least two, so every axis has a scale.
 */
export function niceTicks(lo: number, hi: number, count = 3): number[] {
  for (let c = count; c <= count + 4; c++) {
    const ticks = ticksFor(lo, hi, c);
    if (ticks.length >= 2) return ticks;
  }
  return ticksFor(lo, hi, count + 4);
}

function ticksFor(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    ticks.push(Math.round(v * 1e6) / 1e6);
  }
  return ticks;
}

/**
 * Splits bucket indexes into runs with no missing buckets, so the line breaks where the robot
 * was offline instead of drawing a straight line across the gap.
 */
export function segments(t: number[], bucketMs: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start = 0;
  for (let i = 1; i <= t.length; i++) {
    if (i === t.length || t[i]! - t[i - 1]! > 1.5 * bucketMs) {
      if (i > start) out.push([start, i - 1]);
      start = i;
    }
  }
  return out;
}

/** Index of the bucket nearest to time `ms` (t is sorted). */
export function nearestIndex(t: number[], ms: number): number {
  if (!t.length) return -1;
  let lo = 0;
  let hi = t.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid]! < ms) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && ms - t[lo - 1]! < t[lo]! - ms ? lo - 1 : lo;
}

/** Time-axis ticks on round clock times: every 5 min for 15 min, 15 min for 1 h, … */
export function timeTicks(from: number, to: number): number[] {
  const span = to - from;
  const steps = [60e3, 5 * 60e3, 15 * 60e3, 30 * 60e3, 3600e3, 2 * 3600e3, 6 * 3600e3];
  const step = steps.find((s) => span / s <= 4) ?? steps.at(-1)!;
  // Round in local time, so ticks land on :00, :15… on the operator's clock.
  const offset = new Date(from).getTimezoneOffset() * 60e3;
  const out = [];
  for (let v = Math.ceil((from - offset) / step) * step + offset; v <= to; v += step) out.push(v);
  return out;
}

export function clock(ms: number, seconds = false): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    hour12: false,
  });
}
