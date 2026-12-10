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

const snap = (robots: RobotView[]): SnapshotMessage => ({
  type: 'snapshot',
  site_id: 'atx1',
  server_time: 0,
  public: null,
  robots,
  demo: false,
  limits: [],
  alarms: [],
  incidents: [],
  dispatch: {
    auto_dispatch: true,
    workload: 1,
    tasks: [],
    commands: [],
    chargers: [],
    charge_queue: [],
  },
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
  it('knows when it is on the shared public demo', () => {
    const store = new FleetStore();
    store.apply(snapshot, 0);
    expect(store.publicDemo).toEqual({ reset_every_s: 1800 });
    store.apply(snap([]), 1);
    expect(store.publicDemo).toBeNull();
  });

  it('a snapshot replaces everything; deltas merge and append pose samples', () => {
    const store = new FleetStore();
    store.apply(snap([view('A', 1000)]), 0);
    store.apply(
      { type: 'robots', server_time: 0, robots: [view('A', 2000, 5), view('B', 2000)] },
      2050,
    );
    expect([...store.tracks.keys()].sort()).toEqual(['A', 'B']);
    expect(store.tracks.get('A')!.samples.map((s) => s.x)).toEqual([1, 5]);

    store.apply(snap([view('B', 3000)]), 0);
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
    store.apply(snap([view('A', 0)]), 10_000);
    expect(store.latency.count).toBe(0);
    // Inside the warm-up window: the page is still starting, so it isn't counted.
    store.apply({ type: 'robots', server_time: 0, robots: [view('A', 10_500)] }, 11_000);
    expect(store.latency.count).toBe(0);
    store.apply({ type: 'robots', server_time: 0, robots: [view('A', 12_960)] }, 13_000);
    expect(store.latency.percentile(50)).toBe(40);
    expect(store.renderTime(20_000)).toBe(20_000 - 40 - 1100);
  });
});

describe('alarm board', () => {
  it('snapshot and alarms messages replace the board and mark robots', () => {
    const store = new FleetStore();
    const fixture = snapshot;
    store.apply(fixture, 0);
    expect(store.demo).toBe(true);
    expect(store.limits.length).toBeGreaterThan(0);
    expect(store.alarms).toHaveLength(2);
    expect(store.robotAlarms.get('AMR-01')).toEqual({ severity: 'yellow', unacked: true });

    const v = store.version;
    store.apply({ type: 'alarms', server_time: 0, alarms: [], incidents: [] }, 1);
    expect(store.alarms).toHaveLength(0);
    expect(store.robotAlarms.size).toBe(0);
    expect(store.version).toBe(v + 1);
    expect(store.tracks.size).toBe(fixture.robots.length); // robots untouched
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

describe('dispatch state', () => {
  it('takes the whole dispatch state from snapshots and dispatch messages', () => {
    const store = new FleetStore();
    store.apply(snap([]), 0);
    expect(store.dispatch?.auto_dispatch).toBe(true);
    const v = store.version;
    const d = structuredClone(snapshotFixture.dispatch) as unknown as SnapshotMessage['dispatch'];
    d.auto_dispatch = false;
    store.apply({ type: 'dispatch', server_time: 1, dispatch: d }, 1);
    expect(store.dispatch?.auto_dispatch).toBe(false);
    expect(store.version).toBe(v + 1);
  });
});
