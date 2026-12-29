// Pure view logic for the page: whose card it is, helper badges, where a tooltip goes.
import { MAX_WAKES, type Assignment, type BallparkState, type Card, type Job, type Terminal } from '@bb/shared';

/** The manager job a player is working, if he is on one. */
export function jobForPlayer(state: Pick<BallparkState, 'jobs' | 'assignments'>, playerId: string): Job | undefined {
  const a = state.assignments.find((x) => x.playerId === playerId);
  if (a?.source !== 'manager' || !a.sessionId.startsWith('job:')) return undefined;
  const id = a.sessionId.slice(4);
  return state.jobs.find((j) => j.id === id);
}

const surname = (name: string) => name.trim().split(/\s+/).pop() ?? name;

/** "Helper of #27 Adames · Explore" for a subagent player; undefined for a top-level one. */
export function helperBadge(state: Pick<BallparkState, 'roster' | 'assignments'>, a: Assignment):
  { parentId: string | undefined; text: string } | undefined {
  if (!a.parentSessionId) return undefined;
  const type = a.agentType || 'subagent';
  const parent = state.assignments.find((x) => x.sessionId === a.parentSessionId);
  const p = parent && state.roster.find((r) => r.id === parent.playerId);
  if (!p) return { parentId: undefined, text: `Helper · ${type}` };
  return { parentId: p.id, text: `Helper of #${p.number} ${surname(p.name)} · ${type}` };
}

/** Whose card it is: the player, the folder, and what the job is. */
export function cardHead(state: Pick<BallparkState, 'roster' | 'assignments' | 'jobs'>, c: Card):
  { who: string; where: string; what: string; helper?: string } {
  const lead = state.assignments.find((a) => a.sessionId === (c.jobId ? 'job:' + c.jobId : c.sessionId));
  const job = state.jobs.find((j) => j.id === c.jobId);
  const p = state.roster.find((r) => r.id === c.playerId);
  const asks = c.helper && state.assignments.find((a) => a.playerId === c.playerId);
  const folder = (job?.cwd ?? lead?.cwd ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '';
  return { who: p ? `#${p.number} ${surname(p.name)}` : 'No player free', where: [folder, c.jobId ? '' : 'terminal'].filter(Boolean).join(' · '),
    what: job?.task ?? (lead?.label || lead?.goal || ''),
    ...(asks ? { helper: helperBadge(state, asks)?.text ?? 'One of his helpers asks' } : {}) };
}

/** Why a message to a terminal session doesn't go out right away; empty when it does. */
export function deliveryNote(t: Terminal | undefined): string {
  if (t && t.wakes >= MAX_WAKES) {
    return `Claude Code takes ${MAX_WAKES} messages in a row. Type something in that terminal, then the next one goes out.`;
  }
  return t?.waiting ? '' : "It can't take a message right now. Yours goes out at the end of its next turn.";
}

/** The message the job form shows for a refused start. */
export function startErrorText(status: number, message: string): string {
  if (message) return message;
  return status === 409 ? "Bullpen's full" : `Start failed (${status})`;
}

const GAP = 16, MARGIN = 8;

export interface Rect { left: number; top: number; right: number; bottom: number }

/**
 * Where a w x h tooltip goes for a cursor at (x, y): centred above it, clamped to the viewport, and moved above any
 * of the `avoid` rectangles (the HUD legend and title) it would cover.
 */
export function tipPosition(x: number, y: number, w: number, h: number, vw: number, vh: number,
  avoid: readonly Rect[]): { left: number; top: number } {
  let left = Math.min(Math.max(MARGIN, x - w / 2), Math.max(MARGIN, vw - w - MARGIN));
  let top = y - h - GAP;
  if (top < MARGIN) top = y + GAP; // no room above: drop below the cursor
  top = Math.min(Math.max(MARGIN, top), Math.max(MARGIN, vh - h - MARGIN));
  for (const r of avoid) {
    const hit = left < r.right && left + w > r.left && top < r.bottom && top + h > r.top;
    if (hit) top = r.top - h - MARGIN >= MARGIN ? r.top - h - MARGIN : r.bottom + MARGIN;
  }
  left = Math.min(left, Math.max(MARGIN, vw - w - MARGIN));
  return { left, top };
}
