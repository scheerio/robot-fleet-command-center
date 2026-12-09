import type { Alarm, AlarmRule, Incident, Severity } from '../contracts/ws';

export const RULE_LABEL: Record<AlarmRule, string> = {
  BATTERY_LOW: 'Low battery',
  BATTERY_TEMP: 'Battery temp',
  MOTOR_TEMP: 'Motor temp',
  WIFI_WEAK: 'Weak Wi-Fi',
  LOCALIZATION: 'Localization',
  OFFLINE: 'Offline',
  STUCK: 'Stuck',
  ESTOP: 'E-stop',
  FAULT: 'Fault',
  TASK_LATE: 'Task late',
  NO_CHARGER: 'No charger',
};

/**
 * Red and amber belong to alarms only. Each severity also has its own glyph and label, so it
 * never depends on color alone.
 */
export const SEVERITY_STYLE: Record<Severity, { label: string; color: string; glyph: string }> = {
  red: { label: 'Red', color: '#f85149', glyph: '◆' },
  yellow: { label: 'Yellow', color: '#d29922', glyph: '▲' },
};

const RANK: Record<Severity, number> = { yellow: 1, red: 2 };

export function worse(a: Severity, b: Severity): Severity {
  return RANK[a] >= RANK[b] ? a : b;
}

export interface RobotAlarm {
  severity: Severity;
  /** At least one active alarm on this robot hasn't been acknowledged (the map pulses). */
  unacked: boolean;
}

/** Each robot's worst *active* alarm. Cleared alarms waiting for an ack don't mark the robot. */
export function robotAlarms(alarms: Alarm[]): Map<string, RobotAlarm> {
  const out = new Map<string, RobotAlarm>();
  for (const a of alarms) {
    if (a.cleared_at !== null) continue;
    const prev = out.get(a.robot_id);
    out.set(a.robot_id, {
      severity: prev ? worse(prev.severity, a.severity) : a.severity,
      unacked: (prev?.unacked ?? false) || a.acked_at === null,
    });
  }
  return out;
}

export type BoardEntry =
  { kind: 'incident'; incident: Incident; alarms: Alarm[] } | { kind: 'alarm'; alarm: Alarm };

/**
 * The board as the operator reads it: incidents as one entry each (their alarms nested), then
 * standalone alarms. Order: needs attention (unacknowledged) first, then worst, then newest.
 */
export function boardEntries(alarms: Alarm[], incidents: Incident[]): BoardEntry[] {
  const byId = new Map(alarms.map((a) => [a.id, a]));
  const keyed: Array<{ entry: BoardEntry; unacked: boolean; sev: Severity; at: number }> = [];
  for (const inc of incidents) {
    const members = inc.alarm_ids.flatMap((id) => byId.get(id) ?? []);
    if (!members.length) continue;
    keyed.push({
      entry: { kind: 'incident', incident: inc, alarms: members },
      unacked: members.some((a) => a.acked_at === null),
      sev: inc.severity,
      at: inc.updated_at,
    });
  }
  for (const a of alarms) {
    if (a.incident_id !== null && incidents.some((i) => i.id === a.incident_id)) continue;
    keyed.push({
      entry: { kind: 'alarm', alarm: a },
      unacked: a.acked_at === null,
      sev: a.peak,
      at: a.raised_at,
    });
  }
  keyed.sort(
    (x, y) => Number(y.unacked) - Number(x.unacked) || RANK[y.sev] - RANK[x.sev] || y.at - x.at,
  );
  return keyed.map((k) => k.entry);
}

export function summarize(alarms: Alarm[]): { red: number; yellow: number; unacked: number } {
  let red = 0;
  let yellow = 0;
  let unacked = 0;
  for (const a of alarms) {
    if (a.cleared_at === null) {
      if (a.severity === 'red') red++;
      else yellow++;
    }
    if (a.acked_at === null) unacked++;
  }
  return { red, yellow, unacked };
}

/** "45 s", "3 min", "2 h" */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h`;
}
