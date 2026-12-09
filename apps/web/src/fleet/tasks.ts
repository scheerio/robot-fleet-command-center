import type { CommandRecord, DispatchState, Task, TaskKind, TaskStatus } from '../contracts/ws';
import type { Track } from './store';

export const KIND_LABEL: Record<TaskKind, string> = {
  MOVE_TOTE: 'Move tote',
  PICK: 'Pick',
  CHARGE: 'Charge',
};

export const STATUS_LABEL: Record<TaskStatus, string> = {
  queued: 'Queued',
  assigned: 'Assigned',
  in_progress: 'In progress',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const COMMAND_LABEL: Record<CommandRecord['kind'], string> = {
  ASSIGN_TASK: 'Assign task',
  PAUSE: 'Pause',
  RESUME: 'Resume',
  RETURN_TO_DOCK: 'Return to dock',
  CANCEL_TASK: 'Cancel task',
  ESTOP: 'E-stop',
  CLEAR_ESTOP: 'Clear e-stop',
};

/** Which robot model can do each kind of task (mirrors contracts/robot-models.json). */
export const MODEL_FOR: Record<Exclude<TaskKind, 'CHARGE'>, 'AMR' | 'HUM'> = {
  MOVE_TOTE: 'AMR',
  PICK: 'HUM',
};

const PRIORITY_RANK = { P1: 0, P2: 1, P3: 2 } as const;
const ACTIVE: TaskStatus[] = ['assigned', 'in_progress'];

export const isOpen = (t: Task) => t.status === 'queued' || ACTIVE.includes(t.status);
export const isActive = (t: Task) => ACTIVE.includes(t.status);

/**
 * Tasks in the order an operator works through them. Open: the queue first, in the order the
 * dispatcher takes it (priority, then tasks that were sent back, then oldest), then running
 * work, longest-running first, then charges (long by nature, so they'd crowd out the work).
 * Finished: newest first.
 */
export function taskRows(tasks: Task[], view: 'open' | 'finished'): Task[] {
  if (view === 'finished') {
    return tasks
      .filter((t) => !isOpen(t))
      .sort((a, b) => (b.finished_at ?? 0) - (a.finished_at ?? 0));
  }
  const queued = tasks
    .filter((t) => t.status === 'queued')
    .sort(
      (a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        Number(b.requeues > 0) - Number(a.requeues > 0) ||
        a.created_at - b.created_at,
    );
  const active = tasks
    .filter(isActive)
    .sort(
      (a, b) =>
        Number(a.kind === 'CHARGE') - Number(b.kind === 'CHARGE') ||
        (a.assigned_at ?? 0) - (b.assigned_at ?? 0),
    );
  return [...queued, ...active];
}

export interface Candidate {
  id: string;
  /** e.g. "idle · 82 %" or "busy with T-0041 · 64 %" */
  label: string;
  free: boolean;
}

/**
 * Robots an operator might assign a task to: online and of the right model, free ones first,
 * then by battery. The server still checks every dispatch rule and explains a refusal.
 */
export function candidates(task: Task, tracks: readonly Track[], d: DispatchState): Candidate[] {
  if (task.kind === 'CHARGE') return [];
  const model = MODEL_FOR[task.kind];
  const busy = new Map(d.tasks.filter(isActive).map((t) => [t.robot_id, t.id]));
  return tracks
    .map((tr) => tr.view)
    .filter((v) => v.online && v.telemetry.model === model)
    .filter((v) => v.telemetry.robot_id !== task.robot_id)
    .map((v) => {
      const id = v.telemetry.robot_id;
      const soc = v.telemetry.battery.soc;
      const has = busy.get(id);
      const state = v.telemetry.state.toLowerCase().replace('_', ' ');
      return {
        id,
        soc,
        free: !has && v.telemetry.state === 'IDLE',
        label: `${id} · ${has ? `busy with ${has}` : state} · ${soc.toFixed(0)} %`,
      };
    })
    .sort((a, b) => Number(b.free) - Number(a.free) || b.soc - a.soc)
    .map(({ id, label, free }) => ({ id, label, free }));
}

export function duration(s: number): string {
  const r = Math.max(0, Math.round(s));
  if (r < 60) return `${r} s`;
  const m = Math.floor(r / 60);
  return r % 60 ? `${m}m ${r % 60}s` : `${m} min`;
}

/** What the time column says: how long it has waited, run, or took. */
export function timing(t: Task, now: number): string {
  const since = (ms: number | null) => duration((now - (ms ?? now)) / 1000);
  switch (t.status) {
    case 'queued':
      return `waiting ${since(t.created_at)}`;
    case 'assigned':
    case 'in_progress':
      // A charge's estimate is only the drive to the dock; how long it charges depends on
      // the battery, so there's nothing to compare against.
      if (t.kind === 'CHARGE') return since(t.assigned_at);
      return t.estimate_s
        ? `${since(t.assigned_at)} of ~${duration(t.estimate_s)}`
        : since(t.assigned_at);
    default:
      return t.assigned_at && t.finished_at
        ? `took ${duration((t.finished_at - t.assigned_at) / 1000)}`
        : '–';
  }
}

/**
 * Running more than twice its estimate: the TASK_LATE alarm's threshold, shown in the table.
 * Never for charges, as on the server: their estimate doesn't include the charging.
 */
export function isLate(t: Task, now: number): boolean {
  return (
    t.kind !== 'CHARGE' &&
    isActive(t) &&
    !!t.estimate_s &&
    !!t.assigned_at &&
    now - t.assigned_at > 2 * t.estimate_s * 1000
  );
}
