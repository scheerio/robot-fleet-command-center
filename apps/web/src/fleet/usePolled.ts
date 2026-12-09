import { useEffect, useState } from 'react';
import type { ValidateFunction } from 'ajv';

export interface Polled<T> {
  data: T | null;
  /** A request is in flight; `data` is the previous result (shown dimmed, never blanked). */
  loading: boolean;
  error: string | null;
}

/**
 * GETs `url` now and every `everyMs`, validating the response against its contract. When the
 * URL changes (another robot or range) the old data stays until the new data arrives, so the
 * view never flashes empty. `url = null` pauses.
 */
export function usePolled<T>(
  url: string | null,
  validate: ValidateFunction<T>,
  everyMs: number,
): Polled<T> {
  const [state, setState] = useState<Polled<T>>({ data: null, loading: false, error: null });

  useEffect(() => {
    if (!url) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const load = async () => {
      setState((s) => ({ ...s, loading: true }));
      let error: string | null = null;
      let data: T | null = null;
      try {
        const res = await fetch(url, { signal: controller.signal });
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
          error = (body as { error?: string } | null)?.error ?? `Server answered ${res.status}`;
        } else if (validate(body)) {
          data = body;
        } else {
          console.warn('fleet: response does not match the contract', url, validate.errors);
          error = 'Unexpected response from the server';
        }
      } catch {
        if (controller.signal.aborted) return;
        error = 'Fleet server unreachable';
      }
      if (stopped) return;
      setState((s) => ({ data: data ?? s.data, loading: false, error }));
      timer = setTimeout(() => void load(), everyMs);
    };
    void load();

    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, validate, everyMs]);

  return state;
}
