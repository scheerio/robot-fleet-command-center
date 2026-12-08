import { describe as suite, expect, it } from 'vitest';
import { describe, type ServerStatus } from './status';

const up = (s: Partial<ServerStatus>) => ({
  kind: 'up' as const,
  status: {
    status: 'ok' as const,
    mqtt: 'connected' as const,
    robotsSeen: 1,
    lastTelemetryAt: 1000,
    ...s,
  },
});

suite('describe', () => {
  it('reports each link in the chain', () => {
    expect(describe({ kind: 'connecting' }, 0)).toMatch(/Connecting/);
    expect(describe({ kind: 'down', error: 'HTTP 502' }, 0)).toBe(
      'Fleet server unreachable (HTTP 502)',
    );
    expect(describe(up({ mqtt: 'disconnected' }), 0)).toMatch(/broker disconnected/);
    expect(describe(up({ lastTelemetryAt: null, robotsSeen: 0 }), 0)).toMatch(/no robots yet/);
  });

  it('shows robot count and telemetry age', () => {
    expect(describe(up({ robotsSeen: 1, lastTelemetryAt: 1000 }), 3400)).toBe(
      'Connected · 1 robot reporting · last telemetry 2s ago',
    );
    expect(describe(up({ robotsSeen: 30 }), 1000)).toMatch(/30 robots reporting/);
  });
});
