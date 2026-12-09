import Ajv2020 from 'ajv/dist/2020';
import telemetrySchema from '../../../../contracts/schemas/telemetry.schema.json';
import wsSchema from '../../../../contracts/schemas/ws.schema.json';
import historySchema from '../../../../contracts/schemas/history.schema.json';
import kpisSchema from '../../../../contracts/schemas/kpis.schema.json';
import type { RobotHistory } from './history';
import type { FleetKpis } from './kpis';
import type { ServerMessage } from './ws';

// Every message from the server is checked against the shared schema before the UI uses it,
// so a contract mismatch shows up as one clear console warning, not a half-drawn robot.
const ajv = new Ajv2020();
ajv.addSchema(telemetrySchema); // resolves ws.schema.json's $ref to telemetry.schema.json
const validate = ajv.compile<ServerMessage>(wsSchema);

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

export const isRobotHistory = ajv.compile<RobotHistory>(historySchema);
export const isFleetKpis = ajv.compile<FleetKpis>(kpisSchema);
