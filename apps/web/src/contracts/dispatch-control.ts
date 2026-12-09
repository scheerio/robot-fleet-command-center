/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * Body of POST /api/dispatch: pause or resume auto-dispatch, and (demo mode only) scale the generated workload.
 */
export interface DispatchControlRequest {
  /**
   * Who is acting, for the audit log (not authentication)
   */
  operator: string;
  auto_dispatch?: boolean;
  /**
   * Demo only: multiplier on the generated order rate (1 = normal)
   */
  workload?: number;
}
