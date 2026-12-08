import siteJson from '../../../contracts/site-atx1.json';
import type { Site } from './contracts/site';

/** The ATX-1 floor map, shared with the simulator and server (contracts/site-atx1.json). */
export const SITE = siteJson as Site;

/** Zone id at a floor position, or null outside every zone. */
export function zoneAt(x: number, y: number, site: Site = SITE): string | null {
  for (const z of site.zones) {
    const [zx, zy, zw, zh] = z.rect;
    if (x >= zx && x < zx + zw && y >= zy && y < zy + zh) return z.id;
  }
  return null;
}
