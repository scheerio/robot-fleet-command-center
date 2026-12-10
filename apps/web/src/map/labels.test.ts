import { describe, expect, it } from 'vitest';
import { placeLabels, type LabelCandidate } from './labels';

const box = (id: string, x: number, y: number, priority = 0): LabelCandidate => ({
  id,
  x,
  y,
  w: 24,
  h: 10,
  priority,
});

describe('placeLabels', () => {
  it.each([
    ['apart: both shown', [box('A1', 0, 0), box('A2', 100, 0)], ['A1', 'A2']],
    ['overlapping: the first by id wins', [box('A2', 10, 0), box('A1', 0, 0)], ['A1']],
    ['priority beats id order', [box('A1', 0, 0), box('A2', 10, 0, 2)], ['A2']],
    ['touching edges do not overlap', [box('A1', 0, 0), box('A2', 24, 0)], ['A1', 'A2']],
    ['across grid cells', [box('A1', 30, 30), box('A2', 40, 35), box('A3', 90, 90)], ['A1', 'A3']],
  ] as const)('%s', (_, cands, want) => {
    expect([...placeLabels(cands)].sort()).toEqual([...want].sort());
  });

  it('places 200 crowded labels quickly', () => {
    const many = Array.from({ length: 200 }, (_, i) => box(`R${i}`, (i % 20) * 8, (i / 20) * 4));
    const began = performance.now();
    const shown = placeLabels(many);
    expect(performance.now() - began).toBeLessThan(20);
    expect(shown.size).toBeGreaterThan(0);
    expect(shown.size).toBeLessThan(40);
  });
});
