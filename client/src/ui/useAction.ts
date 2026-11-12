import { useState } from 'react';
import { apiPost } from '../store';

/** One POST at a time from a panel: `run` sends it, `busy` disables the buttons, `error` shows what the server said. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (path: string, body: unknown = {}): Promise<boolean> => {
    setBusy(true);
    setError('');
    const r = await apiPost(path, body);
    setBusy(false);
    if (!r.ok) setError(r.error || `Failed (${r.status})`);
    return r.ok;
  };
  return { busy, error, setError, run };
}
