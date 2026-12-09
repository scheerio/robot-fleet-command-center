import { useState } from 'react';
import type { Alarm, Incident } from '../contracts/ws';
import { ago, boardEntries, RULE_LABEL, SEVERITY_STYLE, summarize } from '../fleet/alarms';
import { ackAlarm, ackIncident } from '../fleet/api';
import { cx } from './cx';
import { useActAs } from './useOperator';

interface Props {
  alarms: Alarm[];
  incidents: Incident[];
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Replay the floor around a moment, highlighting these robots. */
  onReplay: (at: number, robots: string[]) => void;
}

type Pending = { kind: 'alarm' | 'incident'; id: string };

/**
 * The alarm board. Incidents (several robots, one likely cause) come first as one entry each;
 * an alarm stays here until it has both cleared and been acknowledged.
 */
export function AlarmBoard({ alarms, incidents, now, selectedId, onSelect, onReplay }: Props) {
  const { operator, act, dialog } = useActAs();
  const [error, setError] = useState<string | null>(null);
  const entries = boardEntries(alarms, incidents);
  const sum = summarize(alarms);

  const ack = (p: Pending) =>
    act((name) => {
      const fn = p.kind === 'alarm' ? ackAlarm : ackIncident;
      void fn(p.id, { operator: name }).then(setError);
    });

  return (
    <section aria-labelledby="alarms-heading" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-xs">
        <h2 id="alarms-heading" className="sr-only">
          Alarms
        </h2>
        <span className="text-muted">
          {sum.red + sum.yellow} active · {sum.unacked} unacknowledged
        </span>
        {error && (
          <span role="alert" className="text-alarm">
            {error}
          </span>
        )}
        {operator && (
          <span className="ml-auto text-muted">
            Operator <span className="text-text">{operator}</span>
          </span>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="px-3 py-4 text-xs text-muted">No alarms. All robots within limits.</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto text-xs">
          {entries.map((e) =>
            e.kind === 'incident' ? (
              <li key={e.incident.id} className="border-b border-border/60 bg-white/[0.03]">
                <div className="flex items-center gap-2 px-3 py-1.5">
                  <SeverityBadge severity={e.incident.severity} />
                  <span className="rounded border border-accent/50 px-1 text-[10px] tracking-wide text-accent uppercase">
                    Incident
                  </span>
                  <span className="font-medium">{e.incident.suggested_cause}</span>
                  <span className="text-muted">
                    {RULE_LABEL[e.incident.rule]} on {e.incident.robot_ids.length} robots ·{' '}
                    {ago(now - e.incident.opened_at)} ago
                  </span>
                  <ReplayButton
                    label={`Replay incident ${e.incident.id}`}
                    onClick={() => onReplay(e.incident.opened_at, e.incident.robot_ids)}
                  />
                  <AckButton
                    label={`Acknowledge all ${e.alarms.length}`}
                    done={e.alarms.every((a) => a.acked_at !== null)}
                    onClick={() => ack({ kind: 'incident', id: e.incident.id })}
                  />
                </div>
                <ul className="pb-1 pl-6">
                  {e.alarms.map((a) => (
                    <AlarmRow
                      key={a.id}
                      alarm={a}
                      now={now}
                      selected={a.robot_id === selectedId}
                      onSelect={onSelect}
                      onAck={() => ack({ kind: 'alarm', id: a.id })}
                      onReplay={() => onReplay(a.raised_at, [a.robot_id])}
                    />
                  ))}
                </ul>
              </li>
            ) : (
              <AlarmRow
                key={e.alarm.id}
                alarm={e.alarm}
                now={now}
                selected={e.alarm.robot_id === selectedId}
                onSelect={onSelect}
                onAck={() => ack({ kind: 'alarm', id: e.alarm.id })}
                onReplay={() => onReplay(e.alarm.raised_at, [e.alarm.robot_id])}
              />
            ),
          )}
        </ul>
      )}

      {dialog}
    </section>
  );
}

function SeverityBadge({ severity }: { severity: Alarm['severity'] }) {
  const s = SEVERITY_STYLE[severity];
  return (
    <span className="inline-flex w-16 shrink-0 items-center gap-1" style={{ color: s.color }}>
      <span aria-hidden>{s.glyph}</span>
      {s.label}
    </span>
  );
}

/** Jumps to the moment on the floor map (the 30 s before it, playing). */
function ReplayButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title="Replay the floor from 30 s before"
      className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-muted hover:bg-white/10 hover:text-accent"
    >
      ⏵ Replay
    </button>
  );
}

function AckButton({
  label,
  done,
  onClick,
}: {
  label: string;
  done: boolean;
  onClick: () => void;
}) {
  if (done) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="ml-auto shrink-0 cursor-pointer rounded border border-border px-2 py-0.5 hover:border-accent hover:text-accent"
    >
      {label}
    </button>
  );
}

function AlarmRow(props: {
  alarm: Alarm;
  now: number;
  selected: boolean;
  onSelect: (id: string) => void;
  onAck: () => void;
  onReplay: () => void;
}) {
  const { alarm: a, now, selected, onSelect, onAck, onReplay } = props;
  const cleared = a.cleared_at !== null;
  const unacked = a.acked_at === null;
  return (
    <li
      className={cx(
        'flex items-center gap-2 px-3 py-1',
        selected && 'bg-accent/10',
        cleared && 'text-muted',
      )}
    >
      <SeverityBadge severity={cleared ? a.peak : a.severity} />
      <button
        type="button"
        onClick={() => onSelect(a.robot_id)}
        className="w-14 shrink-0 cursor-pointer text-left font-mono hover:text-accent"
        aria-label={`Select ${a.robot_id}`}
      >
        {a.robot_id}
      </button>
      <span className="w-24 shrink-0">{RULE_LABEL[a.rule]}</span>
      <span className="min-w-0 truncate" title={a.message}>
        {a.message}
        {a.peak !== a.severity && !cleared && (
          <span className="text-muted"> (peaked {SEVERITY_STYLE[a.peak].label.toLowerCase()})</span>
        )}
      </span>
      <span className="ml-auto shrink-0 text-muted">
        {a.zone ? `Zone ${a.zone} · ` : ''}
        {ago(now - a.raised_at)} ago
      </span>
      <span className="w-28 shrink-0 text-right">
        {cleared ? 'Cleared' : 'Active'}
        {unacked ? '' : ` · ack ${a.acked_by ?? ''}`}
      </span>
      <ReplayButton label={`Replay ${RULE_LABEL[a.rule]} on ${a.robot_id}`} onClick={onReplay} />
      <span className="w-12 shrink-0 text-right">
        {unacked && (
          <button
            type="button"
            onClick={onAck}
            aria-label={`Acknowledge ${RULE_LABEL[a.rule]} on ${a.robot_id}`}
            className="cursor-pointer rounded border border-border px-2 py-0.5 hover:border-accent hover:text-accent"
          >
            Ack
          </button>
        )}
      </span>
    </li>
  );
}
