import type { Alarm } from '../contracts/ws';
import { SEVERITY_STYLE, summarize } from '../fleet/alarms';
import type { Row } from '../fleet/rows';
import { STATE_ORDER, STATE_STYLE } from '../fleet/states';
import type { Connection } from '../fleet/useFleet';
import { SITE } from '../site';
import { cx } from './cx';
import type { ReplayRequest } from '../fleet/useReplay';
import { DemoControls } from './DemoControls';
import { ReplayMenu } from './ReplayBar';

interface Props {
  rows: Row[];
  connection: Connection;
  latencyP50: number;
  latencyP95: number;
  alarms: Alarm[];
  demo: boolean;
  selectedId: string | null;
  onReplay: (req: ReplayRequest) => void;
  onAbout: () => void;
}

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
};

export function TopBar(props: Props) {
  const { rows, connection, latencyP50, latencyP95, alarms, demo, selectedId, onReplay, onAbout } =
    props;
  const sum = summarize(alarms);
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

      <p aria-label="Active alarms" className="flex items-center gap-3 text-xs">
        {(['red', 'yellow'] as const).map((sev) => (
          <span
            key={sev}
            className={cx('flex items-center gap-1', !sum[sev] && 'opacity-40')}
            style={sum[sev] ? { color: SEVERITY_STYLE[sev].color } : undefined}
          >
            <span aria-hidden>{SEVERITY_STYLE[sev].glyph}</span>
            <span className="font-mono font-semibold">{sum[sev]}</span>
            {SEVERITY_STYLE[sev].label.toLowerCase()}
          </span>
        ))}
      </p>

      <div className="ml-auto flex items-center gap-4 text-xs">
        <div data-tour="replay">
          <ReplayMenu onOpen={onReplay} />
        </div>
        {demo && (
          <div data-tour="demo">
            <DemoControls selectedId={selectedId} />
          </div>
        )}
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
        <button
          type="button"
          onClick={onAbout}
          aria-label="How it works: architecture and tools"
          className="cursor-pointer rounded-full border border-accent/60 px-2.5 py-0.5 text-text hover:bg-accent/15"
        >
          <span aria-hidden>ⓘ </span>How it works
        </button>
      </div>
    </header>
  );
}
