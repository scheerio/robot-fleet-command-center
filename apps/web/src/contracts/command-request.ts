/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

export type OperatorCommand =
  'PAUSE' | 'RESUME' | 'RETURN_TO_DOCK' | 'CANCEL_TASK' | 'ESTOP' | 'CLEAR_ESTOP';

/**
 * Body of POST /api/robots/{id}/commands. CLEAR_ESTOP also needs confirm set to the robot id, typed by the operator.
 */
export interface CommandRequest {
  /**
   * Who is acting, for the audit log (not authentication)
   */
  operator: string;
  command: OperatorCommand;
  confirm?: string;
}
