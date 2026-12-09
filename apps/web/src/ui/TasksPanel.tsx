import { useState } from 'react';
import type { DispatchState, Task } from '../contracts/ws';
import { assignTask, cancelTask, controlDispatch } from '../fleet/api';
import type { Track } from '../fleet/store';
import {
  candidates,
  isActive,
  isLate,
  isOpen,
  KIND_LABEL,
  STATUS_LABEL,
  taskRows,
  timing,
} from '../fleet/tasks';
import { cx } from './cx';
import { useActAs } from './useOperator';

interface Props {
  dispatch: DispatchState | null;
  tracks: Track[];
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const PRIORITY_STYLE = {
  P1: 'border-accent text-accent',
  P2: 'border-border text-text',
  P3: 'border-border/60 text-muted',
} as const;

/**
 * The task queue. Every action sends the task version the operator was looking at, so if the
 * dispatcher or another operator changed it in the meantime the server refuses instead of
 * overwriting. Refusals (dispatch rules, stale versions) show on the task's row.
 */
export function TasksPanel({ dispatch, tracks, now, selectedId, onSelect }: Props) {
  const { act, dialog } = useActAs();
  const [view, setView] = useState<'open' | 'finished'>('open');
  const [picking, setPicking] = useState<string | null>(null); // task id with the robot picker open
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [panelError, setPanelError] = useState<string | null>(null);

  if (!dispatch) {
    return <p className="px-3 py-4 text-xs text-muted">Waiting for the dispatcher…</p>;
  }
  const rows = taskRows(dispatch.tasks, view);
  const queued = dispatch.tasks.filter((t) => t.status === 'queued').length;
  const active = dispatch.tasks.filter(isActive).length;
  const finished = dispatch.tasks.filter((t) => !isOpen(t)).length;
  const docked = dispatch.chargers.filter((c) => c.robot_id).length;

  const setRowError = (id: string, msg: string | null) =>
    setErrors((e) => {
      const next = { ...e };
      if (msg) next[id] = msg;
      else delete next[id];
      return next;
    });

  const assign = (t: Task, robotId: string) =>
    act((operator) => {
      setPicking(null);
      void assignTask(t.id, { operator, version: t.version, robot_id: robotId }).then((err) =>
        setRowError(t.id, err),
      );
    });
  const cancel = (t: Task) =>
    act((operator) => {
      void cancelTask(t.id, { operator, version: t.version }).then((err) => setRowError(t.id, err));
    });
  const toggleAuto = () =>
    act((operator) => {
      void controlDispatch({ operator, auto_dispatch: !dispatch.auto_dispatch }).then(
        setPanelError,
      );
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-1.5 text-xs">
        <span className="text-muted">
          {queued} queued · {active} running · {finished} finished (10 min)
        </span>
        <span
          className="text-muted"
          title={dispatch.chargers.map((c) => `${c.id}: ${c.robot_id ?? 'free'}`).join('\n')}
        >
          Chargers {docked}/{dispatch.chargers.length} in use
          {dispatch.charge_queue.length > 0 && (
            <span className="text-text"> · waiting: {dispatch.charge_queue.join(', ')}</span>
          )}
        </span>
        {panelError && (
          <span role="alert" className="text-alarm">
            {panelError}
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <div role="group" aria-label="Which tasks" className="flex gap-1">
            {(['open', 'finished'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cx(
                  'cursor-pointer rounded px-2 py-0.5',
                  view === v ? 'bg-accent/15 text-text' : 'text-muted hover:text-text',
                )}
              >
                {v === 'open' ? 'Open' : 'Finished'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={toggleAuto}
            aria-pressed={dispatch.auto_dispatch}
            title={
              dispatch.auto_dispatch
                ? 'The dispatcher assigns queued tasks every 2 s. Pause to assign by hand.'
                : 'Paused: tasks wait for an operator. Charging stays automatic.'
            }
            className={cx(
              'cursor-pointer rounded border px-2 py-0.5',
              dispatch.auto_dispatch
                ? 'border-border hover:border-accent hover:text-accent'
                : 'border-accent bg-accent/15 text-accent',
            )}
          >
            {dispatch.auto_dispatch ? 'Auto-dispatch on · Pause' : 'Auto-dispatch paused · Resume'}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="px-3 py-4 text-xs text-muted">
          {view === 'open' ? 'No open tasks.' : 'Nothing finished in the last 10 minutes.'}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-panel text-left text-muted">
              <tr>
                <th className="px-3 py-1 font-normal">Task</th>
                <th className="px-1 py-1 font-normal">Kind</th>
                <th className="px-1 py-1 font-normal">Status</th>
                <th className="px-1 py-1 font-normal">Robot</th>
                <th className="px-1 py-1 font-normal">From → to</th>
                <th className="px-1 py-1 font-normal">Time</th>
                <th className="px-1 py-1 font-normal">Note</th>
                <th className="px-3 py-1 font-normal">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const late = isLate(t, now);
                const err = errors[t.id];
                const options = picking === t.id ? candidates(t, tracks, dispatch) : [];
                return (
                  <tr
                    key={t.id}
                    className={cx(
                      'border-t border-border/50',
                      t.robot_id && t.robot_id === selectedId && 'bg-accent/10',
                    )}
                  >
                    <td className="px-3 py-1 whitespace-nowrap">
                      <span
                        className={cx(
                          'mr-1.5 inline-block w-6 rounded border text-center text-[10px]',
                          PRIORITY_STYLE[t.priority],
                        )}
                        title={`Priority ${t.priority.slice(1)}`}
                      >
                        {t.priority}
                      </span>
                      <span className="font-mono">{t.id}</span>
                    </td>
                    <td className="px-1 py-1 whitespace-nowrap">{KIND_LABEL[t.kind]}</td>
                    <td className="px-1 py-1 whitespace-nowrap">
                      {STATUS_LABEL[t.status]}
                      {t.requeues > 0 && (
                        <span className="text-muted" title="Times it went back to the queue">
                          {' '}
                          ↺{t.requeues}
                        </span>
                      )}
                    </td>
                    <td className="px-1 py-1">
                      {t.robot_id ? (
                        <button
                          type="button"
                          onClick={() => onSelect(t.robot_id!)}
                          className="cursor-pointer font-mono hover:text-accent"
                          aria-label={`Select ${t.robot_id}`}
                        >
                          {t.robot_id}
                        </button>
                      ) : (
                        <span className="text-muted">–</span>
                      )}
                    </td>
                    <td className="px-1 py-1 whitespace-nowrap">
                      {t.pickup ? `${t.pickup.label} → ` : ''}
                      {t.dropoff.label}
                    </td>
                    <td
                      className={cx(
                        'px-1 py-1 whitespace-nowrap',
                        late ? 'text-warn' : 'text-muted',
                      )}
                    >
                      {late && (
                        <span aria-hidden title="Over twice the estimate">
                          ▲{' '}
                        </span>
                      )}
                      {timing(t, now)}
                    </td>
                    <td className="max-w-64 truncate px-1 py-1" title={err ?? t.reason ?? ''}>
                      {err ? (
                        <span role="alert" className="text-alarm">
                          {err}
                        </span>
                      ) : (
                        <span className="text-muted">{t.reason ?? ''}</span>
                      )}
                    </td>
                    <td className="px-3 py-1 text-right whitespace-nowrap">
                      {isOpen(t) && t.kind !== 'CHARGE' && picking !== t.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setRowError(t.id, null);
                            setPicking(t.id);
                          }}
                          className="mr-1 cursor-pointer rounded border border-border px-2 py-0.5 hover:border-accent hover:text-accent"
                        >
                          {t.status === 'queued' ? 'Assign…' : 'Reassign…'}
                        </button>
                      )}
                      {picking === t.id && (
                        <RobotPicker
                          task={t}
                          options={options}
                          onPick={(id) => assign(t, id)}
                          onClose={() => setPicking(null)}
                        />
                      )}
                      {isOpen(t) && (
                        <button
                          type="button"
                          onClick={() => cancel(t)}
                          aria-label={`Cancel ${t.id}`}
                          className="cursor-pointer rounded border border-border px-2 py-0.5 text-muted hover:border-alarm hover:text-alarm"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {dialog}
    </div>
  );
}

function RobotPicker({
  task,
  options,
  onPick,
  onClose,
}: {
  task: Task;
  options: ReturnType<typeof candidates>;
  onPick: (robotId: string) => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState(options[0]?.id ?? '');
  return (
    <form
      className="mr-1 inline-flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (choice) onPick(choice);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <select
        autoFocus
        aria-label={`Robot for ${task.id}`}
        value={choice}
        onChange={(e) => setChoice(e.target.value)}
        className="max-w-52 rounded border border-border bg-bg px-1 py-0.5"
      >
        {options.length === 0 && <option value="">No robots online</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={!choice}
        className="cursor-pointer rounded bg-accent px-2 py-0.5 font-medium text-bg disabled:opacity-50"
      >
        Assign
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close robot picker"
        className="cursor-pointer rounded px-1 text-muted hover:text-text"
      >
        ✕
      </button>
    </form>
  );
}
