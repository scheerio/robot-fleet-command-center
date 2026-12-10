import { useState } from 'react';

const KEY = 'rfcc.publicBannerDismissed';

/**
 * Shown on the shared public demo: everyone online drives the same fleet, so say so, and say
 * why an action might be refused or undone. Dismissed for the rest of the browser session.
 */
export function PublicBanner({ resetEveryS }: { resetEveryS: number }) {
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(KEY) === '1');
  if (dismissed) return null;
  const minutes = Math.round(resetEveryS / 60);
  return (
    <div
      role="note"
      className="flex items-center gap-3 border-b border-accent/40 bg-accent/10 px-4 py-1.5 text-xs"
    >
      <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-bg uppercase">
        Public demo
      </span>
      <span>
        Everyone here shares one simulated fleet. Actions are rate-limited per visitor, and paused
        or e-stopped robots and paused dispatch are reset every {minutes} minutes.
      </span>
      <button
        type="button"
        onClick={() => {
          sessionStorage.setItem(KEY, '1');
          setDismissed(true);
        }}
        className="ml-auto cursor-pointer rounded px-2 py-0.5 text-muted hover:bg-white/10 hover:text-text"
      >
        Dismiss
      </button>
    </div>
  );
}
