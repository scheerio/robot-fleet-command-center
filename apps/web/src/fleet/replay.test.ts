import { describe, expect, it } from 'vitest';
import fixture from '../../../../contracts/fixtures/replay.json';
import type { Replay } from '../contracts/replay';
import { isReplay } from '../contracts/validate';
import { lastAtOrBefore, ReplayClock, ReplayModel } from './replay';

const T0 = 1_800_000_000_000;
const data = (): Replay => ({
  from: T0,
  to: T0 + 60_000,
  markers: [],
  robots: [
    {
      robot_id: 'AMR-01',
      model: 'AMR',
      // 1 Hz, then a 10 s gap (offline), then back.
      t: [T0, T0 + 1000, T0 + 2000, T0 + 12_000],
      x: [10, 11, 12, 20],
      y: [5, 5, 5, 5],
      theta: [0, 0, 0, 1],
      soc: [80, 79.9, 79.8, 79],
      changes: [
        { t: T0, state: 'NAVIGATING', task_id: 'T-0001' },
        { t: T0 + 2000, state: 'FAULT', task_id: null },
      ],
    },
  ],
});

describe('replay contract', () => {
  it('accepts the shared fixture', () => {
    expect(isReplay(fixture)).toBe(true);
  });
});

describe('lastAtOrBefore', () => {
  it.each([
    [T0 - 1, -1],
    [T0, 0],
    [T0 + 999, 0],
    [T0 + 1000, 1],
    [T0 + 99_999, 3],
  ])('t=%d -> %d', (t, want) => {
    expect(lastAtOrBefore([T0, T0 + 1000, T0 + 2000, T0 + 12_000], t)).toBe(want);
  });
});

describe('ReplayModel', () => {
  const m = new ReplayModel(data());
  const r = m.robots[0]!;

  it('blends between the samples around t, like the live map', () => {
    expect(m.poseAt(r, T0 + 500)).toEqual({ x: 10.5, y: 5, theta: 0 });
  });

  it('is not on the map before its first sample', () => {
    expect(m.poseAt(r, T0 - 1)).toBeNull();
    expect(m.statusAt(r, T0 - 1)).toBeNull();
  });

  it('holds its last pose across a gap instead of sliding through it', () => {
    expect(m.poseAt(r, T0 + 7000)).toEqual({ x: 12, y: 5, theta: 0 });
  });

  it.each([
    [T0 + 500, 'NAVIGATING', 'T-0001'],
    [T0 + 2000, 'FAULT', null],
    [T0 + 7001, 'OFFLINE', null], // no sample for over 5 s
    [T0 + 12_000, 'FAULT', null], // back
  ] as const)('status at %d: %s', (t, state, task) => {
    expect(m.statusAt(r, t)).toMatchObject({ state, taskId: task });
  });
});

describe('ReplayClock', () => {
  it('plays at speed, pauses, seeks within the window and stops at the end', () => {
    const c = new ReplayClock(T0, T0 + 60_000, T0 + 10_000);
    expect(c.time(5)).toBe(T0 + 10_000); // paused until played
    c.setSpeed(20, 0);
    c.play(1000);
    expect(c.time(2000)).toBe(T0 + 30_000); // 1 s of wall time at 20x
    c.pause(2000);
    expect(c.time(9999)).toBe(T0 + 30_000);
    c.seek(T0 - 5000, 3000);
    expect(c.time(3000)).toBe(T0); // clamped to the window
    c.play(3000);
    expect(c.time(10_000)).toBe(T0 + 60_000); // ran off the end: stops there
    expect(c.playing).toBe(false);
    c.play(11_000);
    expect(c.time(11_000)).toBe(T0); // play again from the start
  });
});
