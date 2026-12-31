import { create } from 'zustand';
import type { BallparkState } from '@bb/shared';

/** `selected` is a player's id, the key of a job (`job:<id>`) or session that has no player, or one of these panels. */
export const NEW_JOB = 'new-job';
export const ALL_WORK = 'all-work';
export const projectKey = (id: string) => 'project:' + id;
export const NEW_PROJECT = projectKey('');

export interface BallparkStore {
  state: BallparkState | null;
  selected: string | null;
  select(id: string | null): void;
}

export const useBallpark = create<BallparkStore>()((set) => ({
  state: null,
  selected: null,
  select: (id) => set({ selected: id }),
}));

// Dev-only handle for screenshot and end-to-end scripts (select a player, read the state).
if (import.meta.env.DEV) Object.assign(window, { __ballpark: useBallpark });

export const useConnection = create<{ connected: boolean }>()(() => ({ connected: false }));

declare global { interface Window { __BALLPARK_TOKEN__?: string; __BALLPARK_SPORT__?: string } }

/** fetch() for /api/* routes: adds the per-start token header the Vite plugin injected into the page. */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Ballpark-Token', window.__BALLPARK_TOKEN__ ?? '');
  return fetch(path, { ...init, headers });
}

/** POST JSON to an /api route; resolves with the status and the server's error text (empty when ok). */
export async function apiPost(path: string, body: unknown = {}): Promise<{ ok: boolean; status: number; error: string;
  data: unknown }> {
  try {
    const r = await apiFetch(path, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body) });
    let data: unknown = null;
    try { data = await r.json(); } catch { /* empty body */ }
    const error = r.ok ? '' : String((data as { error?: unknown } | null)?.error ?? '');
    return { ok: r.ok, status: r.status, error, data };
  } catch (e) {
    return { ok: false, status: 0, error: 'Server unreachable: ' + (e as Error).message, data: null };
  }
}

/** The player under the mouse, for the hover tooltip (screen position in CSS pixels). */
export interface HoverInfo { id: string; x: number; y: number }
export const useHover = create<{ hover: HoverInfo | null }>()(() => ({ hover: null }));

let started = false;

const RELOADED_AT = 'ballpark-token-reload';

/**
 * True when the server refuses our token (it makes a new one on every start) and the page is reloading: only a page
 * load hands out the new token. At most one reload per 10 s, so a server that keeps refusing can't loop the page.
 */
async function reloadIfTokenStale(): Promise<boolean> {
  let r: Response;
  try { r = await apiFetch('/state'); } catch { return false; } // server down: keep backing off
  if (r.status !== 401) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) < 10_000) return false;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch { /* storage blocked: reload anyway */ }
  location.reload();
  return true;
}

/**
 * Opens the /ws feed and keeps it open, reconnecting with backoff (0.5 s doubling to 8 s). After a server restart
 * the old token is refused, so the page reloads itself to pick up the new one.
 */
export function connectBallpark(): void {
  if (started) return;
  started = true;
  let delay = 500;
  const retry = () => {
    setTimeout(open, delay);
    delay = Math.min(8000, delay * 2);
  };
  const open = () => {
    // Browsers can't set headers on a WebSocket, so the token goes in the query.
    const token = encodeURIComponent(window.__BALLPARK_TOKEN__ ?? '');
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${token}`);
    ws.onopen = () => { delay = 500; useConnection.setState({ connected: true }); };
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(String(e.data)) as { type?: string; state?: BallparkState };
        if (msg.type !== 'state' || !msg.state) return;
        // The other sport is on: this page knows neither its players nor its places, so it loads again.
        if (msg.state.sport && msg.state.sport !== (window.__BALLPARK_SPORT__ ?? 'baseball')) location.reload();
        else useBallpark.setState({ state: msg.state });
      } catch { /* ignore malformed frames */ }
    };
    ws.onclose = () => {
      useConnection.setState({ connected: false });
      void reloadIfTokenStale().then((reloading) => { if (!reloading) retry(); });
    };
    ws.onerror = () => ws.close();
  };
  open();
}
