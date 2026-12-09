/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * GET /api/audit?limit=N&robot_id=ID&scope=operator|all. Newest first. scope=operator (the default) lists what people did; all adds the dispatcher's and robots' task changes.
 */
export interface AuditLog {
  entries: Entry[];
}
export interface Entry {
  time: number;
  /**
   * e.g. command.issued, task.assigned, alarm.acked
   */
  kind: string;
  /**
   * Operator name, or dispatcher / generator / a robot id
   */
  actor: string;
  robot_id: string | null;
  /**
   * Task, command, alarm or incident id
   */
  ref: string | null;
  summary: string;
}
