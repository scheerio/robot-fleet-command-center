import type { AckRequest } from '../contracts/ack';
import type { CommandRequest } from '../contracts/command-request';
import type { DispatchControlRequest } from '../contracts/dispatch-control';
import type { FaultRequest } from '../contracts/fault';
import type { TaskActionRequest } from '../contracts/task-action';

/** POSTs JSON; resolves to null on success or an error message for the operator. */
async function post(path: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    return data?.error ?? `Server answered ${res.status}`;
  } catch {
    return 'Fleet server unreachable';
  }
}

export const ackAlarm = (id: string, req: AckRequest) =>
  post(`/api/alarms/${encodeURIComponent(id)}/ack`, req);

export const ackIncident = (id: string, req: AckRequest) =>
  post(`/api/incidents/${encodeURIComponent(id)}/ack`, req);

export const injectFault = (req: FaultRequest) => post('/api/demo/faults', req);

export const assignTask = (id: string, req: TaskActionRequest) =>
  post(`/api/tasks/${encodeURIComponent(id)}/assign`, req);

export const cancelTask = (id: string, req: TaskActionRequest) =>
  post(`/api/tasks/${encodeURIComponent(id)}/cancel`, req);

export const sendCommand = (robotId: string, req: CommandRequest) =>
  post(`/api/robots/${encodeURIComponent(robotId)}/commands`, req);

export const controlDispatch = (req: DispatchControlRequest) => post('/api/dispatch', req);
