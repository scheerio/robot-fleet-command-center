import type { Severity, Telemetry } from '../contracts/ws';
import { zoneAt } from '../site';
import { displayState, STATE_ORDER, type DisplayState } from './states';
import type { Track } from './store';

/** One fleet-table row: the fields the table shows, sorts and filters by. */
export interface Row {
  id: string;
  model: Telemetry['model'];
  state: DisplayState;
  soc: number;
  zone: string;
  speed: number;
  rssi: number;
  task: string | null;
  /** Worst active alarm, if any. */
  alarm: Severity | null;
}

export type SortKey = 'id' | 'state' | 'soc' | 'zone' | 'speed' | 'rssi';
export interface Sort {
  key: SortKey;
  dir: 'asc' | 'desc';
}
export interface Filters {
  state: DisplayState | 'all';
  model: Telemetry['model'] | 'all';
  zone: string | 'all';
}

export function toRow(track: Track, alarm: Severity | null = null): Row {
  const t = track.view.telemetry;
  return {
    id: t.robot_id,
    model: t.model,
    state: displayState(track.view),
    soc: t.battery.soc,
    zone: zoneAt(t.pose.x, t.pose.y) ?? '–',
    speed: t.speed,
    rssi: t.wifi_rssi,
    task: t.task_id,
    alarm,
  };
}

/** Robot ids in natural order: AMR-9 before AMR-10 before AMR-100. */
const byId = new Intl.Collator('en', { numeric: true }).compare;

const compare: Record<SortKey, (a: Row, b: Row) => number> = {
  id: (a, b) => byId(a.id, b.id),
  state: (a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state),
  soc: (a, b) => a.soc - b.soc,
  zone: (a, b) => a.zone.localeCompare(b.zone),
  speed: (a, b) => a.speed - b.speed,
  rssi: (a, b) => a.rssi - b.rssi,
};

/** Filter, then sort; ties fall back to robot id so the order is stable as values change. */
export function visibleRows(rows: Row[], sort: Sort, f: Filters): Row[] {
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows
    .filter(
      (r) =>
        (f.state === 'all' || r.state === f.state) &&
        (f.model === 'all' || r.model === f.model) &&
        (f.zone === 'all' || r.zone === f.zone),
    )
    .sort((a, b) => sign * compare[sort.key](a, b) || byId(a.id, b.id));
}
