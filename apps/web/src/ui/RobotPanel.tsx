import { useState } from 'react';
import type { Alarm, CommandRecord, Limit } from '../contracts/ws';
import { RULE_LABEL, SEVERITY_STYLE } from '../fleet/alarms';
import { HistoryCharts } from '../history/HistoryCharts';
import { RobotCommands } from './RobotCommands';
import { cx } from './cx';
import type { Track } from '../fleet/store';
import { displayState, STATE_STYLE } from '../fleet/states';
import { zoneAt } from '../site';

interface Props {
  track: Track;
  now: number;
  limits: Limit[];
  /** This robot's alarms on the board. */
  alarms: Alarm[];
  /** Recent commands to all robots, newest first. */
  commands: CommandRecord[];
  onClose: () => void;
}

interface Field {
  label: string;
  value: string;
  /** Telemetry channel with limits (matches Limit.channel). */
  channel?: string;
}

/** Shows a limit in the same unit as the value next to it. */
function limitText(l: Limit): string {
  const scale = l.channel === 'loc_confidence' ? 100 : 1;
  const unit = l.channel === 'loc_confidence' ? '%' : l.unit;
  const fmt = (v: number) => `${(v * scale).toFixed(0)}`;
  const parts = [];
  if (l.yellow_low !== null && l.red_low !== null)
    parts.push(`< ${fmt(l.yellow_low)} / ${fmt(l.red_low)}`);
  if (l.yellow_high !== null && l.red_high !== null)
    parts.push(`> ${fmt(l.yellow_high)} / ${fmt(l.red_high)}`);
  return `${parts.join(' ')} ${unit}`.trim();
}

const MODEL_NAME = { AMR: 'Tote AMR', HUM: 'Humanoid' } as const;

/**
 * Live values for the selected robot, each next to its yellow / red limits. A value with an
 * active alarm takes the alarm's color and glyph. The History tab charts the same channels.
 */
export function RobotPanel({ track, now, limits, alarms, commands, onClose }: Props) {
  const [tab, setTab] = useState<'live' | 'history'>('live');
  const t = track.view.telemetry;
  const state = displayState(track.view);
  const style = STATE_STYLE[state];
  const ageSec = Math.max(0, (now - track.view.received_at) / 1000);
  // Floor angles are counter-clockwise from east; a compass reads clockwise from north.
  const heading = ((Math.round(90 - (t.pose.theta * 180) / Math.PI) % 360) + 360) % 360;

  const rows: Field[] = [
    { label: 'Zone', value: zoneAt(t.pose.x, t.pose.y) ?? '–' },
    { label: 'Position', value: `${t.pose.x.toFixed(1)}, ${t.pose.y.toFixed(1)} m` },
    { label: 'Heading', value: `${heading.toFixed(0)}°` },
    { label: 'Speed', value: `${t.speed.toFixed(2)} m/s` },
    { label: 'Battery', value: `${t.battery.soc.toFixed(1)} %`, channel: 'battery.soc' },
    { label: 'Battery temp', value: `${t.battery.temp.toFixed(1)} °C`, channel: 'battery.temp' },
    {
      label: t.model === 'AMR' ? 'Motor temp (max)' : 'Joint temp (max)',
      value: `${t.motor_temp_max.toFixed(1)} °C`,
      channel: 'motor_temp_max',
    },
    { label: 'Wi-Fi', value: `${t.wifi_rssi.toFixed(0)} dBm`, channel: 'wifi_rssi' },
    {
      label: 'Localization',
      value: `${(t.loc_confidence * 100).toFixed(1)} %`,
      channel: 'loc_confidence',
    },
    { label: 'Payload', value: `${t.payload_kg.toFixed(1)} kg` },
    { label: 'Task', value: t.task_id ?? 'none' },
    { label: 'Errors', value: t.error_codes.length ? t.error_codes.join(', ') : 'none' },
    { label: 'Sequence', value: `#${t.seq}` },
    { label: 'Updated', value: `${ageSec.toFixed(1)} s ago` },
  ];
  const active = alarms.filter((a) => a.cleared_at === null);
  const stateAlarms = active.filter((a) => !limits.some((l) => l.rule === a.rule));

  return (
    <section aria-labelledby="robot-heading" className="border-b border-border px-3 py-3">
      <div className="mb-2 flex items-start gap-2">
        <div className="mr-auto">
          <h2 id="robot-heading" className="font-mono text-base font-semibold">
            {t.robot_id}
          </h2>
          <p className="text-xs text-muted">{MODEL_NAME[t.model]}</p>
        </div>
        <span
          className="rounded-full border px-2 py-0.5 text-xs"
          style={{ borderColor: style.color, color: style.color }}
        >
          <span aria-hidden>{style.glyph} </span>
          {style.label}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close robot details"
          className="cursor-pointer rounded px-1.5 text-muted hover:bg-white/10 hover:text-text"
        >
          ✕
        </button>
      </div>
      <div role="tablist" aria-label="Robot details" className="mb-2 flex gap-1 text-xs">
        {(['live', 'history'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls={`panel-${t}`}
            onClick={() => setTab(t)}
            className={cx(
              'cursor-pointer rounded px-2 py-0.5',
              tab === t ? 'bg-accent/15 text-text' : 'text-muted hover:text-text',
            )}
          >
            {t === 'live' ? 'Live' : 'History'}
          </button>
        ))}
      </div>
      {tab === 'history' ? (
        <div role="tabpanel" id="panel-history" aria-labelledby="tab-history">
          <HistoryCharts robotId={t.robot_id} limits={limits} />
        </div>
      ) : (
        <div role="tabpanel" id="panel-live" aria-labelledby="tab-live">
          <RobotCommands view={track.view} commands={commands} now={now} />
          {stateAlarms.length > 0 && (
            <ul className="mb-2 space-y-0.5 text-xs">
              {stateAlarms.map((a) => (
                <li key={a.id} style={{ color: SEVERITY_STYLE[a.severity].color }}>
                  <span aria-hidden>{SEVERITY_STYLE[a.severity].glyph} </span>
                  {RULE_LABEL[a.rule]}: {a.message}
                </li>
              ))}
            </ul>
          )}
          <dl className="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-1 text-xs">
            {rows.map((f) => {
              const limit = f.channel ? limits.find((l) => l.channel === f.channel) : undefined;
              const alarm = limit && active.find((a) => a.rule === limit.rule);
              const sev = alarm ? SEVERITY_STYLE[alarm.severity] : undefined;
              return (
                <div key={f.label} className="contents">
                  <dt className="text-muted">{f.label}</dt>
                  <dd
                    className="text-right font-mono"
                    style={sev ? { color: sev.color } : undefined}
                  >
                    {sev && (
                      <span className="mr-1" title={`${sev.label} alarm`}>
                        <span aria-hidden>{sev.glyph}</span>
                        <span className="sr-only">{sev.label} alarm: </span>
                      </span>
                    )}
                    {f.value}
                  </dd>
                  <dd className="text-right font-mono text-[10px] leading-4 text-muted">
                    {limit ? <span title="Yellow / red limits">{limitText(limit)}</span> : null}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      )}
    </section>
  );
}
