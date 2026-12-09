import type { Replay, ReplayChange, ReplayMarker } from '../contracts/replay';
import type { Telemetry } from '../contracts/ws';
import { lerpAngle } from './interp';
import type { DisplayState } from './states';

/** No sample for this long means the robot was offline (the live view uses the same 5 s). */
export const OFFLINE_AFTER_MS = 5000;

export const REPLAY_SPEEDS = [1, 5, 20, 60] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export interface ReplayRobot {
  id: string;
  model: Telemetry['model'];
  t: number[];
  x: number[];
  y: number[];
  theta: number[];
  soc: number[];
  changes: ReplayChange[];
  /** changes[i].t, for bisection. */
  changeT: number[];
}

export interface ReplayPose {
  x: number;
  y: number;
  theta: number;
}

export interface ReplayStatus {
  state: DisplayState;
  taskId: string | null;
  soc: number;
}

/** Index of the last element of a sorted array that is <= t, or -1 if none. */
export function lastAtOrBefore(sorted: readonly number[], t: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * A recorded window of the floor, queried by time. Samples are 1 Hz, so poses are blended
 * between the two samples around t exactly as the live map does, and a 30-minute replay
 * (1,800 samples per robot) is searched by bisection, not scanned, every frame.
 */
export class ReplayModel {
  readonly from: number;
  readonly to: number;
  readonly robots: ReplayRobot[];
  readonly markers: ReplayMarker[];

  constructor(data: Replay) {
    this.from = data.from;
    this.to = data.to;
    this.markers = data.markers;
    this.robots = data.robots.map((r) => ({
      id: r.robot_id,
      model: r.model,
      t: r.t,
      x: r.x,
      y: r.y,
      theta: r.theta,
      soc: r.soc,
      changes: r.changes,
      changeT: r.changes.map((c) => c.t),
    }));
  }

  /**
   * Where the robot was at t, or null before its first sample (it isn't on the map yet).
   * Across a gap (offline) it holds the last pose, as the live map does.
   */
  poseAt(r: ReplayRobot, t: number): ReplayPose | null {
    const i = lastAtOrBefore(r.t, t);
    if (i < 0) return null;
    const a = i;
    const b = i + 1;
    if (b >= r.t.length || r.t[b]! - r.t[a]! > OFFLINE_AFTER_MS) {
      return { x: r.x[a]!, y: r.y[a]!, theta: r.theta[a]! };
    }
    const f = (t - r.t[a]!) / (r.t[b]! - r.t[a]!);
    return {
      x: r.x[a]! + (r.x[b]! - r.x[a]!) * f,
      y: r.y[a]! + (r.y[b]! - r.y[a]!) * f,
      theta: lerpAngle(r.theta[a]!, r.theta[b]!, f),
    };
  }

  /** State, task and battery at t. Offline if the last sample is more than 5 s old. */
  statusAt(r: ReplayRobot, t: number): ReplayStatus | null {
    const i = lastAtOrBefore(r.t, t);
    if (i < 0) return null;
    const c = r.changes[lastAtOrBefore(r.changeT, t)] ?? r.changes[0];
    const offline = t - r.t[i]! > OFFLINE_AFTER_MS;
    return {
      state: offline ? 'OFFLINE' : (c?.state ?? 'IDLE'),
      taskId: c?.task_id ?? null,
      soc: r.soc[i]!,
    };
  }
}

/**
 * The replay's playback position. Read every animation frame, so it's a plain object, not
 * React state: time(now) works out where playback is from when it last started and how fast.
 */
export class ReplayClock {
  readonly from: number;
  readonly to: number;
  private anchorT: number;
  private anchorWall = 0;
  playing = false;
  speed: ReplaySpeed = 1;

  constructor(from: number, to: number, start = from) {
    this.from = from;
    this.to = to;
    this.anchorT = clamp(start, from, to);
  }

  time(wallNow: number): number {
    if (!this.playing) return this.anchorT;
    const t = this.anchorT + (wallNow - this.anchorWall) * this.speed;
    if (t >= this.to) {
      // Reached the end: stop there.
      this.anchorT = this.to;
      this.playing = false;
      return this.to;
    }
    return t;
  }

  play(wallNow: number): void {
    if (this.playing) return;
    if (this.anchorT >= this.to) this.anchorT = this.from; // play again from the start
    this.anchorWall = wallNow;
    this.playing = true;
  }

  pause(wallNow: number): void {
    this.anchorT = this.time(wallNow);
    this.playing = false;
  }

  seek(t: number, wallNow: number): void {
    this.anchorT = clamp(t, this.from, this.to);
    this.anchorWall = wallNow;
  }

  setSpeed(speed: ReplaySpeed, wallNow: number): void {
    this.anchorT = this.time(wallNow);
    this.anchorWall = wallNow;
    this.speed = speed;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
