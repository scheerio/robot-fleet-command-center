/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * Fleet server -> console WebSocket messages. On connect the server sends one snapshot (every known robot), then a robots message about every 100 ms listing only the robots that changed.
 */
export type ServerMessage = SnapshotMessage | RobotsMessage;

export interface SnapshotMessage {
  type: 'snapshot';
  site_id: string;
  server_time: number;
  robots: RobotView[];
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
export interface RobotsMessage {
  type: 'robots';
  server_time: number;
  robots: RobotView[];
}
