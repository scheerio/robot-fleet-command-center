/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */

/**
 * Demo-mode fault injection. Console -> server as POST /api/demo/faults; server -> simulator on MQTT topic fleet/atx1/sim/faults (QoS 1). Robot faults pick a random robot if robot_id is omitted; zone faults pick a random storage zone if zone is omitted.
 */
export interface FaultRequest {
  fault:
    | 'MOTOR_OVERHEAT'
    | 'BATTERY_DEGRADATION'
    | 'LOCALIZATION_LOSS'
    | 'BLOCKED_AISLE'
    | 'AP_FAILURE'
    | 'BUMPER_ESTOP'
    | 'ROBOT_CRASH';
  robot_id?: string;
  zone?: 'A' | 'B' | 'C' | 'D';
}
