/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * Fleet server -> console WebSocket messages. On connect the server sends one snapshot (robots, alarm board, limits), then robots messages about every 100 ms listing only the robots that changed, and an alarms message with the whole board whenever it changes, and a dispatch message (task queue, recent commands, chargers) whenever that changes.
 */
export type ServerMessage = SnapshotMessage | RobotsMessage | AlarmsMessage | DispatchMessage;
export type AlarmRule =
  | 'BATTERY_LOW'
  | 'BATTERY_TEMP'
  | 'MOTOR_TEMP'
  | 'WIFI_WEAK'
  | 'LOCALIZATION'
  | 'OFFLINE'
  | 'STUCK'
  | 'ESTOP'
  | 'FAULT'
  | 'TASK_LATE'
  | 'NO_CHARGER';
export type Severity = 'yellow' | 'red';
/**
 * PICK: humanoid picks items at a shelf and takes them to a pick station. MOVE_TOTE: AMR takes a tote from a shelf to a pack station. CHARGE: created by the dispatcher.
 */
export type TaskKind = 'PICK' | 'MOVE_TOTE' | 'CHARGE';
export type TaskPriority = 'P1' | 'P2' | 'P3';
export type TaskStatus = 'queued' | 'assigned' | 'in_progress' | 'done' | 'failed' | 'cancelled';
/**
 * issued: sent; delivered: the broker has it; accepted / rejected: the robot answered; timed_out: no answer in 10 s
 */
export type CommandStatus = 'issued' | 'delivered' | 'accepted' | 'rejected' | 'timed_out';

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
   * Set on the shared public demo: operator actions are rate-limited per visitor and the fleet is reset on a schedule. Null otherwise.
   */
  public: null | {
    /**
     * Paused and e-stopped robots and paused dispatch are reset this often
     */
    reset_every_s: number;
  };
  /**
   * Alarm limits, so the console can show them next to live values
   */
  limits: Limit[];
  alarms: Alarm[];
  incidents: Incident[];
  dispatch: DispatchState;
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
export interface DispatchState {
  auto_dispatch: boolean;
  /**
   * Generated order rate multiplier (1 = normal)
   */
  workload: number;
  /**
   * Queued and active tasks, plus those finished in the last 10 minutes
   */
  tasks: Task[];
  /**
   * The most recent commands, newest first
   */
  commands: CommandRecord[];
  chargers: {
    id: string;
    robot_id: string | null;
  }[];
  /**
   * Robots waiting for a free charger, lowest battery first
   */
  charge_queue: string[];
}
/**
 * A unit of work, as the console sees it (WebSocket dispatch messages and the task API). Lifecycle: queued -> assigned (command sent) -> in_progress (robot accepted) -> done | failed | cancelled. A task whose robot faults, goes offline or rejects it goes back to queued.
 */
export interface Task {
  id: string;
  kind: TaskKind;
  priority: TaskPriority;
  status: TaskStatus;
  /**
   * Bumped on every change. Operator actions send the version they saw, so a stale click is refused instead of overwriting someone else's change.
   */
  version: number;
  robot_id: string | null;
  /**
   * Where the work happens (null for CHARGE)
   */
  pickup: Location | null;
  dropoff: Location1;
  /**
   * Seconds of work at the pickup
   */
  work_s: number;
  /**
   * Estimated duration from assignment, set when assigned
   */
  estimate_s: number | null;
  created_at: number;
  assigned_at: number | null;
  started_at: number | null;
  finished_at: number | null;
  /**
   * generator, dispatcher, or an operator name
   */
  created_by: string;
  /**
   * Times it went back to the queue
   */
  requeues: number;
  /**
   * Why it failed, was cancelled or last went back to the queue
   */
  reason: string | null;
}
export interface Location {
  /**
   * Station id or shelf location, e.g. PS-2 or A-R3 @ 14
   */
  label: string;
  /**
   * m, centre of the cell
   */
  x: number;
  /**
   * m
   */
  y: number;
}
/**
 * Where it ends: a pick or pack station, or a charger
 */
export interface Location1 {
  /**
   * Station id or shelf location, e.g. PS-2 or A-R3 @ 14
   */
  label: string;
  /**
   * m, centre of the cell
   */
  x: number;
  /**
   * m
   */
  y: number;
}
export interface CommandRecord {
  id: string;
  robot_id: string;
  kind:
    'ASSIGN_TASK' | 'PAUSE' | 'RESUME' | 'RETURN_TO_DOCK' | 'CANCEL_TASK' | 'ESTOP' | 'CLEAR_ESTOP';
  status: CommandStatus;
  reason: string | null;
  /**
   * Operator name, or dispatcher
   */
  operator: string;
  task_id: string | null;
  issued_at: number;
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
export interface DispatchMessage {
  type: 'dispatch';
  server_time: number;
  dispatch: DispatchState;
}
