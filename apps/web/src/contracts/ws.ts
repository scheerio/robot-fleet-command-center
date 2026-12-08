/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * Fleet server -> console WebSocket messages. On connect the server sends one snapshot (robots, alarm board, limits), then robots messages about every 100 ms listing only the robots that changed, and an alarms message with the whole board whenever it changes.
 */
export type ServerMessage = SnapshotMessage | RobotsMessage | AlarmsMessage;
export type AlarmRule =
  | 'BATTERY_LOW'
  | 'BATTERY_TEMP'
  | 'MOTOR_TEMP'
  | 'WIFI_WEAK'
  | 'LOCALIZATION'
  | 'OFFLINE'
  | 'STUCK'
  | 'ESTOP'
  | 'FAULT';
export type Severity = 'yellow' | 'red';

export interface SnapshotMessage {
  type: 'snapshot';
  site_id: string;
  server_time: number;
  robots: RobotView[];
  /**
   * Demo controls (fault injection) are enabled
   */
  demo: boolean;
  /**
   * Alarm limits, so the console can show them next to live values
   */
  limits: Limit[];
  alarms: Alarm[];
  incidents: Incident[];
}
export interface RobotView {
  telemetry: Telemetry;
  /**
   * False after the robot's Last Will (offline) arrives
   */
  online: boolean;
  /**
   * Unix ms when the server received the latest telemetry
   */
  received_at: number;
}
/**
 * Latest telemetry
 */
export interface Telemetry {
  robot_id: string;
  model: 'AMR' | 'HUM';
  /**
   * Per-robot counter; gaps mean lost messages
   */
  seq: number;
  /**
   * Unix ms when the robot sampled this
   */
  t: number;
  pose: {
    /**
     * m from the floor's west edge
     */
    x: number;
    /**
     * m from the floor's south edge
     */
    y: number;
    /**
     * heading, rad, counter-clockwise from east
     */
    theta: number;
  };
  /**
   * m/s
   */
  speed: number;
  state: 'IDLE' | 'NAVIGATING' | 'WORKING' | 'CHARGING' | 'PAUSED' | 'FAULT' | 'ESTOP';
  battery: {
    /**
     * %
     */
    soc: number;
    /**
     * °C
     */
    temp: number;
  };
  /**
   * °C, hottest drive motor or arm joint
   */
  motor_temp_max: number;
  /**
   * dBm
   */
  wifi_rssi: number;
  loc_confidence: number;
  payload_kg: number;
  task_id: string | null;
  error_codes: string[];
  /**
   * Remaining route as cell centres [x, y] in m, next waypoint first (empty when not moving)
   *
   * @maxItems 64
   */
  path: [number, number][];
}
export interface Limit {
  rule: AlarmRule;
  /**
   * Telemetry field, e.g. battery.soc
   */
  channel: string;
  label: string;
  unit: string;
  yellow_low: number | null;
  red_low: number | null;
  yellow_high: number | null;
  red_high: number | null;
  hysteresis: number;
}
/**
 * One alarm on the board. `severity` is the current level (the last one seen, if cleared); `peak` is the worst level since it was raised (latched). An alarm leaves the board once it is both cleared and acknowledged.
 */
export interface Alarm {
  id: string;
  robot_id: string;
  rule: AlarmRule;
  severity: Severity;
  peak: Severity;
  /**
   * Latest value of the measured channel; null for state rules
   */
  value: number | null;
  message: string;
  /**
   * Zone where the robot was when the alarm was raised
   */
  zone: string | null;
  raised_at: number;
  /**
   * Set when the condition goes away; the alarm stays on the board until acknowledged
   */
  cleared_at: number | null;
  acked_at: number | null;
  acked_by: string | null;
  incident_id: string | null;
}
/**
 * Alarms with the same rule in the same zone within 60 s, grouped as one problem. `severity` is the worst peak among its alarms.
 */
export interface Incident {
  id: string;
  rule: AlarmRule;
  zone: string;
  severity: Severity;
  alarm_ids: string[];
  robot_ids: string[];
  suggested_cause: string;
  opened_at: number;
  updated_at: number;
}
export interface RobotsMessage {
  type: 'robots';
  server_time: number;
  robots: RobotView[];
}
export interface AlarmsMessage {
  type: 'alarms';
  server_time: number;
  /**
   * The whole alarm board (it is small)
   */
  alarms: Alarm[];
  incidents: Incident[];
}
