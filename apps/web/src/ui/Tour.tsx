import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TourStep } from './tourSteps';

const PAD = 6;
const CARD_W = 320;

/**
 * Highlights one part of the console at a time with a short explanation. Keyboard: the card
 * takes focus on every step; Enter or → for next, ← for back, Escape to leave.
 */
export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[i]!;
  const last = i === steps.length - 1;

  useLayoutEffect(() => {
    const measure = () =>
      setRect(
        document.querySelector(`[data-tour="${step.target}"]`)?.getBoundingClientRect() ?? null,
      );
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [step.target]);

  useEffect(() => cardRef.current?.focus(), [i]);

  const next = () => (last ? onClose() : setI(i + 1));
  const back = () => setI(Math.max(0, i - 1));

  // Put the card beside the highlighted area: below it if there's room, otherwise above, and
  // inside the window either way.
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = 16;
  let top = 16;
  if (rect) {
    left = Math.min(Math.max(16, rect.left), vw - CARD_W - 16);
    top = rect.bottom + PAD + 200 < vh ? rect.bottom + PAD + 8 : Math.max(16, rect.top - PAD - 208);
    if (rect.height > vh * 0.6) top = rect.top + 16; // a tall panel: inside its top edge
  }

  return (
    <div className="fixed inset-0 z-50" aria-live="polite">
      {/* The dimmed page with a clear window around the current part (a big box-shadow). */}
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-lg ring-2 ring-accent transition-all duration-200"
          style={{
            left: rect.left - PAD,
            top: rect.top - PAD,
            width: rect.width + 2 * PAD,
            height: rect.height + 2 * PAD,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.6)',
          }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-black/60" />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowRight') next();
          else if (e.key === 'ArrowLeft') back();
        }}
        className="fixed rounded-lg border border-accent bg-panel p-4 text-xs text-text shadow-2xl outline-none"
        style={{ left, top, width: CARD_W }}
      >
        <p className="mb-1 text-muted">
          {i + 1} of {steps.length}
        </p>
        <h2 id="tour-title" className="mb-1.5 text-sm font-semibold">
          {step.title}
        </h2>
        <p className="mb-3 leading-relaxed">{step.body}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded px-2 py-1 text-muted hover:bg-white/10 hover:text-text"
          >
            Skip tour
          </button>
          <span className="ml-auto" />
          {i > 0 && (
            <button
              type="button"
              onClick={back}
              className="cursor-pointer rounded border border-border px-2.5 py-1 hover:border-accent"
            >
              Back
            </button>
          )}
          <button
            type="button"
            onClick={next}
            className="cursor-pointer rounded bg-accent px-2.5 py-1 font-semibold text-bg hover:brightness-110"
          >
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
