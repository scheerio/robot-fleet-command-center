/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * [x, y, width, height] in m
 *
 * @minItems 4
 * @maxItems 4
 */
export type Rect = [number, number, number, number];

/**
 * Site floor map. Grid of 1 m cells; cell (i, j) covers [i, i+1) x [j, j+1). Origin is the south-west corner; x east, y north. Rects are [x, y, width, height] in metres.
 */
export interface Site {
  id: string;
  name: string;
  width_m: number;
  height_m: number;
  cell_m: 1;
  zones: {
    id: string;
    name: string;
    rect: Rect;
  }[];
  racks: {
    id: string;
    zone: string;
    rect: Rect;
  }[];
  stations: {
    id: string;
    kind: 'pick' | 'pack' | 'dock' | 'charger';
    x: number;
    y: number;
  }[];
  access_points: Point[];
  /**
   * Where idle robots wait, out of the way of stations and traffic. Every 1 m cell inside a rect is one parking spot.
   */
  parking: {
    id: string;
    rect: Rect;
  }[];
}
export interface Point {
  id: string;
  x: number;
  y: number;
}
