import type { Track } from '../fleet/store';
import { displayState, STATE_STYLE } from '../fleet/states';
import { zoneAt } from '../site';

interface Props {
  track: Track;
  now: number;
  onClose: () => void;
}

const MODEL_NAME = { AMR: 'Tote AMR', HUM: 'Humanoid' } as const;

/** Live values for the selected robot. Limits and history charts arrive in M2 and M3. */
export function RobotPanel({ track, now, onClose }: Props) {
  const t = track.view.telemetry;
  const state = displayState(track.view);
  const style = STATE_STYLE[state];
  const ageSec = Math.max(0, (now - track.view.received_at) / 1000);
  // Floor angles are counter-clockwise from east; a compass reads clockwise from north.
  const heading = ((Math.round(90 - (t.pose.theta * 180) / Math.PI) % 360) + 360) % 360;

  const rows: Array<[string, string]> = [
    ['Zone', zoneAt(t.pose.x, t.pose.y) ?? '–'],
    ['Position', `${t.pose.x.toFixed(1)}, ${t.pose.y.toFixed(1)} m`],
    ['Heading', `${heading.toFixed(0)}°`],
    ['Speed', `${t.speed.toFixed(2)} m/s`],
    ['Battery', `${t.battery.soc.toFixed(1)} %`],
    ['Battery temp', `${t.battery.temp.toFixed(1)} °C`],
    [
      t.model === 'AMR' ? 'Motor temp (max)' : 'Joint temp (max)',
      `${t.motor_temp_max.toFixed(1)} °C`,
    ],
    ['Wi-Fi', `${t.wifi_rssi.toFixed(0)} dBm`],
    ['Localization', `${(t.loc_confidence * 100).toFixed(1)} %`],
    ['Payload', `${t.payload_kg.toFixed(1)} kg`],
    ['Task', t.task_id ?? 'none'],
    ['Errors', t.error_codes.length ? t.error_codes.join(', ') : 'none'],
    ['Sequence', `#${t.seq}`],
    ['Updated', `${ageSec.toFixed(1)} s ago`],
  ];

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
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-mono">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
