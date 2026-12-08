import { useEffect, useState } from 'react';
import { describe, type Connection, type ServerStatus } from './status';

const POLL_MS = 2000;

/** M0 placeholder: proves the browser → Go server → MQTT → simulator chain works end to end. */
export default function App() {
  const [conn, setConn] = useState<Connection>({ kind: 'connecting' });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      try {
        const res = await fetch('/api/status');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const status = (await res.json()) as ServerStatus;
        if (!cancelled) setConn({ kind: 'up', status });
      } catch (err) {
        if (!cancelled) {
          setConn({ kind: 'down', error: err instanceof Error ? err.message : String(err) });
        }
      }
      if (!cancelled) setNow(Date.now());
    }
    void poll();
    const id = window.setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  const healthy =
    conn.kind === 'up' && conn.status.mqtt === 'connected' && conn.status.robotsSeen > 0;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-8 font-sans">
      <h1 className="text-2xl font-semibold">Robot Fleet Command Center</h1>
      <p className="text-muted">Site ATX-1 · Milestone 0: end-to-end check</p>
      <p
        role="status"
        className="flex items-center gap-2 rounded-md border border-border bg-panel px-4 py-3 font-mono text-sm"
      >
        <span aria-hidden className={healthy ? 'text-ok' : 'text-warn'}>
          ●
        </span>
        {describe(conn, now)}
      </p>
    </main>
  );
}
