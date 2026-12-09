/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * PICK: humanoid picks items at a shelf and takes them to a pick station. MOVE_TOTE: AMR takes a tote from a shelf to a pack station. CHARGE: created by the dispatcher.
 */
export type TaskKind = 'PICK' | 'MOVE_TOTE' | 'CHARGE';
export type TaskPriority = 'P1' | 'P2' | 'P3';
export type TaskStatus = 'queued' | 'assigned' | 'in_progress' | 'done' | 'failed' | 'cancelled';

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
