/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * Body of POST /api/tasks/{id}/assign (robot_id required) and POST /api/tasks/{id}/cancel. version is the task version the operator saw.
 */
export interface TaskActionRequest {
  /**
   * Who is acting, for the audit log (not authentication)
   */
  operator: string;
  version: number;
  robot_id?: string;
}
