import { useCallback, useRef, useState } from 'react';
import { isReplay } from '../contracts/validate';
import { ReplayClock, ReplayModel } from './replay';

export interface ReplayPlayer {
  model: ReplayModel;
  clock: ReplayClock;
  /** Robots to highlight (e.g. the ones an alarm or incident was about). */
  focus: ReadonlySet<string>;
}

export interface ReplayRequest {
  from: number;
  to: number;
  /** Where playback starts (defaults to `from`). */
  start?: number;
  focus?: string[];
  /** Start playing right away. */
  autoplay?: boolean;
}

export type ReplayState =
  | { status: 'off' }
  | { status: 'loading'; request: ReplayRequest }
  | { status: 'error'; message: string }
  | { status: 'ready'; player: ReplayPlayer };

/** Loads a window of history for replay (GET /api/replay) and holds the player. */
export function useReplay(): {
  replay: ReplayState;
  open: (req: ReplayRequest) => void;
  close: () => void;
} {
  const [replay, setReplay] = useState<ReplayState>({ status: 'off' });
  const controller = useRef<AbortController | null>(null);

  const open = useCallback((req: ReplayRequest) => {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setReplay({ status: 'loading', request: req });
    const url = `/api/replay?from=${Math.round(req.from)}&to=${Math.round(req.to)}`;
    void (async () => {
      try {
        const res = await fetch(url, { signal: c.signal });
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
          const msg = (body as { error?: string } | null)?.error ?? `Server answered ${res.status}`;
          setReplay({ status: 'error', message: msg });
          return;
        }
        if (!isReplay(body)) {
          console.warn('fleet: replay does not match the contract', isReplay.errors);
          setReplay({ status: 'error', message: 'Unexpected response from the server' });
          return;
        }
        const model = new ReplayModel(body);
        const clock = new ReplayClock(body.from, body.to, req.start ?? body.from);
        if (req.autoplay) clock.play(Date.now());
        setReplay({ status: 'ready', player: { model, clock, focus: new Set(req.focus ?? []) } });
      } catch {
        if (!c.signal.aborted) setReplay({ status: 'error', message: 'Fleet server unreachable' });
      }
    })();
  }, []);

  const close = useCallback(() => {
    controller.current?.abort();
    setReplay({ status: 'off' });
  }, []);

  return { replay, open, close };
}
