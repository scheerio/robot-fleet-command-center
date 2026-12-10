import { useReducer, useRef } from 'react';
import type { ReplayMarker } from '../contracts/replay';
import { RULE_LABEL, SEVERITY_STYLE } from '../fleet/alarms';
import { REPLAY_SPEEDS, type ReplaySpeed } from '../fleet/replay';
import { STATE_STYLE } from '../fleet/states';
import type { ReplayPlayer, ReplayRequest, ReplayState } from '../fleet/useReplay';
import { cx } from './cx';

/** Markers jump to a little before the event, so you see what led up to it. */
const LEAD_IN_MS = 5000;

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

const MARKER_STYLE: Record<ReplayMarker['kind'], { glyph: string; color: string; name: string }> = {
  alarm: { glyph: '▲', color: SEVERITY_STYLE.yellow.color, name: 'Alarm' },
  fault: { glyph: '✶', color: '#a371f7', name: 'Injected fault' },
  operator: { glyph: '●', color: '#8b98a8', name: 'Operator action' },
};

function markerLook(m: ReplayMarker) {
  if (m.kind === 'alarm' && m.severity) {
    const s = SEVERITY_STYLE[m.severity];
    return { glyph: s.glyph, color: s.color, name: `${s.label} alarm` };
  }
  return MARKER_STYLE[m.kind];
}

function markerText(m: ReplayMarker): string {
  const rule =
    m.rule && m.rule in RULE_LABEL ? `${RULE_LABEL[m.rule as keyof typeof RULE_LABEL]}, ` : '';
  return `${markerLook(m).name} at ${clock(m.time)}: ${rule}${m.label}`;
}

/**
 * Replay controls over the map: play/pause, speed, a scrubber with event markers (click one to
 * jump to just before it), and the way back to live. Unmistakably not live: a badge, an accent
 * border and the replay time in large type.
 */
export function ReplayBar({
  state,
  now,
  onClose,
}: {
  state: ReplayState;
  now: number;
  onClose: () => void;
}) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const rangeRef = useRef<HTMLInputElement>(null);
  if (state.status === 'off') return null;

  const shell = (children: React.ReactNode) => (
    <div
      role="region"
      aria-label="Replay"
      className="mx-3 mt-3 shrink-0 rounded-lg border-2 border-accent bg-panel px-3 py-2 text-xs"
    >
      {children}
    </div>
  );
  const exit = (
    <button
      type="button"
      onClick={onClose}
      className="cursor-pointer rounded bg-accent px-2.5 py-1 font-semibold text-bg hover:brightness-110"
    >
      Back to live
    </button>
  );

  if (state.status === 'loading') {
    return shell(
      <div className="flex items-center gap-3">
        <Badge />
        <span className="text-muted">
          Loading {clock(state.request.from)}–{clock(state.request.to)}…
        </span>
        <span className="ml-auto">{exit}</span>
      </div>,
    );
  }
  if (state.status === 'error') {
    return shell(
      <div className="flex items-center gap-3">
        <Badge />
        <span role="alert" className="text-alarm">
          Replay unavailable: {state.message}
        </span>
        <span className="ml-auto">{exit}</span>
      </div>,
    );
  }

  const { model, clock: c } = state.player;
  const t = c.time(now);
  const onFloor = model.robots.filter((r) => model.statusAt(r, t)).length;
  const span = model.to - model.from;
  const act = (fn: (wall: number) => void) => {
    fn(Date.now());
    rerender();
  };
  const toggle = () => act((w) => (c.playing ? c.pause(w) : c.play(w)));

  return shell(
    <>
      <div className="flex items-center gap-3">
        <Badge />
        <span className="font-mono text-lg leading-none font-semibold" aria-live="off">
          {clock(t)}
        </span>
        <button
          type="button"
          onClick={toggle}
          aria-label={c.playing ? 'Pause replay' : 'Play replay'}
          className="w-20 cursor-pointer rounded border border-border px-2 py-1 whitespace-nowrap hover:border-accent hover:text-accent"
        >
          {c.playing ? '❚❚ Pause' : '▶ Play'}
        </button>
        <div role="group" aria-label="Replay speed" className="flex gap-0.5">
          {REPLAY_SPEEDS.map((s: ReplaySpeed) => (
            <button
              key={s}
              type="button"
              aria-pressed={c.speed === s}
              onClick={() => act((w) => c.setSpeed(s, w))}
              className={cx(
                'cursor-pointer rounded px-1.5 py-0.5',
                c.speed === s ? 'bg-accent/15 text-text' : 'text-muted hover:text-text',
              )}
            >
              {s}×
            </button>
          ))}
        </div>
        <span className="text-muted">
          {clock(model.from)}–{clock(model.to)} · map only, panels stay live
        </span>
        {onFloor === 0 && <span className="text-warn">No robots recorded yet</span>}
        <span className="ml-auto">{exit}</span>
      </div>

      <div className="relative mt-2 pt-4">
        {/* Event markers above the scrubber, each a button that jumps to just before it. */}
        <div className="absolute inset-x-0 top-0 h-4" aria-label="Events" role="list">
          {model.markers.map((m, i) => {
            const look = markerLook(m);
            const left = ((m.time - model.from) / span) * 100;
            return (
              <button
                key={`${m.time}-${i}`}
                type="button"
                role="listitem"
                title={markerText(m)}
                aria-label={`Jump to ${markerText(m)}`}
                onClick={() => {
                  act((w) => c.seek(m.time - LEAD_IN_MS, w));
                  rangeRef.current?.focus();
                }}
                className="absolute -translate-x-1/2 cursor-pointer text-[11px] leading-4 hover:scale-150"
                style={{ left: `${left}%`, color: look.color }}
              >
                {look.glyph}
              </button>
            );
          })}
        </div>
        <input
          ref={rangeRef}
          type="range"
          min={model.from}
          max={model.to}
          step={1000}
          value={Math.round(t)}
          onChange={(e) => act((w) => c.seek(Number(e.target.value), w))}
          onKeyDown={(e) => {
            if (e.key === ' ') {
              e.preventDefault();
              toggle();
            }
          }}
          aria-label="Replay time"
          aria-valuetext={clock(t)}
          className="w-full cursor-pointer accent-[#4fc3f7]"
        />
      </div>
    </>,
  );
}

function Badge() {
  return (
    <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-bg uppercase">
      Replay
    </span>
  );
}

/** "Replay ▾" in the top bar: the last few minutes of the whole floor. */
export function ReplayMenu({ onOpen }: { onOpen: (req: ReplayRequest) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="relative text-xs">
      <summary className="cursor-pointer list-none rounded border border-border px-2 py-1 text-muted hover:text-text">
        Replay ▾
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-44 rounded-lg border border-border bg-panel p-1 shadow-xl">
        {[5, 10, 30].map((min) => (
          <button
            key={min}
            type="button"
            onClick={() => {
              const to = Date.now();
              onOpen({ from: to - min * 60_000, to, autoplay: false });
              if (ref.current) ref.current.open = false;
            }}
            className="block w-full cursor-pointer rounded px-2 py-1 text-left hover:bg-white/10"
          >
            Last {min} minutes
          </button>
        ))}
      </div>
    </details>
  );
}

/** The selected robot as it was at the replay time (the live panel below stays live). */
export function ReplayRobotSummary({
  player,
  robotId,
  now,
}: {
  player: ReplayPlayer;
  robotId: string;
  now: number;
}) {
  const r = player.model.robots.find((x) => x.id === robotId);
  const t = player.clock.time(now);
  const status = r ? player.model.statusAt(r, t) : null;
  const pose = r ? player.model.poseAt(r, t) : null;
  const style = status ? STATE_STYLE[status.state] : null;
  return (
    <section
      aria-label={`${robotId} at ${clock(t)} (replay)`}
      className="border-b-2 border-accent bg-accent/5 px-3 py-2 text-xs"
    >
      <div className="mb-1 flex items-center gap-2">
        <Badge />
        <span className="font-mono font-semibold">{robotId}</span>
        <span className="text-muted">at {clock(t)}</span>
      </div>
      {!status || !pose || !style ? (
        <p className="text-muted">Not on the floor at this time.</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="text-muted">State</dt>
          <dd style={{ color: style.color }}>
            <span aria-hidden>{style.glyph} </span>
            {style.label}
          </dd>
          <dt className="text-muted">Task</dt>
          <dd className="font-mono">{status.taskId ?? 'none'}</dd>
          <dt className="text-muted">Battery</dt>
          <dd className="font-mono">{status.soc.toFixed(1)} %</dd>
          <dt className="text-muted">Position</dt>
          <dd className="font-mono">
            {pose.x.toFixed(1)}, {pose.y.toFixed(1)} m
          </dd>
        </dl>
      )}
    </section>
  );
}
