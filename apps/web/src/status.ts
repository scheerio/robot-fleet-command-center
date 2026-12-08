/** What the fleet server reports at GET /api/status (M0 smoke check; replaced by the WebSocket in M1). */
export interface ServerStatus {
  status: 'ok';
  mqtt: 'connected' | 'disconnected';
  robotsSeen: number;
  /** Unix ms of the last telemetry message, or null if none yet. */
  lastTelemetryAt: number | null;
}

export type Connection =
  { kind: 'connecting' } | { kind: 'down'; error: string } | { kind: 'up'; status: ServerStatus };

/** One line describing the end-to-end chain: browser → server → broker → robots. */
export function describe(c: Connection, now: number): string {
  if (c.kind === 'connecting') return 'Connecting to the fleet server…';
  if (c.kind === 'down') return `Fleet server unreachable (${c.error})`;
  const s = c.status;
  if (s.mqtt !== 'connected') return 'Fleet server up · MQTT broker disconnected';
  if (s.lastTelemetryAt === null) return 'Fleet server up · broker connected · no robots yet';
  const ageSec = Math.max(0, Math.round((now - s.lastTelemetryAt) / 1000));
  const robots = `${s.robotsSeen} robot${s.robotsSeen === 1 ? '' : 's'}`;
  return `Connected · ${robots} reporting · last telemetry ${ageSec}s ago`;
}
