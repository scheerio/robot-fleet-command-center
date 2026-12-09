import { useEffect, useRef, useState } from 'react';

interface Props {
  open: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
}

/** Asked once, the first time the operator acknowledges, assigns or commands something. */
export function OperatorDialog({ open, onSave, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const name = value.trim();
  return (
    <dialog
      ref={ref}
      onCancel={onCancel}
      aria-labelledby="operator-title"
      className="m-auto w-80 rounded-lg border border-border bg-panel p-4 text-text backdrop:bg-black/60"
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (name) onSave(name);
        }}
      >
        <h2 id="operator-title" className="mb-1 text-sm font-semibold">
          Who's at the console?
        </h2>
        <p className="mb-3 text-xs text-muted">
          Your name goes into the audit trail with every action you take. Asked once.
        </p>
        <label className="mb-3 block text-xs">
          <span className="mb-1 block text-muted">Operator name</span>
          <input
            autoFocus
            maxLength={40}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-full rounded border border-border bg-bg px-2 py-1 text-sm"
          />
        </label>
        <div className="flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded px-3 py-1 text-muted hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name}
            className="cursor-pointer rounded bg-accent px-3 py-1 font-medium text-bg disabled:cursor-not-allowed disabled:opacity-50"
          >
            Save and continue
          </button>
        </div>
      </form>
    </dialog>
  );
}
