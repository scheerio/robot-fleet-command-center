import { useState } from 'react';
import { SEVERITY_STYLE } from '../fleet/alarms';
import { STATE_ORDER, STATE_STYLE } from '../fleet/states';
import { visibleRows, type Filters, type Row, type Sort, type SortKey } from '../fleet/rows';
import { SITE } from '../site';
import { cx } from './cx';

interface Props {
  rows: Row[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const COLUMNS: Array<{ key: SortKey; label: string; className?: string }> = [
  { key: 'id', label: 'Robot' },
  { key: 'state', label: 'State' },
  { key: 'soc', label: 'Battery' },
  { key: 'zone', label: 'Zone' },
  { key: 'speed', label: 'm/s', className: 'text-right' },
  { key: 'rssi', label: 'Wi-Fi', className: 'text-right' },
];

const SELECT =
  'rounded border border-border bg-bg px-1.5 py-0.5 text-xs text-text focus:outline-2 focus:outline-accent';

export function FleetTable({ rows, selectedId, onSelect }: Props) {
  const [sort, setSort] = useState<Sort>({ key: 'id', dir: 'asc' });
  const [filters, setFilters] = useState<Filters>({ state: 'all', model: 'all', zone: 'all' });
  const shown = visibleRows(rows, sort, filters);

  const toggleSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    );

  return (
    <section aria-labelledby="fleet-heading" className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <h2 id="fleet-heading" className="mr-auto text-sm font-semibold">
          Fleet{' '}
          <span className="font-normal text-muted">
            {shown.length} of {rows.length}
          </span>
        </h2>
        <label className="sr-only" htmlFor="f-state">
          Filter by state
        </label>
        <select
          id="f-state"
          className={SELECT}
          value={filters.state}
          onChange={(e) => setFilters({ ...filters, state: e.target.value as Filters['state'] })}
        >
          <option value="all">All states</option>
          {STATE_ORDER.map((s) => (
            <option key={s} value={s}>
              {STATE_STYLE[s].label}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="f-model">
          Filter by model
        </label>
        <select
          id="f-model"
          className={SELECT}
          value={filters.model}
          onChange={(e) => setFilters({ ...filters, model: e.target.value as Filters['model'] })}
        >
          <option value="all">All models</option>
          <option value="AMR">Tote AMR</option>
          <option value="HUM">Humanoid</option>
        </select>
        <label className="sr-only" htmlFor="f-zone">
          Filter by zone
        </label>
        <select
          id="f-zone"
          className={SELECT}
          value={filters.zone}
          onChange={(e) => setFilters({ ...filters, zone: e.target.value })}
        >
          <option value="all">All zones</option>
          {SITE.zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </select>
      </div>

      <div className="min-h-0 overflow-auto">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 bg-panel text-muted">
            <tr>
              {COLUMNS.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={
                    sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                  }
                  className={cx('border-b border-border px-2 py-1.5 font-medium', c.className)}
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(c.key)}
                    className="cursor-pointer hover:text-text"
                  >
                    {c.label}
                    {sort.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono">
            {shown.map((r) => {
              const style = STATE_STYLE[r.state];
              const selected = r.id === selectedId;
              return (
                <tr
                  key={r.id}
                  tabIndex={0}
                  aria-selected={selected}
                  onClick={() => onSelect(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(r.id);
                    }
                  }}
                  className={cx(
                    'cursor-pointer border-b border-border/50 outline-accent hover:bg-white/5 focus-visible:outline-2',
                    selected && 'bg-accent/12',
                  )}
                >
                  <td className="px-2 py-1">
                    <span aria-hidden className="mr-1 text-muted">
                      {r.model === 'AMR' ? '■' : '●'}
                    </span>
                    {r.id}
                    {r.alarm && (
                      <span
                        className="ml-1"
                        style={{ color: SEVERITY_STYLE[r.alarm].color }}
                        title={`${SEVERITY_STYLE[r.alarm].label} alarm`}
                      >
                        <span aria-hidden>{SEVERITY_STYLE[r.alarm].glyph}</span>
                        <span className="sr-only">{SEVERITY_STYLE[r.alarm].label} alarm</span>
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1 font-sans whitespace-nowrap">
                    <span aria-hidden style={{ color: style.color }} className="mr-1">
                      {style.glyph}
                    </span>
                    {style.label}
                  </td>
                  <td className="px-2 py-1">
                    <div className="flex items-center gap-1.5">
                      <div
                        className="h-1.5 w-12 overflow-hidden rounded-full bg-border"
                        aria-hidden
                      >
                        <div
                          className={cx('h-full', r.soc < 25 ? 'bg-warn' : 'bg-accent/70')}
                          style={{ width: `${Math.max(0, Math.min(100, r.soc))}%` }}
                        />
                      </div>
                      {r.soc.toFixed(0)}%
                    </div>
                  </td>
                  <td className="px-2 py-1">{r.zone}</td>
                  <td className="px-2 py-1 text-right">
                    {r.state === 'OFFLINE' ? '–' : r.speed.toFixed(1)}
                  </td>
                  <td className="px-2 py-1 text-right">{r.rssi.toFixed(0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-3 py-4 text-xs text-muted">
            {rows.length === 0 ? 'Waiting for robots…' : 'No robots match these filters.'}
          </p>
        )}
      </div>
    </section>
  );
}
