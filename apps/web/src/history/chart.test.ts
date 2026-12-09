import { describe, expect, it } from 'vitest';
import {
  CHANNELS,
  nearestIndex,
  niceTicks,
  segments,
  thresholds,
  timeTicks,
  yDomain,
} from './chart';

const motor = CHANNELS.find((c) => c.channel === 'motor_temp_max')!;
const loc = CHANNELS.find((c) => c.channel === 'loc_confidence')!;

describe('chart helpers', () => {
  it.each([
    [0, 100, 3, [0, 50, 100]],
    [35, 90, 3, [40, 60, 80]],
    [-84, -55, 3, [-80, -70, -60]],
    [0.5, 0.95, 4, [0.6, 0.8]],
    [22, 57, 2, [30, 40, 50]], // a single tick (40) is not a scale
  ])('niceTicks(%d, %d, %d)', (lo, hi, n, want) => {
    expect(niceTicks(lo, hi, n)).toEqual(want);
  });

  it('y range includes every limit so headroom is visible', () => {
    const [lo, hi] = yDomain(motor, [38], [45], [70, 85]);
    expect(lo).toBeLessThan(38);
    expect(hi).toBeGreaterThan(85);
    expect(yDomain(loc, [0.5], [0.9], [80, 60])).toEqual([0, 100]);
  });

  it('limits are scaled to display units', () => {
    const limit = {
      rule: 'LOCALIZATION' as const,
      channel: 'loc_confidence',
      label: 'Localization',
      unit: '',
      yellow_low: 0.8,
      red_low: 0.6,
      yellow_high: null,
      red_high: null,
      hysteresis: 0.05,
    };
    expect(thresholds(limit, 100)).toEqual([
      { level: 'yellow', value: 80 },
      { level: 'red', value: 60 },
    ]);
    expect(thresholds(undefined, 1)).toEqual([]);
  });

  it('lines break at gaps in the data', () => {
    expect(segments([0, 5, 10, 30, 35], 5)).toEqual([
      [0, 2],
      [3, 4],
    ]);
    expect(segments([], 5)).toEqual([]);
  });

  it('nearestIndex snaps to the closest bucket', () => {
    const t = [0, 10, 20];
    expect([-5, 4, 6, 14, 16, 99].map((ms) => nearestIndex(t, ms))).toEqual([0, 0, 1, 1, 2, 2]);
    expect(nearestIndex([], 5)).toBe(-1);
  });

  it('time ticks are round and inside the window', () => {
    const from = Date.UTC(2026, 11, 8, 12, 7);
    const ticks = timeTicks(from, from + 3600e3);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    expect(ticks.every((v) => v >= from && v <= from + 3600e3 && v % (15 * 60e3) === 0)).toBe(true);
  });
});
