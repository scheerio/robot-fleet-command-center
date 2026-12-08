import { describe, expect, it } from 'vitest';
import type { Alarm, Incident } from '../contracts/ws';
import { ago, boardEntries, robotAlarms, summarize } from './alarms';

const alarm = (id: string, over: Partial<Alarm> = {}): Alarm => ({
  id,
  robot_id: 'AMR-01',
  rule: 'BATTERY_LOW',
  severity: 'yellow',
  peak: 'yellow',
  value: 20,
  message: '',
  zone: 'A',
  raised_at: 1000,
  cleared_at: null,
  acked_at: null,
  acked_by: null,
  incident_id: null,
  ...over,
});

describe('robotAlarms', () => {
  it.each([
    {
      name: 'worst active severity wins',
      alarms: [alarm('1'), alarm('2', { severity: 'red', peak: 'red' })],
      want: { severity: 'red', unacked: true },
    },
    {
      name: 'cleared alarms do not mark the robot',
      alarms: [alarm('1', { cleared_at: 5 })],
      want: undefined,
    },
    {
      name: 'acknowledged but active: ring stays, no pulse',
      alarms: [alarm('1', { acked_at: 5, acked_by: 'Ben' })],
      want: { severity: 'yellow', unacked: false },
    },
  ])('$name', ({ alarms, want }) => {
    expect(robotAlarms(alarms).get('AMR-01')).toEqual(want);
  });
});

describe('boardEntries', () => {
  const inc: Incident = {
    id: 'IN-1',
    rule: 'WIFI_WEAK',
    zone: 'A',
    severity: 'yellow',
    alarm_ids: ['W1', 'W2'],
    robot_ids: ['AMR-01', 'AMR-02'],
    suggested_cause: 'Likely Wi-Fi access point failure in Zone A',
    opened_at: 500,
    updated_at: 500,
  };
  const w1 = alarm('W1', { rule: 'WIFI_WEAK', incident_id: 'IN-1' });
  const w2 = alarm('W2', { rule: 'WIFI_WEAK', robot_id: 'AMR-02', incident_id: 'IN-1' });

  it('groups incident alarms under one entry and orders by attention needed', () => {
    const acked = alarm('ACK', { severity: 'red', peak: 'red', acked_at: 1, raised_at: 9000 });
    const red = alarm('RED', { severity: 'red', peak: 'red', raised_at: 100 });
    const entries = boardEntries([acked, w1, w2, red], [inc]);
    expect(entries.map((e) => (e.kind === 'incident' ? e.incident.id : e.alarm.id))).toEqual([
      'RED', // unacknowledged + red
      'IN-1', // unacknowledged + yellow
      'ACK', // acknowledged sorts last even though it's red and newest
    ]);
    const first = entries[1]!;
    expect(first.kind === 'incident' && first.alarms.map((a) => a.id)).toEqual(['W1', 'W2']);
  });

  it('shows alarms standalone if their incident is missing', () => {
    expect(boardEntries([w1], [])).toEqual([{ kind: 'alarm', alarm: w1 }]);
  });
});

describe('summarize and ago', () => {
  it('counts active by severity and everything unacknowledged', () => {
    const s = summarize([
      alarm('1', { severity: 'red' }),
      alarm('2'),
      alarm('3', { cleared_at: 5 }),
      alarm('4', { acked_at: 5 }),
    ]);
    expect(s).toEqual({ red: 1, yellow: 2, unacked: 3 });
  });

  it.each([
    [0, '0 s'],
    [59_000, '59 s'],
    [60_000, '1 min'],
    [7_200_000, '2 h'],
  ])('ago(%i) = %s', (ms, want) => {
    expect(ago(ms)).toBe(want);
  });
});
