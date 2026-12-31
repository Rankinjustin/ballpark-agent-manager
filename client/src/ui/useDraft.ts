import { useState } from 'react';

/**
 * Text the owner is writing. It stays until it is sent or cleared: a panel can close, a card can leave for a while and the page can load
 * again in between. It is gone with the browser tab.
 */
export function useDraft(key: string, first = ''): [string, (text: string) => void] {
  const name = 'draft:' + key;
  const [text, setText] = useState(() => { try { return sessionStorage.getItem(name) ?? first; } catch { return first; } });
  return [text, (t) => {
    setText(t);
    try { if (t) sessionStorage.setItem(name, t); else sessionStorage.removeItem(name); } catch { /* storage blocked: it lasts as long as the panel */ }
  }];
}
