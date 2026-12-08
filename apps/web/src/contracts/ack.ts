/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * Body of POST /api/alarms/{id}/ack and POST /api/incidents/{id}/ack. The operator name goes into the audit trail; it is not authentication.
 */
export interface AckRequest {
  operator: string;
}
