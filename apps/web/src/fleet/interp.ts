/**
 * Smooth motion from 1 Hz telemetry ("entity interpolation", as in multiplayer games).
 *
 * Each robot reports its pose once a second. Drawing the latest pose would make robots jump
 * once a second; guessing ahead (extrapolating) overshoots at every corner. Instead the map
 * draws each robot slightly in the past, at a time we already have samples on both sides
 * of, and blends between them. Motion is perfectly smooth and follows the real route. The cost
 * is that the map runs INTERP_DELAY_MS behind; the table and detail panel show the newest values.
 */

export interface Sample {
  /** Robot time (Unix ms) when the pose was measured. */
  t: number;
  x: number;
  y: number;
  theta: number;
}

/** Slightly over one update interval, so two samples nearly always bracket the render time. */
export const INTERP_DELAY_MS = 1100;

/** Blend two headings the short way round (350° → 10° turns 20°, not 340°). */
export function lerpAngle(a: number, b: number, f: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * f;
}

/** The pose at time t (robot clock), blended between the samples around it. */
export function poseAt(samples: readonly Sample[], t: number): Sample | null {
  const first = samples[0];
  const last = samples.at(-1);
  if (!first || !last) return null;
  if (t <= first.t) return first;
  if (t >= last.t) return last; // no newer data yet: hold the last pose rather than guess
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i]!;
    const b = samples[i + 1]!;
    if (t >= a.t && t < b.t) {
      const f = (t - a.t) / (b.t - a.t);
      return {
        t,
        x: a.x + (b.x - a.x) * f,
        y: a.y + (b.y - a.y) * f,
        theta: lerpAngle(a.theta, b.theta, f),
      };
    }
  }
  return last;
}

/**
 * Estimates (browser clock − robot clock) so we can turn "now" into robot time.
 *
 * Each message gives received − sampled = clock skew + transit delay. The smallest value
 * seen recently is the best estimate of the skew alone (the message that had the least delay).
 * On one machine the skew is ~0 and this is just the network delay.
 */
export class ClockOffset {
  private recent: number[] = [];
  private readonly window: number;

  constructor(window = 100) {
    this.window = window;
  }

  observe(receivedMinusSampled: number): void {
    this.recent.push(receivedMinusSampled);
    if (this.recent.length > this.window) this.recent.shift();
  }

  get offsetMs(): number {
    return this.recent.length ? Math.min(...this.recent) : 0;
  }
}
