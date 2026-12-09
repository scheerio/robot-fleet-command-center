import { isFleetKpis } from '../contracts/validate';
import { usePolled } from '../fleet/usePolled';
import { cx } from './cx';

const REFRESH_MS = 15_000;

const pct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(1)} %`);

/** Fleet KPIs over the last hour, from the history database. */
export function KpiStrip() {
  const { data, loading, error } = usePolled('/api/kpis?minutes=60', isFleetKpis, REFRESH_MS);
  const tiles: Array<{ label: string; value: string; hint: string }> = data
    ? [
        {
          label: 'Availability',
          value: pct(data.availability),
          hint: 'Share of robot-time online and not faulted or e-stopped',
        },
        {
          label: 'Utilization',
          value: pct(data.utilization),
          hint: 'Share of online time spent navigating or working',
        },
        {
          label: 'Tasks/h',
          value: data.tasks_per_hour.toFixed(0),
          hint: `Tasks finished in the last hour (${data.tasks_done} done)`,
        },
        {
          label: 'Time to assign',
          value: data.time_to_assign_s === null ? '–' : `${data.time_to_assign_s.toFixed(1)} s`,
          hint: 'Mean time from a task being created to a robot being assigned',
        },
        {
          label: 'Energy/task',
          value:
            data.energy_per_task_pct === null ? '–' : `${data.energy_per_task_pct.toFixed(1)} %`,
          hint: 'Mean battery used per finished task',
        },
        {
          label: 'Alarms/h',
          value: data.alarms_per_hour.toFixed(0),
          hint: 'Alarms raised in the last hour',
        },
        {
          label: 'Distance',
          value: `${data.distance_km.toFixed(1)} km`,
          hint: 'Distance travelled by the whole fleet',
        },
      ]
    : [];

  return (
    <section
      aria-label="Fleet KPIs, last hour"
      className="flex items-center gap-6 border-b border-border bg-panel/60 px-4 py-1.5"
    >
      <span className="text-xs text-muted">Last hour</span>
      {!data && (
        <span className="text-xs text-muted">
          {error ? `KPIs unavailable: ${error}` : 'Loading…'}
        </span>
      )}
      <dl className={cx('flex gap-6 transition-opacity', loading && data && 'opacity-60')}>
        {tiles.map((t) => (
          <div key={t.label} title={t.hint} className="flex items-baseline gap-2">
            <dt className="text-xs text-muted">{t.label}</dt>
            <dd className="text-sm font-semibold">{t.value}</dd>
          </div>
        ))}
      </dl>
      {data && <span className="ml-auto text-xs text-muted">{data.robots} robots reporting</span>}
    </section>
  );
}
