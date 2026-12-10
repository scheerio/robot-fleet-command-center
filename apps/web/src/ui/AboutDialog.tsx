import { useEffect, useRef } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  onTour: () => void;
}

/** What this is and how it works, in one screen. */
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
      className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-panel p-5 text-xs leading-relaxed text-text backdrop:bg-black/60"
    >
      <h2 id="about-title" className="mb-1 text-base font-semibold">
        Robot Fleet Command Center
      </h2>
      <p className="mb-3 text-muted">
        A real-time operations console for a simulated fleet of warehouse robots at a fictional
        Austin site, ATX-1. A portfolio project: the robots, the site and the incidents are all
        simulated.
      </p>

      <h3 className="mb-1 font-semibold">How it works</h3>
      <ul className="mb-3 list-disc space-y-1 pl-5">
        <li>
          <b>Simulator</b> (Python): tote AMRs and humanoids drive, work, charge and fail, each
          reporting telemetry once a second over <b>MQTT</b>.
        </li>
        <li>
          <b>Fleet server</b> (Go): ingests telemetry, runs the alarm rules, dispatches tasks with
          conflict rules, sends commands with acknowledgements and timeouts, and pushes changes to
          consoles over a <b>WebSocket</b> every 100 ms.
        </li>
        <li>
          <b>TimescaleDB</b> keeps the history behind the charts, KPIs, audit log and replay.
        </li>
        <li>
          <b>This console</b> (React and canvas) draws the floor at 60 fps. Every message is checked
          against the same JSON Schema contracts the Go and Python code use.
        </li>
      </ul>

      <h3 className="mb-1 font-semibold">Keyboard</h3>
      <ul className="mb-4 list-disc space-y-1 pl-5">
        <li>Fleet table rows, alarm rows and every control are reachable with Tab.</li>
        <li>Escape deselects the robot. In a chart, arrow keys move the crosshair.</li>
        <li>In replay, Space plays or pauses and arrow keys step through time.</li>
      </ul>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onTour}
          className="cursor-pointer rounded border border-border px-3 py-1 hover:border-accent"
        >
          Take the tour
        </button>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded bg-accent px-3 py-1 font-semibold text-bg hover:brightness-110"
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
