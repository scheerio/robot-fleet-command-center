import { describe, expect, it } from 'vitest';
import { cornerFor, placeLabels, type LabelCandidate } from './labels';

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
    [
      'overlapping: the first by id wins and counts the other',
      [box('A2', 10, 0), box('A1', 0, 0)],
      ['A1 +1'],
    ],
    ['priority beats id order', [box('A1', 0, 0), box('A2', 10, 0, 2)], ['A2 +1']],
    ['touching edges do not overlap', [box('A1', 0, 0), box('A2', 24, 0)], ['A1', 'A2']],
    [
      'across grid cells',
      [box('A1', 30, 30), box('A2', 40, 35), box('A3', 90, 90)],
      ['A1 +1', 'A3'],
    ],
  ] as const)('%s', (_, cands, want) => {
    const got = [...placeLabels(cands)].map(([id, more]) => (more ? `${id} +${more}` : id));
    expect(got.sort()).toEqual([...want].sort());
  });

  it('every hidden label is counted once', () => {
    const many = Array.from({ length: 50 }, (_, i) => box(`R${i}`, (i % 10) * 8, (i / 10) * 4));
    const shown = placeLabels(many);
    const counted = [...shown.values()].reduce((a, b) => a + b, 0);
    expect(shown.size + counted).toBe(50);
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

describe('cornerFor', () => {
  const area = { x: 0, y: 0, w: 200, h: 100 };
  const corner = (obstacles: { x: number; y: number; w: number; h: number }[]) => {
    const c = cornerFor(area, 40, 12, 4, obstacles);
    return `${c.x},${c.y}`;
  };
  it.each([
    ['nothing in the way: top-left', [], '4,4'],
    ['a parking strip along the top-left: top-right', [{ x: 10, y: 2, w: 100, h: 10 }], '156,4'],
    [
      'the whole top taken: bottom-right, diagonal from the usual spot',
      [{ x: 0, y: 0, w: 200, h: 20 }],
      '156,84',
    ],
    ['every corner taken: top-left anyway', [{ x: 0, y: 0, w: 200, h: 100 }], '4,4'],
  ])('%s', (_, obstacles, want) => {
    expect(corner(obstacles)).toBe(want);
  });
});
