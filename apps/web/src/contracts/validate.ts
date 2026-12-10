import type { ValidateFunction } from 'ajv';
import type { AuditLog } from './audit';
import type { Replay } from './replay';
import type { RobotHistory } from './history';
import type { FleetKpis } from './kpis';
import type { ServerMessage } from './ws';
import * as compiled from './validators.js';

// Every message from the server is checked against the shared schema before the UI uses it,
// so a contract mismatch shows up as one clear console warning, not a half-drawn robot.
// The validators are compiled from contracts/schemas at build time (scripts/gen-contracts.mjs),
// so nothing is evaluated from strings in the browser.
const validate = compiled.validateServerMessage as ValidateFunction<ServerMessage>;

export function parseServerMessage(raw: string): ServerMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (validate(data)) return data;
  console.warn('fleet: dropped a message that does not match the contract', validate.errors);
  return null;
}

export const isRobotHistory = compiled.isRobotHistory as ValidateFunction<RobotHistory>;
export const isFleetKpis = compiled.isFleetKpis as ValidateFunction<FleetKpis>;
export const isAuditLog = compiled.isAuditLog as ValidateFunction<AuditLog>;
export const isReplay = compiled.isReplay as ValidateFunction<Replay>;
