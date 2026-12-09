import { describe, expect, it } from 'vitest';
import taskFixture from '../../../../contracts/fixtures/task.json';
import snapshotFixture from '../../../../contracts/fixtures/ws.snapshot.json';
import type { DispatchState, RobotView, SnapshotMessage, Task } from '../contracts/ws';
import type { Track } from './store';
import { candidates, isLate, taskRows, timing } from './tasks';

const base = taskFixture as unknown as Task;
const task = (over: Partial<Task>): Task => ({ ...base, ...over });
const robot = (snapshotFixture as unknown as SnapshotMessage).robots[0]!;
const track = (
  id: string,
  model: 'AMR' | 'HUM',
  state: string,
  soc: number,
  online = true,
): Track => ({
  view: {
    ...robot,
    online,
    telemetry: {
      ...robot.telemetry,
      robot_id: id,
      model,
      state: state as RobotView['telemetry']['state'],
      battery: { ...robot.telemetry.battery, soc },
    },
  },
  samples: [],
});
const dispatch = (tasks: Task[]): DispatchState => ({
  auto_dispatch: true,
  workload: 1,
  tasks,
  commands: [],
  chargers: [],
  charge_queue: [],
});

describe('taskRows', () => {
  it('lists the queue in dispatch order, then running tasks', () => {
    const rows = taskRows(
      [
        task({ id: 'T-0001', status: 'in_progress', assigned_at: 5 }),
        task({ id: 'T-0002', status: 'queued', priority: 'P3', created_at: 1 }),
        task({ id: 'T-0003', status: 'queued', priority: 'P1', created_at: 9 }),
        task({ id: 'T-0004', status: 'queued', priority: 'P3', created_at: 5, requeues: 1 }),
        task({ id: 'T-0005', status: 'done', finished_at: 9 }),
        task({ id: 'T-0006', status: 'assigned', assigned_at: 2 }),
        task({ id: 'T-0007', kind: 'CHARGE', status: 'in_progress', assigned_at: 1 }),
      ],
      'open',
    );
    // Charges come last among running tasks: long by nature, they'd crowd out the work.
    const want = ['T-0003', 'T-0004', 'T-0002', 'T-0006', 'T-0001', 'T-0007'];
    expect(rows.map((t) => t.id)).toEqual(want);
  });

  it('lists finished tasks newest first', () => {
    const rows = taskRows(
      [
        task({ id: 'T-0001', status: 'done', finished_at: 1 }),
        task({ id: 'T-0002', status: 'queued' }),
        task({ id: 'T-0003', status: 'cancelled', finished_at: 3 }),
      ],
      'finished',
    );
    expect(rows.map((t) => t.id)).toEqual(['T-0003', 'T-0001']);
  });
});

describe('candidates', () => {
  it('offers online robots of the right model, free ones first, then by battery', () => {
    const t = task({ kind: 'MOVE_TOTE', status: 'queued', robot_id: null });
    const busy = task({ id: 'T-0009', status: 'in_progress', robot_id: 'AMR-02' });
    const tracks = [
      track('AMR-01', 'AMR', 'IDLE', 50),
      track('AMR-02', 'AMR', 'NAVIGATING', 95),
      track('AMR-03', 'AMR', 'IDLE', 80),
      track('AMR-04', 'AMR', 'IDLE', 99, false),
      track('HUM-01', 'HUM', 'IDLE', 99),
    ];
    const got = candidates(t, tracks, dispatch([busy]));
    expect(got.map((c) => c.id)).toEqual(['AMR-03', 'AMR-01', 'AMR-02']);
    expect(got[2]!.label).toContain('busy with T-0009');
  });

  it('leaves out the robot that already has the task, and offers none for charge tasks', () => {
    const tracks = [track('AMR-01', 'AMR', 'IDLE', 50), track('AMR-03', 'AMR', 'IDLE', 80)];
    const running = task({ kind: 'MOVE_TOTE', status: 'in_progress', robot_id: 'AMR-01' });
    expect(candidates(running, tracks, dispatch([running])).map((c) => c.id)).toEqual(['AMR-03']);
    expect(candidates(task({ kind: 'CHARGE' }), tracks, dispatch([]))).toEqual([]);
  });
});

describe('timing', () => {
  const now = 1_000_000;
  it.each([
    [{ status: 'queued', created_at: now - 80_000 }, 'waiting 1m 20s'],
    [{ status: 'in_progress', assigned_at: now - 45_000, estimate_s: 77 }, '45 s of ~1m 17s'],
    [{ status: 'done', assigned_at: now - 120_000, finished_at: now - 60_000 }, 'took 1 min'],
  ] as const)('%o -> %s', (over, want) => {
    expect(timing(task(over as Partial<Task>), now)).toBe(want);
  });

  it('flags tasks running past twice their estimate', () => {
    expect(
      isLate(task({ status: 'in_progress', assigned_at: now - 161_000, estimate_s: 80 }), now),
    ).toBe(true);
    expect(
      isLate(task({ status: 'in_progress', assigned_at: now - 159_000, estimate_s: 80 }), now),
    ).toBe(false);
  });

  it('never flags a charge as late: its estimate is only the drive to the dock', () => {
    const charging = task({
      kind: 'CHARGE',
      status: 'in_progress',
      assigned_at: now - 2_000_000,
      estimate_s: 40,
    });
    expect(isLate(charging, now)).toBe(false);
    expect(timing(charging, now)).toBe('33m 20s');
  });
});
