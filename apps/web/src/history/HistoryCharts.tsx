import { useEffect, useRef, useState } from 'react';
import type { RobotHistory } from '../contracts/history';
import { isRobotHistory } from '../contracts/validate';
import type { Limit } from '../contracts/ws';
import { SEVERITY_STYLE } from '../fleet/alarms';
import { usePolled } from '../fleet/usePolled';
import { cx } from '../ui/cx';
import {
  CHANNELS,
  clock,
  nearestIndex,
  niceTicks,
  segments,
  thresholds,
  timeTicks,
  yDomain,
  type ChannelSpec,
} from './chart';

const RANGES = [
  { minutes: 15, label: '15 min' },
  { minutes: 60, label: '1 h' },
  { minutes: 360, label: '6 h' },
  { minutes: 1440, label: '24 h' },
];
const REFRESH_MS = 15_000;

// Chart tokens. Series: categorical slot 1 (dark) from the data-viz palette; grid one step off
// the panel surface; limits use the reserved alarm colors, each also labelled and dashed
// differently, because yellow and red are hard to tell apart with red-green color blindness.
const SERIES = '#338ced';
const GRID = '#1f2a37';
const SURFACE = '#111821';
const TEXT_MUTED = '#8b98a8';
const LIMIT_DASH = { yellow: '5 3', red: '2 2' } as const;

const PLOT_H = 52;
const AXIS_H = 18;
const GUTTER = 36; // y-tick labels
const PAD_R = 6;

interface Props {
  robotId: string;
  limits: Limit[];
}

/**
 * The selected robot's recent history: one small chart per channel (avg line, min-max band,
 * yellow/red limit lines), sharing one time axis and one crosshair. Hover, or focus the
 * charts and use the arrow keys, to read every channel at the same moment.
 */
export function HistoryCharts({ robotId, limits }: Props) {
  const [minutes, setMinutes] = useState(60);
  const [asTable, setAsTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = useWidth(wrapRef);
  const url = `/api/robots/${encodeURIComponent(robotId)}/history?minutes=${minutes}`;
  const { data, loading, error } = usePolled(url, isRobotHistory, REFRESH_MS);

  // The data on screen may still be the previous robot's or range's while the new one loads.
  const current = data && data.robot_id === robotId ? data : null;
  const shown = current ?? data;
  const stale = loading || shown !== current;
  const plotW = Math.max(0, width - GUTTER - PAD_R);
  const idx = hover !== null && shown && hover < shown.t.length ? hover : null;

  const xOf = (h: RobotHistory, ms: number) => GUTTER + ((ms - h.from) / (h.to - h.from)) * plotW;
  const onPointer = (clientX: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!shown || !rect || plotW <= 0) return;
    const ms = shown.from + ((clientX - rect.left - GUTTER) / plotW) * (shown.to - shown.from);
    setHover(nearestIndex(shown.t, ms));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!shown?.t.length) return;
    const last = shown.t.length - 1;
    const step = e.shiftKey ? 10 : 1;
    const next =
      e.key === 'ArrowLeft'
        ? Math.max(0, (idx ?? last + 1) - step)
        : e.key === 'ArrowRight'
          ? Math.min(last, (idx ?? -1) + step)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : undefined;
    if (e.key === 'Escape') setHover(null);
    if (next === undefined) return;
    e.preventDefault();
    setHover(next);
  };

  return (
    <section aria-labelledby="history-heading" className="text-xs">
      {/* One control row above everything it scopes. */}
      <div className="mb-2 flex items-center gap-2">
        <h3 id="history-heading" className="sr-only">
          History
        </h3>
        <div role="group" aria-label="Time range" className="flex rounded border border-border">
          {RANGES.map((r) => (
            <button
              key={r.minutes}
              type="button"
              aria-pressed={minutes === r.minutes}
              onClick={() => {
                setMinutes(r.minutes);
                setHover(null);
              }}
              className={cx(
                'cursor-pointer px-2 py-0.5 first:rounded-l last:rounded-r',
                minutes === r.minutes ? 'bg-accent/15 text-text' : 'text-muted hover:text-text',
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className="text-muted" aria-live="polite">
          {idx !== null && shown ? `at ${clock(shown.t[idx]!, true)}` : loading ? 'Loading…' : ''}
        </span>
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => setAsTable((v) => !v)}
          className="ml-auto cursor-pointer rounded border border-border px-2 py-0.5 text-muted hover:text-text"
        >
          {asTable ? 'Charts' : 'Table'}
        </button>
      </div>

      {error && !shown && <p className="py-4 text-muted">History unavailable: {error}</p>}
      {shown && shown.t.length === 0 && (
        <p className="py-4 text-muted">No history yet for this window.</p>
      )}

      <div
        ref={wrapRef}
        className={cx('transition-opacity', stale && 'opacity-50')}
        aria-busy={stale}
      >
        {shown && shown.t.length > 0 && !asTable && <LimitKey />}
        {shown && shown.t.length > 0 && !asTable && (
          <div
            tabIndex={0}
            role="group"
            aria-label={`Charts for ${shown.robot_id}. Use left and right arrow keys to read values at a moment in time.`}
            onPointerMove={(e) => onPointer(e.clientX)}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
            className="rounded outline-accent focus-visible:outline-2"
          >
            {CHANNELS.map((spec, i) => (
              <ChannelChart
                key={spec.channel}
                spec={spec}
                hist={shown}
                limit={limits.find((l) => l.channel === spec.channel)}
                width={width}
                plotW={plotW}
                xOf={(ms) => xOf(shown, ms)}
                idx={idx}
                withAxis={i === CHANNELS.length - 1}
              />
            ))}
          </div>
        )}
        {shown && shown.t.length > 0 && asTable && <HistoryTable hist={shown} />}
      </div>
      {shown && (
        <p className="mt-1 text-[10px] text-muted">
          Line: average per {bucketLabel(shown.bucket_ms)} · shaded: min–max ·{' '}
          {shown.source === 'raw' ? 'raw samples' : '1-minute summaries'}
        </p>
      )}
    </section>
  );
}

function ChannelChart(props: {
  spec: ChannelSpec;
  hist: RobotHistory;
  limit: Limit | undefined;
  width: number;
  plotW: number;
  xOf: (ms: number) => number;
  idx: number | null;
  withAxis: boolean;
}) {
  const { spec, hist, limit, width, plotW, xOf, idx, withAxis } = props;
  const s = hist.series[spec.channel];
  const lines = thresholds(limit, spec.scale);
  const [lo, hi] = yDomain(
    spec,
    s.min,
    s.max,
    lines.map((l) => l.value),
  );
  const y = (v: number) => PLOT_H - ((v * spec.scale - lo) / (hi - lo)) * PLOT_H;
  const yDisplay = (v: number) => PLOT_H - ((v - lo) / (hi - lo)) * PLOT_H;
  const fmt = (v: number) => (v * spec.scale).toFixed(spec.decimals);

  const runs = segments(hist.t, hist.bucket_ms);
  const linePath = runs
    .map(
      ([a, b]) =>
        'M' +
        hist.t
          .slice(a, b + 1)
          .map((ms, k) => `${xOf(ms).toFixed(1)},${y(s.avg[a + k]!).toFixed(1)}`)
          .join('L'),
    )
    .join('');
  const bandPath = runs
    .map(([a, b]) => {
      const top = [];
      const bottom = [];
      for (let k = a; k <= b; k++) {
        top.push(`${xOf(hist.t[k]!).toFixed(1)},${y(s.max[k]!).toFixed(1)}`);
        bottom.unshift(`${xOf(hist.t[k]!).toFixed(1)},${y(s.min[k]!).toFixed(1)}`);
      }
      return `M${top.join('L')}L${bottom.join('L')}Z`;
    })
    .join('');

  const at = idx ?? hist.t.length - 1;
  const last = s.avg.length - 1;
  const summary =
    `${spec.label} over the window: from ${fmt(s.avg[0]!)} to ${fmt(s.avg[last]!)} ${spec.unit}, ` +
    `lowest ${fmt(Math.min(...s.min))}, highest ${fmt(Math.max(...s.max))}.`;

  return (
    <figure className="mb-1">
      {/* Header readout: the value leads, the label follows (in text colors, never the series color). */}
      <figcaption className="flex items-baseline gap-2 pl-[36px] whitespace-nowrap">
        <span className="text-muted">{spec.label}</span>
        <span className="font-mono text-text">
          {fmt(s.avg[at]!)} {spec.unit}
        </span>
        <span className="font-mono text-[10px] text-muted">
          {idx === null ? 'latest' : `min ${fmt(s.min[at]!)} · max ${fmt(s.max[at]!)}`}
        </span>
        {/* Limit values live here, not on the lines, so they never collide on a short chart. */}
        <span className="ml-auto flex gap-1.5 pr-1.5 font-mono text-[10px] text-muted">
          {lines.map((l) => (
            <span key={l.level} title={`${l.level} limit`}>
              <span aria-hidden>{SEVERITY_STYLE[l.level].glyph}</span>
              <span className="sr-only">{l.level} limit </span>
              {l.value}
            </span>
          ))}
        </span>
      </figcaption>
      <svg
        width={width}
        height={PLOT_H + (withAxis ? AXIS_H : 0) + 2}
        role="img"
        aria-label={summary}
        className="block overflow-visible"
      >
        <g transform="translate(0,1)">
          {niceTicks(lo, hi, 2).map((v) => (
            <g key={v}>
              <line
                x1={GUTTER}
                x2={width - PAD_R}
                y1={yDisplay(v)}
                y2={yDisplay(v)}
                stroke={GRID}
              />
              <text
                x={GUTTER - 4}
                y={yDisplay(v)}
                dy="0.32em"
                textAnchor="end"
                fill={TEXT_MUTED}
                fontSize={9}
                className="font-mono tabular-nums"
              >
                {v}
              </text>
            </g>
          ))}
          {lines.map((l) => {
            const ly = yDisplay(l.value);
            if (ly < -1 || ly > PLOT_H + 1) return null;
            return (
              <g key={l.level}>
                <line
                  x1={GUTTER}
                  x2={width - PAD_R}
                  y1={ly}
                  y2={ly}
                  stroke={SEVERITY_STYLE[l.level].color}
                  strokeWidth={1}
                  strokeDasharray={LIMIT_DASH[l.level]}
                  opacity={0.8}
                />
              </g>
            );
          })}
          <path d={bandPath} fill={SERIES} opacity={0.12} />
          <path
            d={linePath}
            fill="none"
            stroke={SERIES}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {idx !== null && plotW > 0 && (
            <>
              <line
                x1={xOf(hist.t[idx]!)}
                x2={xOf(hist.t[idx]!)}
                y1={0}
                y2={PLOT_H}
                stroke={TEXT_MUTED}
                strokeWidth={1}
              />
              <circle
                cx={xOf(hist.t[idx]!)}
                cy={y(s.avg[idx]!)}
                r={4}
                fill={SERIES}
                stroke={SURFACE}
                strokeWidth={2}
              />
            </>
          )}
          {withAxis &&
            timeTicks(hist.from, hist.to).map((ms) => (
              <text
                key={ms}
                x={xOf(ms)}
                y={PLOT_H + 13}
                textAnchor="middle"
                fill={TEXT_MUTED}
                fontSize={9}
                className="font-mono tabular-nums"
              >
                {clock(ms)}
              </text>
            ))}
        </g>
      </svg>
    </figure>
  );
}

/** One key for every chart's limit lines: glyph, color and dash pattern. */
function LimitKey() {
  return (
    <p className="mb-1 flex justify-end gap-3 pr-1.5 text-[10px] text-muted">
      {(['yellow', 'red'] as const).map((level) => (
        <span key={level} className="flex items-center gap-1">
          <svg width="14" height="4" aria-hidden>
            <line
              x1="0"
              x2="14"
              y1="2"
              y2="2"
              stroke={SEVERITY_STYLE[level].color}
              strokeDasharray={LIMIT_DASH[level]}
            />
          </svg>
          {SEVERITY_STYLE[level].glyph} {level} limit
        </span>
      ))}
    </p>
  );
}

/** The table-view twin of the charts: every bucket's averages, newest first. */
function HistoryTable({ hist }: { hist: RobotHistory }) {
  const rows = hist.t.map((ms, i) => ({ ms, i })).reverse();
  return (
    <div className="max-h-72 overflow-y-auto rounded border border-border">
      <table className="w-full text-right font-mono text-[11px] tabular-nums">
        <caption className="sr-only">
          {hist.robot_id} history, average per {bucketLabel(hist.bucket_ms)}
        </caption>
        <thead className="sticky top-0 bg-panel font-sans text-muted">
          <tr>
            <th scope="col" className="px-1.5 py-1 text-left font-normal">
              Time
            </th>
            {CHANNELS.map((c) => (
              <th key={c.channel} scope="col" className="px-1.5 py-1 font-normal">
                {c.label.split(' ')[0]} {c.unit}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ ms, i }) => (
            <tr key={ms} className="border-t border-border/50">
              <th scope="row" className="px-1.5 py-0.5 text-left font-normal text-muted">
                {clock(ms, true)}
              </th>
              {CHANNELS.map((c) => (
                <td key={c.channel} className="px-1.5 py-0.5">
                  {(hist.series[c.channel].avg[i]! * c.scale).toFixed(c.decimals)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function bucketLabel(ms: number): string {
  return ms < 60_000 ? `${ms / 1000} s` : `${ms / 60_000} min`;
}

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}
