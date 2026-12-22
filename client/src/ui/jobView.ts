// Pure view logic for manager jobs: which buttons a job's panel shows, dugout counts, helper badges.
import { forManager } from '@bb/shared';
import type { Assignment, BallparkState, DugoutItem, Job, LineupJob, TeamGoal } from '@bb/shared';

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

/** Dugout items still waiting for an answer, from the manager agent or the owner. Only a job in the dugout phase can be waiting. */
export function openItems(job: Job): DugoutItem[] {
  return job.phase === 'dugout' ? job.dugout.filter((d) => d.answer === undefined) : [];
}

type Jobs = Pick<BallparkState, 'jobs' | 'goal'>;

/** The open items of a job that the owner has to answer; the rest are the manager agent's. */
export function ownerItems(state: Jobs, job: Job): DugoutItem[] {
  return openItems(job).filter((d) => !forManager(state.goal, job, d));
}

/** What the manager needs from the owner right now, as his speech bubble; undefined when nothing. */
export function goalWaits(goal: TeamGoal | undefined): string | undefined {
  if (!goal) return undefined;
  if (goal.phase === 'broken') return "I'm hurt, Boss!";
  if (goal.phase === 'review') return 'All done, Boss!';
  if (goal.phase !== 'active') return undefined;
  if (goal.notes.some((n) => n.open)) return 'Question, Boss?';
  return goal.lineup.some((l) => !l.approved) ? 'Lineup OK?' : undefined;
}

export function phaseText(goal: TeamGoal): string {
  switch (goal.phase) {
    case 'review': return 'Finished: your call';
    case 'accepted': return 'Goal accepted';
    case 'broken': return 'The manager broke down';
    case 'stopped': return 'Stopped';
    default: return goalWaits(goal) ? 'Waiting for you' : goal.lineup.length ? 'Working' : 'Planning';
  }
}

/** Where a lineup job stands, in a few words. */
export function lineupStatus(l: LineupJob, job: Job | undefined): string {
  if (!job) return !l.approved ? 'new' : l.assigned ? 'waiting its turn' : 'approved';
  if (job.phase === 'umpire') return l.lastCheck ? `check ${l.lastCheck.state}` : 'finished, being checked';
  if (job.phase === 'safe') return l.check ? 'safe, check passed' : 'safe';
  if (job.phase === 'trainer' && job.error === 'stopped by the owner') return 'stopped';
  return { starting: 'working', running: 'working', dugout: 'talking', trainer: 'broke down', pulled: 'pulled' }[job.phase];
}

/** Everything waiting on the owner: dugout items plus the manager's own request. */
export function openDugoutCount(state: Jobs | null | undefined): number {
  return (state?.jobs ?? []).reduce((n, j) => n + ownerItems(state!, j).length, goalWaits(state?.goal) ? 1 : 0);
}

/** The player whose oldest open dugout item has waited longest (where the HUD count flies to). */
export function firstOpenDugoutPlayer(state: Jobs): string | undefined {
  let best: { at: number; playerId: string } | undefined;
  for (const j of state.jobs) {
    for (const d of ownerItems(state, j)) if (!best || d.createdAt < best.at) best = { at: d.createdAt, playerId: j.playerId };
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
