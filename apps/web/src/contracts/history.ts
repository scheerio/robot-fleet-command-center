/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * GET /api/robots/{id}/history?minutes=N (15-1440). Each charted channel bucketed over time: series[ch].avg[i], .min[i] and .max[i] belong to the bucket starting at t[i]. Buckets with no data are left out, so a gap in t is a gap in the data. Windows under ~2 h read raw rows; longer ones read the 1-minute aggregate.
 */
export interface RobotHistory {
  robot_id: string;
  from: number;
  to: number;
  bucket_ms: number;
  source: 'raw' | '1m';
  t: number[];
  series: {
    'battery.soc': Series;
    'battery.temp': Series;
    motor_temp_max: Series;
    wifi_rssi: Series;
    loc_confidence: Series;
  };
}
export interface Series {
  avg: number[];
  min: number[];
  max: number[];
}
