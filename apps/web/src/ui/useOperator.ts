import { useState } from 'react';

const KEY = 'rfcc.operator';

/** The operator's name for the audit trail, remembered in this browser. Not authentication. */
export function useOperator(): [string | null, (name: string) => void] {
  const [name, setName] = useState<string | null>(() => localStorage.getItem(KEY));
  const save = (n: string) => {
    localStorage.setItem(KEY, n);
    setName(n);
  };
  return [name, save];
}
