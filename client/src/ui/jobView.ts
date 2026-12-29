// Pure view logic for manager jobs: which buttons a job's panel shows, dugout counts, helper badges.
import type { Assignment, BallparkState, DugoutItem, Job } from '@bb/shared';

export type JobAction = 'talk' | 'pull' | 'answer' | 'safe' | 'out' | 'resume';

const ACTIONS: Record<Job['phase'], JobAction[]> = {
  starting: ['talk', 'pull'],
  running: ['talk', 'pull'],
  dugout: ['answer', 'pull'],
  umpire: ['safe', 'out'],
  trainer: ['resume', 'pull'],
  safe: [],
  pulled: [],
};

/** The controls a job's side panel offers in its current phase. */
export function jobActions(job: Job): JobAction[] {
  return ACTIONS[job.phase];
}

/** Dugout items still waiting for the owner's answer. Only a job in the dugout phase can be waiting. */
export function openItems(job: Job): DugoutItem[] {
  return job.phase === 'dugout' ? job.dugout.filter((d) => d.answer === undefined) : [];
}

/** How many dugout items wait on the owner. */
export function openDugoutCount(state: Pick<BallparkState, 'jobs'> | null | undefined): number {
  return (state?.jobs ?? []).reduce((n, j) => n + openItems(j).length, 0);
}

/** The player whose oldest open dugout item has waited longest (where the HUD count flies to). */
export function firstOpenDugoutPlayer(state: Pick<BallparkState, 'jobs'>): string | undefined {
  let best: { at: number; playerId: string } | undefined;
  for (const j of state.jobs) {
    for (const d of openItems(j)) if (!best || d.createdAt < best.at) best = { at: d.createdAt, playerId: j.playerId };
  }
  return best?.playerId;
}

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
