import { describe, expect, it } from 'vitest';
import { tourSteps } from './tourSteps';

describe('tourSteps', () => {
  it('includes fault injection only in demo mode', () => {
    expect(tourSteps(true).map((s) => s.target)).toEqual([
      'map',
      'fleet',
      'bottom',
      'replay',
      'demo',
    ]);
    expect(tourSteps(false).map((s) => s.target)).toEqual(['map', 'fleet', 'bottom', 'replay']);
  });
});
