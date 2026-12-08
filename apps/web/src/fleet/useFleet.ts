import { useEffect, useMemo, useState } from 'react';
import { parseServerMessage } from '../contracts/validate';
import { FleetStore } from './store';

export type Connection = 'connecting' | 'live' | 'reconnecting';

/** How often React views refresh. The map animates every frame on its own. */
const UI_REFRESH_MS = 250;

/**
 * Connects to the fleet server's WebSocket and keeps a FleetStore up to date.
 * Reconnects with exponential backoff (1 s → 10 s); each reconnect starts from a new snapshot.
 */
export function useFleet(): {
  store: FleetStore;
  connection: Connection;
  uiVersion: number;
  /** Wall-clock time of the last UI refresh, for "updated 2 s ago" labels. */
  now: number;
} {
  const store = useMemo(() => new FleetStore(), []);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [uiVersion, setUiVersion] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let backoff = 1000;
    let stopped = false;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      ws.onopen = () => {
        backoff = 1000;
        setConnection('live');
      };
      ws.onmessage = (e: MessageEvent<string>) => {
        const msg = parseServerMessage(e.data);
        if (msg) store.apply(msg, Date.now());
      };
      ws.onclose = () => {
        if (stopped) return;
        setConnection('reconnecting');
        retry = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 10_000);
      };
    };
    connect();

    let shown = -1;
    const refresh = window.setInterval(() => {
      if (store.version !== shown) {
        shown = store.version;
        setUiVersion(shown);
      }
      setNow(Date.now());
    }, UI_REFRESH_MS);

    return () => {
      stopped = true;
      clearTimeout(retry);
      window.clearInterval(refresh);
      ws?.close();
    };
  }, [store]);

  return { store, connection, uiVersion, now };
}
