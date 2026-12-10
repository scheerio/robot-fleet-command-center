import { useEffect, useRef } from 'react';
import { PIPELINE, SECTIONS } from './about';

interface Props {
  open: boolean;
  onClose: () => void;
  onTour: () => void;
}

/** How it works: the data path, then what each part is built with and why. */
export function AboutDialog({ open, onClose, onTour }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="about-title"
      className="m-auto max-h-[88vh] w-[58rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-border bg-panel p-6 text-text backdrop:bg-black/60"
    >
      <div className="mb-2 flex items-start gap-4">
        <h2 id="about-title" className="text-xl font-semibold">
          About Robot Fleet Command Center
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="ml-auto cursor-pointer rounded px-2 text-xl leading-none text-muted hover:bg-white/10 hover:text-text"
        >
          ×
        </button>
      </div>
      <p className="mb-5 text-sm leading-relaxed text-muted">
        A real-time operations console for a simulated fleet of warehouse robots (tote AMRs and
        humanoids) at a fictional Austin site, ATX-1: a live floor map, alarms and incidents, task
        dispatch, commands with an audit trail, and replay from history. The robots and their faults
        are simulated; the software around them is built the way a real fleet system is.
      </p>

      <ol aria-label="How data flows" className="mb-6 flex items-stretch gap-2">
        {PIPELINE.map((step, i) => (
          <li key={step} className="flex flex-1 items-center gap-2">
            <span className="flex flex-1 items-center justify-center rounded-lg border border-accent/70 bg-bg/60 px-2 py-2.5 text-center text-sm">
              {step}
            </span>
            {i < PIPELINE.length - 1 && (
              <span aria-hidden className="text-muted">
                →
              </span>
            )}
          </li>
        ))}
      </ol>

      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {SECTIONS.map((s) => (
          <section key={s.title} aria-label={s.title}>
            <h3 className="mb-2 text-xs font-semibold tracking-widest text-accent uppercase">
              {s.title}
              {s.where && <span className="tracking-normal normal-case"> · {s.where}</span>}
            </h3>
            <dl className="space-y-2.5">
              {s.items.map((it) => (
                <div key={it.name}>
                  <dt className="text-sm font-semibold">{it.name}</dt>
                  <dd className="text-sm leading-snug text-muted">{it.why}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>

      <p className="mt-6 border-t border-border pt-4 text-xs text-muted">
        Keyboard: everything is reachable with Tab; Escape deselects a robot; arrow keys move chart
        crosshairs; in replay, Space plays or pauses.
      </p>
      <div className="mt-4 flex justify-end gap-2 text-sm">
        <button
          type="button"
          onClick={onTour}
          className="cursor-pointer rounded border border-border px-3 py-1.5 hover:border-accent"
        >
          Take the tour
        </button>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded bg-accent px-3 py-1.5 font-semibold text-bg hover:brightness-110"
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
