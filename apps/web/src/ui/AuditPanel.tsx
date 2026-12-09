import { useState } from 'react';
import { isAuditLog } from '../contracts/validate';
import { usePolled } from '../fleet/usePolled';
import { cx } from './cx';

const REFRESH_MS = 5000;

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

/**
 * The audit trail from the events table: who did what, when. "Operator actions" hides what the
 * dispatcher, generator and robots did on their own.
 */
export function AuditPanel({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [scope, setScope] = useState<'operator' | 'all'>('operator');
  const [robotOnly, setRobotOnly] = useState(false);
  const robot = robotOnly && selectedId ? `&robot_id=${encodeURIComponent(selectedId)}` : '';
  const { data, loading, error } = usePolled(
    `/api/audit?limit=200&scope=${scope}${robot}`,
    isAuditLog,
    REFRESH_MS,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-xs">
        <div role="group" aria-label="Whose actions" className="flex gap-1">
          {(
            [
              ['operator', 'Operator actions'],
              ['all', 'Everything'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={scope === v}
              onClick={() => setScope(v)}
              className={cx(
                'cursor-pointer rounded px-2 py-0.5',
                scope === v ? 'bg-accent/15 text-text' : 'text-muted hover:text-text',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <label className={cx('flex items-center gap-1', !selectedId && 'text-muted opacity-60')}>
          <input
            type="checkbox"
            disabled={!selectedId}
            checked={robotOnly && !!selectedId}
            onChange={(e) => setRobotOnly(e.target.checked)}
          />
          Only {selectedId ?? 'the selected robot'}
        </label>
        {error && (
          <span role="alert" className="text-alarm">
            {error}
          </span>
        )}
        <span className="ml-auto text-muted">Updates every 5 s</span>
      </div>
      {data && data.entries.length === 0 ? (
        <p className="px-3 py-4 text-xs text-muted">Nothing recorded yet.</p>
      ) : (
        <ul
          className={cx(
            'min-h-0 flex-1 overflow-y-auto text-xs transition-opacity',
            loading && data && 'opacity-80',
          )}
        >
          {data?.entries.map((e, i) => (
            <li
              key={`${e.time}-${e.kind}-${e.ref ?? ''}-${i}`}
              className={cx(
                'flex gap-3 border-b border-border/40 px-3 py-0.5',
                e.robot_id && e.robot_id === selectedId && 'bg-accent/10',
              )}
            >
              <time
                className="w-16 shrink-0 font-mono text-muted"
                dateTime={new Date(e.time).toISOString()}
              >
                {clock(e.time)}
              </time>
              <span className="w-24 shrink-0 truncate" title={e.actor}>
                {e.actor || 'system'}
              </span>
              <span className="min-w-0 flex-1 truncate" title={e.summary}>
                {e.summary}
              </span>
              {e.robot_id && (
                <button
                  type="button"
                  onClick={() => onSelect(e.robot_id!)}
                  className="shrink-0 cursor-pointer font-mono text-muted hover:text-accent"
                  aria-label={`Select ${e.robot_id}`}
                >
                  {e.robot_id}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
