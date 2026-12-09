/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * GET /api/replay?from=&to= (Unix ms, at most 30 minutes). Everything needed to replay the floor: each robot's 1 Hz samples as parallel arrays (x[i], y[i], theta[i] and soc[i] belong to t[i]), its state and task as a list of changes, and event markers for the timeline. A robot with no sample for 5 s was offline, as in the live view.
 */
export interface Replay {
  from: number;
  to: number;
  robots: ReplayTrack[];
  /**
   * Oldest first
   */
  markers: ReplayMarker[];
}
export interface ReplayTrack {
  robot_id: string;
  model: 'AMR' | 'HUM';
  /**
   * Sample times, Unix ms (the robot's own clock), ascending
   */
  t: number[];
  x: number[];
  y: number[];
  theta: number[];
  soc: number[];
  /**
   * State and task from each time they changed (the first entry is the first sample)
   */
  changes: ReplayChange[];
}
export interface ReplayChange {
  t: number;
  state: 'IDLE' | 'NAVIGATING' | 'WORKING' | 'CHARGING' | 'PAUSED' | 'FAULT' | 'ESTOP';
  task_id: string | null;
}
export interface ReplayMarker {
  time: number;
  /**
   * alarm: raised, or escalated to red. fault: injected from the demo controls. operator: something a person did (acknowledge, command, assign, cancel, pause dispatch).
   */
  kind: 'alarm' | 'fault' | 'operator';
  /**
   * For alarms
   */
  severity: 'yellow' | 'red' | null;
  /**
   * For alarms
   */
  rule: string | null;
  robot_id: string | null;
  /**
   * Alarm, incident, command or task id
   */
  ref: string | null;
  label: string;
}
