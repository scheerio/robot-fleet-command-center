import { describe, expect, it } from 'vitest';
import { shortId } from '../map/draw';
import { zoneAt } from '../site';
import { visibleRows, type Row } from './rows';

const row = (id: string, over: Partial<Row> = {}): Row => ({
  id,
  model: 'AMR',
  state: 'IDLE',
  soc: 50,
  zone: 'A',
  speed: 0,
  rssi: -60,
  task: null,
  alarm: null,
  ...over,
});

const ALL = { state: 'all', model: 'all', zone: 'all' } as const;

describe('visibleRows', () => {
  const rows = [
    row('AMR-02', { soc: 20, state: 'NAVIGATING' }),
    row('AMR-01', { soc: 80 }),
    row('HUM-01', { model: 'HUM', soc: 20, zone: 'C' }),
  ];

  it('sorts by a column, breaking ties by id', () => {
    const asc = visibleRows(rows, { key: 'soc', dir: 'asc' }, ALL).map((r) => r.id);
    expect(asc).toEqual(['AMR-02', 'HUM-01', 'AMR-01']);
    const desc = visibleRows(rows, { key: 'soc', dir: 'desc' }, ALL).map((r) => r.id);
    expect(desc).toEqual(['AMR-01', 'AMR-02', 'HUM-01']);
  });

  it('sorts robot ids in natural order (AMR-9, AMR-10, AMR-100)', () => {
    const ids = ['AMR-100', 'AMR-10', 'AMR-9'].map((id) => ({ ...rows[0]!, id }));
    expect(visibleRows(ids, { key: 'id', dir: 'asc' }, ALL).map((r) => r.id)).toEqual([
      'AMR-9',
      'AMR-10',
      'AMR-100',
    ]);
  });

  it('sorts states in operational order, not alphabetically', () => {
    const ids = visibleRows(rows, { key: 'state', dir: 'asc' }, ALL).map((r) => r.id);
    expect(ids[0]).toBe('AMR-02'); // NAVIGATING before IDLE
  });

  it('combines filters', () => {
    expect(visibleRows(rows, { key: 'id', dir: 'asc' }, { ...ALL, model: 'HUM' })).toHaveLength(1);
    expect(
      visibleRows(rows, { key: 'id', dir: 'asc' }, { ...ALL, zone: 'A', state: 'IDLE' }),
    ).toHaveLength(1);
  });
});

describe('site helpers', () => {
  it('finds the zone at a position', () => {
    expect(zoneAt(10, 10)).toBe('A');
    expect(zoneAt(50, 30)).toBe('D');
    expect(zoneAt(2, 20)).toBe('CHG');
    expect(zoneAt(-1, 5)).toBeNull();
  });

  it('shortens robot ids for map labels', () => {
    expect(shortId('AMR-07')).toBe('A07');
    expect(shortId('HUM-02')).toBe('H02');
  });
});
