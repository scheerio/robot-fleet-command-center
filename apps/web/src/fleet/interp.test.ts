import { describe, expect, it } from 'vitest';
import { ClockOffset, lerpAngle, poseAt, type Sample } from './interp';

const s = (t: number, x: number, theta = 0): Sample => ({ t, x, y: 0, theta });

describe('poseAt', () => {
  const samples = [s(1000, 0), s(2000, 10), s(3000, 10, Math.PI / 2)];

  it('blends between the two samples around t', () => {
    expect(poseAt(samples, 1500)?.x).toBeCloseTo(5);
    expect(poseAt(samples, 2500)?.theta).toBeCloseTo(Math.PI / 4);
  });

  it('holds the first or last pose outside the sampled range (never extrapolates)', () => {
    expect(poseAt(samples, 0)?.x).toBe(0);
    expect(poseAt(samples, 9999)).toEqual(samples[2]);
  });

  it('returns null with no samples', () => {
    expect(poseAt([], 1000)).toBeNull();
  });
});

describe('lerpAngle', () => {
  it('turns the short way across ±π', () => {
    const a = (170 * Math.PI) / 180;
    const b = (-170 * Math.PI) / 180;
    // Halfway from 170° to −170° is 180°, not 0°.
    expect(Math.abs(Math.cos(lerpAngle(a, b, 0.5)) + 1)).toBeLessThan(1e-9);
  });
});

describe('ClockOffset', () => {
  it('uses the smallest recent (received − sampled) as the skew estimate', () => {
    const c = new ClockOffset(3);
    expect(c.offsetMs).toBe(0);
    for (const d of [40, 12, 30]) c.observe(d);
    expect(c.offsetMs).toBe(12);
    c.observe(25); // 40 drops out of the window, but 12 is still in it
    expect(c.offsetMs).toBe(12);
    c.observe(20);
    c.observe(22); // now 12 has dropped out
    expect(c.offsetMs).toBe(20);
  });
});
