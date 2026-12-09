import { useState } from 'react';
import type { CommandRequest } from '../contracts/command-request';
import type { CommandRecord, RobotView } from '../contracts/ws';
import { ago } from '../fleet/alarms';
import { sendCommand } from '../fleet/api';
import { COMMAND_LABEL } from '../fleet/tasks';
import { cx } from './cx';
import { useActAs } from './useOperator';

const STATUS_STYLE: Record<CommandRecord['status'], string> = {
  issued: 'text-muted',
  delivered: 'text-muted',
  accepted: 'text-ok',
  rejected: 'text-alarm',
  timed_out: 'text-warn',
};

const btn =
  'cursor-pointer rounded border border-border px-2 py-0.5 hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40';

/**
 * Operator commands for one robot, and what became of the latest ones. A command is "accepted"
 * only when the robot itself says so; the server times it out after 10 s otherwise.
 */
export function RobotCommands({
  view,
  commands,
  now,
}: {
  view: RobotView;
  /** Recent commands, newest first (all robots). */
  commands: CommandRecord[];
  now: number;
}) {
  const { act, dialog } = useActAs();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const t = view.telemetry;
  const id = t.robot_id;
  const offline = !view.online;
  const mine = commands.filter((c) => c.robot_id === id).slice(0, 4);

  const send = (command: CommandRequest['command'], confirm?: string) =>
    act((operator) => {
      void sendCommand(id, { operator, command, ...(confirm ? { confirm } : {}) }).then((err) => {
        setError(err);
        if (!err) {
          setConfirming(false);
          setTyped('');
        }
      });
    });

  return (
    <div className="mb-3 text-xs" aria-label="Commands" role="group">
      <div className="flex flex-wrap gap-1">
        {t.state === 'PAUSED' ? (
          <button type="button" disabled={offline} onClick={() => send('RESUME')} className={btn}>
            Resume
          </button>
        ) : (
          <button
            type="button"
            disabled={offline || t.state === 'ESTOP'}
            onClick={() => send('PAUSE')}
            className={btn}
          >
            Pause
          </button>
        )}
        <button
          type="button"
          disabled={offline || t.state === 'ESTOP'}
          onClick={() => send('RETURN_TO_DOCK')}
          className={btn}
          title="Drops its task and sends it to the nearest free charger"
        >
          Return to dock
        </button>
        <button
          type="button"
          disabled={offline || !t.task_id}
          onClick={() => send('CANCEL_TASK')}
          className={btn}
        >
          Cancel task
        </button>
        {t.state === 'ESTOP' ? (
          <button
            type="button"
            disabled={offline}
            onClick={() => setConfirming((c) => !c)}
            className={btn}
          >
            Clear e-stop…
          </button>
        ) : (
          <button
            type="button"
            disabled={offline}
            onClick={() => send('ESTOP')}
            className="ml-auto cursor-pointer rounded border border-alarm px-2 py-0.5 font-semibold text-alarm hover:bg-alarm/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            ⛔ E-stop
          </button>
        )}
      </div>
      {offline && <p className="mt-1 text-muted">Offline: commands can't reach it.</p>}
      {confirming && t.state === 'ESTOP' && (
        <form
          className="mt-2 flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === id) send('CLEAR_ESTOP', typed);
          }}
        >
          <label className="flex items-center gap-1">
            <span className="text-muted">Check the area is clear, then type {id}:</span>
            <input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value.toUpperCase())}
              className="w-20 rounded border border-border bg-bg px-1 py-0.5 font-mono"
              aria-label={`Type ${id} to confirm`}
            />
          </label>
          <button type="submit" disabled={typed !== id} className={btn}>
            Clear
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-1 text-alarm">
          {error}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="mt-2 space-y-0.5" aria-label="Recent commands">
          {mine.map((c) => (
            <li key={c.id} className="flex gap-2">
              <span className="w-24 shrink-0">{COMMAND_LABEL[c.kind]}</span>
              <span className={cx('w-16 shrink-0', STATUS_STYLE[c.status])}>
                {c.status.replace('_', ' ')}
              </span>
              <span className="min-w-0 flex-1 truncate text-muted" title={c.reason ?? ''}>
                {c.operator}
                {c.reason ? ` · ${c.reason}` : ''}
              </span>
              <span className="shrink-0 text-muted">{ago(now - c.issued_at)} ago</span>
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </div>
  );
}
