import type { RobotView, Telemetry } from '../contracts/ws';

export type DisplayState = Telemetry['state'] | 'OFFLINE';

/**
 * How each state looks. Color is never the only signal: the table shows the label and glyph,
 * and the map pairs color with shape (model) and an id label.
 * Red and amber are reserved for alarms (M2), so normal states avoid them.
 */
export const STATE_STYLE: Record<DisplayState, { label: string; color: string; glyph: string }> = {
  IDLE: { label: 'Idle', color: '#8b98a8', glyph: '○' },
  NAVIGATING: { label: 'Navigating', color: '#4fc3f7', glyph: '➜' },
  WORKING: { label: 'Working', color: '#3fb950', glyph: '⚙' },
  CHARGING: { label: 'Charging', color: '#a371f7', glyph: '⚡' },
  PAUSED: { label: 'Paused', color: '#6e7681', glyph: '❚❚' },
  FAULT: { label: 'Fault', color: '#f85149', glyph: '✖' },
  ESTOP: { label: 'E-stop', color: '#f85149', glyph: '⛔' },
  OFFLINE: { label: 'Offline', color: '#484f58', glyph: '⊘' },
};

export const STATE_ORDER: DisplayState[] = [
  'NAVIGATING',
  'WORKING',
  'IDLE',
  'CHARGING',
  'PAUSED',
  'FAULT',
  'ESTOP',
  'OFFLINE',
];

export function displayState(v: RobotView): DisplayState {
  return v.online ? v.telemetry.state : 'OFFLINE';
}
