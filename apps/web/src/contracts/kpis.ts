/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * GET /api/kpis?minutes=N. Fleet KPIs over the last N minutes (default 60). Ratios are 0-1, or null before there is any data.
 */
export interface FleetKpis {
  window_minutes: number;
  /**
   * Robots that reported in the window
   */
  robots: number;
  /**
   * Share of robot-time online and not faulted or e-stopped
   */
  availability: number | null;
  /**
   * Share of online time spent navigating or working
   */
  utilization: number | null;
  alarms_per_hour: number;
  /**
   * Distance travelled by the whole fleet
   */
  distance_km: number;
}
