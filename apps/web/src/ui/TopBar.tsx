import type { Row } from '../fleet/rows';
import { STATE_ORDER, STATE_STYLE } from '../fleet/states';
import type { Connection } from '../fleet/useFleet';
import { SITE } from '../site';
import { cx } from './cx';

interface Props {
  rows: Row[];
  connection: Connection;
  latencyP50: number;
  latencyP95: number;
}

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
};

export function TopBar({ rows, connection, latencyP50, latencyP95 }: Props) {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.state, (counts.get(r.state) ?? 0) + 1);

  return (
    <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border bg-panel px-4 py-2">
      <div>
        <h1 className="text-sm font-semibold">Robot Fleet Command Center</h1>
        <p className="text-xs text-muted">{SITE.name}</p>
      </div>

      <ul aria-label="Robots by state" className="flex flex-wrap gap-1.5 text-xs">
        {STATE_ORDER.filter((s) => counts.get(s)).map((s) => (
          <li
            key={s}
            className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5"
          >
            <span aria-hidden style={{ color: STATE_STYLE[s].color }}>
              {STATE_STYLE[s].glyph}
            </span>
            {STATE_STYLE[s].label}
            <span className="font-mono font-semibold">{counts.get(s)}</span>
          </li>
        ))}
      </ul>

      <div className="ml-auto flex items-center gap-4 text-xs">
        {Number.isFinite(latencyP50) && (
          <span
            className="font-mono text-muted"
            title="Robot publish → browser receive, over the last 300 messages"
          >
            latency p50 {latencyP50.toFixed(0)} ms · p95 {latencyP95.toFixed(0)} ms
          </span>
        )}
        <span role="status" className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={cx(
              'size-2 rounded-full',
              connection === 'live' ? 'bg-ok' : 'animate-pulse bg-warn',
            )}
          />
          {CONNECTION_TEXT[connection]}
        </span>
      </div>
    </header>
  );
}
