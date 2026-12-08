import { describe, expect, it } from 'vitest';
import snapshotFixture from '../../../../contracts/fixtures/ws.snapshot.json';
import type { RobotView, SnapshotMessage } from '../contracts/ws';
import { parseServerMessage } from '../contracts/validate';
import { FleetStore } from './store';
import { RollingStats } from './stats';

const snapshot = snapshotFixture as unknown as SnapshotMessage;
const base = snapshot.robots[0]!;
const view = (id: string, t: number, x = 1): RobotView => ({
  ...base,
  telemetry: { ...base.telemetry, robot_id: id, t, pose: { x, y: 2, theta: 0 } },
});

describe('contract validation', () => {
  it('accepts the shared snapshot fixture', () => {
    expect(parseServerMessage(JSON.stringify(snapshotFixture))).not.toBeNull();
  });

  it('rejects messages that break the contract', () => {
    const broken = structuredClone(snapshotFixture) as Record<string, unknown>;
    (broken.robots as Array<Record<string, unknown>>)[0]!.online = 'yes';
    expect(parseServerMessage(JSON.stringify(broken))).toBeNull();
    expect(parseServerMessage('{"type":"mystery"}')).toBeNull();
    expect(parseServerMessage('not json')).toBeNull();
  });
});

describe('FleetStore', () => {
  it('a snapshot replaces everything; deltas merge and append pose samples', () => {
    const store = new FleetStore();
    store.apply(
      { type: 'snapshot', site_id: 'atx1', server_time: 0, robots: [view('A', 1000)] },
      0,
    );
    store.apply(
      { type: 'robots', server_time: 0, robots: [view('A', 2000, 5), view('B', 2000)] },
      2050,
    );
    expect([...store.tracks.keys()].sort()).toEqual(['A', 'B']);
    expect(store.tracks.get('A')!.samples.map((s) => s.x)).toEqual([1, 5]);

    store.apply(
      { type: 'snapshot', site_id: 'atx1', server_time: 0, robots: [view('B', 3000)] },
      0,
    );
    expect([...store.tracks.keys()]).toEqual(['B']); // reconnect: A is gone
  });

  it('ignores repeated or older samples for interpolation', () => {
    const store = new FleetStore();
    store.apply({ type: 'robots', server_time: 0, robots: [view('A', 2000)] }, 2010);
    store.apply({ type: 'robots', server_time: 0, robots: [view('A', 2000)] }, 2020);
    store.apply({ type: 'robots', server_time: 0, robots: [view('A', 1000)] }, 2030);
    expect(store.tracks.get('A')!.samples).toHaveLength(1);
  });

  it('measures latency only from live deltas, after a warm-up', () => {
    const store = new FleetStore();
    const snap = { type: 'snapshot', site_id: 'atx1', server_time: 0, robots: [view('A', 0)] };
    store.apply(snap as SnapshotMessage, 10_000);
    expect(store.latency.count).toBe(0);
    // Inside the warm-up window: the page is still starting, so it isn't counted.
    store.apply({ type: 'robots', server_time: 0, robots: [view('A', 10_500)] }, 11_000);
    expect(store.latency.count).toBe(0);
    store.apply({ type: 'robots', server_time: 0, robots: [view('A', 12_960)] }, 13_000);
    expect(store.latency.percentile(50)).toBe(40);
    expect(store.renderTime(20_000)).toBe(20_000 - 40 - 1100);
  });
});

describe('RollingStats', () => {
  it('nearest-rank percentiles over a sliding window', () => {
    const r = new RollingStats(100);
    for (let i = 1; i <= 100; i++) r.add(i);
    expect(r.percentile(50)).toBe(51);
    expect(r.percentile(95)).toBe(96);
    r.add(1000); // pushes 1 out
    expect(r.percentile(100)).toBe(1000);
    expect(new RollingStats().percentile(50)).toBeNaN();
  });
});
