import { useState } from 'react';
import type { FaultRequest } from '../contracts/fault';
import { injectFault } from '../fleet/api';

type Fault = FaultRequest['fault'];

const FAULTS: Array<{ fault: Fault; label: string; zone: boolean }> = [
  { fault: 'MOTOR_OVERHEAT', label: 'Motor overheat', zone: false },
  { fault: 'BATTERY_DEGRADATION', label: 'Battery degradation', zone: false },
  { fault: 'LOCALIZATION_LOSS', label: 'Localization loss', zone: false },
  { fault: 'BUMPER_ESTOP', label: 'Bumper hit (e-stop)', zone: false },
  { fault: 'ROBOT_CRASH', label: 'Robot crash (goes offline)', zone: false },
  { fault: 'AP_FAILURE', label: 'Wi-Fi access point failure', zone: true },
  { fault: 'BLOCKED_AISLE', label: 'Blocked aisle', zone: true },
];
const ZONES = ['A', 'B', 'C', 'D'] as const;

interface Props {
  selectedId: string | null;
}

/** Demo mode only: break something on purpose and watch the console catch it. */
export function DemoControls({ selectedId }: Props) {
  const [fault, setFault] = useState<Fault>('AP_FAILURE');
  const [zone, setZone] = useState<(typeof ZONES)[number] | ''>('');
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spec = FAULTS.find((f) => f.fault === fault)!;
  const target = spec.zone
    ? zone
      ? `zone ${zone}`
      : 'a random zone'
    : (selectedId ?? 'a random robot');

  const inject = async () => {
    setBusy(true);
    const req: FaultRequest = { fault };
    if (spec.zone && zone) req.zone = zone;
    if (!spec.zone && selectedId) req.robot_id = selectedId;
    const err = await injectFault(req);
    setResult(err ? `Failed: ${err}` : `Injected ${spec.label.toLowerCase()} on ${target}`);
    setBusy(false);
  };

  return (
    <details className="relative text-xs">
      <summary className="cursor-pointer list-none rounded border border-border px-2 py-1 text-muted hover:text-text">
        Demo: inject fault ▾
      </summary>
      <div className="absolute right-0 z-10 mt-1 w-72 rounded-lg border border-border bg-panel p-3 shadow-xl">
        <label className="mb-2 block">
          <span className="mb-1 block text-muted">Fault</span>
          <select
            value={fault}
            onChange={(e) => setFault(e.target.value as Fault)}
            className="w-full rounded border border-border bg-bg px-1.5 py-1"
          >
            {FAULTS.map((f) => (
              <option key={f.fault} value={f.fault}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        {spec.zone ? (
          <label className="mb-2 block">
            <span className="mb-1 block text-muted">Zone</span>
            <select
              value={zone}
              onChange={(e) => setZone(e.target.value as typeof zone)}
              className="w-full rounded border border-border bg-bg px-1.5 py-1"
            >
              <option value="">Random</option>
              {ZONES.map((z) => (
                <option key={z} value={z}>
                  Zone {z}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="mb-2 text-muted">
            Target: <span className="font-mono text-text">{target}</span>
            {!selectedId && ' (select a robot to choose)'}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void inject()}
          className="w-full cursor-pointer rounded bg-accent px-2 py-1 font-medium text-bg disabled:opacity-50"
        >
          Inject on {target}
        </button>
        {result && (
          <p role="status" className="mt-2 text-muted">
            {result}
          </p>
        )}
      </div>
    </details>
  );
}
