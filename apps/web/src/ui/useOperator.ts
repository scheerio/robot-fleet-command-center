import { createElement, useEffect, useState, type ReactElement } from 'react';
import { OperatorDialog } from './OperatorDialog';

const KEY = 'rfcc.operator';
const CHANGED = 'rfcc:operator';

/**
 * The operator's name for the audit trail, remembered in this browser. Not authentication.
 * Every panel that acts reads the same name; saving it in one updates the others.
 */
export function useOperator(): [string | null, (name: string) => void] {
  const [name, setName] = useState<string | null>(() => localStorage.getItem(KEY));
  useEffect(() => {
    const sync = () => setName(localStorage.getItem(KEY));
    window.addEventListener(CHANGED, sync);
    window.addEventListener('storage', sync); // another tab
    return () => {
      window.removeEventListener(CHANGED, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const save = (n: string) => {
    localStorage.setItem(KEY, n);
    setName(n);
    window.dispatchEvent(new Event(CHANGED));
  };
  return [name, save];
}

/**
 * Runs operator actions under the operator's name, asking for it first if this browser doesn't
 * know it yet. Render `dialog` somewhere in the component.
 */
export function useActAs(): {
  operator: string | null;
  act: (fn: (operator: string) => void) => void;
  dialog: ReactElement;
} {
  const [operator, setOperator] = useOperator();
  const [pending, setPending] = useState<((operator: string) => void) | null>(null);
  const act = (fn: (operator: string) => void) => {
    if (operator) fn(operator);
    else setPending(() => fn);
  };
  const dialog = createElement(OperatorDialog, {
    open: pending !== null,
    onCancel: () => setPending(null),
    onSave: (name: string) => {
      setOperator(name);
      const fn = pending;
      setPending(null);
      fn?.(name);
    },
  });
  return { operator, act, dialog };
}
