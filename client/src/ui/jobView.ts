// Pure view logic for the page: whose card it is, helper badges, where a tooltip goes.
import { MAX_WAKES, projectOf, sameRepo, type Assignment, type BallparkState, type Card, type Issue, type Job, type Project, type Terminal } from '@bb/shared';
import { SPORT } from '../scene/sport';

export interface Earlier { key: string; title: string; folder: string; at: number; project?: Project }

/** Dismissed jobs and closed terminal sessions that can go on, latest first. One entry per session, none that is open again. */
export function earlierWork(s: Pick<BallparkState, 'jobs' | 'terminals' | 'projects'>): Earlier[] {
  const terminals = Object.entries(s.terminals ?? {});
  const open = new Set(terminals.filter(([, t]) => !t.ended).map(([sid]) => sid));
  const jobs = new Set(s.jobs.map((j) => j.sessionId));
  return [
    // Without a session he never got to work, but his copy can still be there.
    ...s.jobs.filter((j) => j.phase === 'resting' && (j.sessionId ? !open.has(j.sessionId) : j.copy))
      .map((j) => ({ key: 'job:' + j.id, title: j.task, folder: folderName(j.cwd), at: j.updatedAt, project: projectOf(s.projects, j) })),
    ...terminals.filter(([sid, t]) => t.ended && t.title && t.cwd && !jobs.has(sid))
      .map(([sid, t]) => ({ key: sid, title: t.title!, folder: folderName(t.cwd!), at: t.updatedAt, project: projectOf(s.projects, t) })),
  ].sort((a, b) => b.at - a.at);
}

/** Every project with its players at work and its earlier work, then what is in other folders. Helpers are with their lead. */
export function workByProject(s: Pick<BallparkState, 'jobs' | 'terminals' | 'projects' | 'assignments'>):
  { project?: Project; live: Assignment[]; earlier: Earlier[] }[] {
  const jobs = new Map(s.jobs.map((j) => ['job:' + j.id, j]));
  const live = s.assignments.filter((a) => !a.parentSessionId).map((a) => ({ a, project: projectOf(s.projects, jobs.get(a.sessionId) ?? a) }));
  const earlier = earlierWork(s);
  return [...(s.projects ?? []), undefined].map((project) => ({ project, live: live.filter((x) => x.project === project).map((x) => x.a),
    earlier: earlier.filter((x) => x.project === project) })).filter((g) => g.project || g.live.length + g.earlier.length);
}

const ISSUE_STATUS: Record<Job['phase'], string> = { working: 'at work', waiting: 'waiting for you', finished: 'result on his card', broken: 'broke down', resting: 'dismissed' };

/** A project's issues, oldest first: the open ones with the label, and those that still have a player. `why`: what stopped him. */
export function issueRows(s: Pick<BallparkState, 'issues' | 'jobs'>, project: Project): { issue: Issue; status: string; why?: string; again: boolean }[] {
  return (s.issues ?? []).filter((i) => project.github && sameRepo(i.repo, project.github.repo)).sort((a, b) => a.at - b.at).flatMap((issue) => {
    if (!issue.jobId) return [{ issue, status: 'waiting its turn', again: false }];
    const job = s.jobs.find((j) => j.id === issue.jobId), phase = job?.phase ?? 'resting';
    if (issue.off && phase === 'resting') return [];
    const why = phase === 'broken' ? job!.error : job?.out?.text;
    const over = phase === 'finished' || phase === 'resting';
    return [{ issue, status: over && issue.off ? 'closed on GitHub' : over && issue.pr && !why ? 'pull request made' : ISSUE_STATUS[phase], ...(why ? { why } : {}), again: phase === 'resting' }];
  });
}

export const pullUrl = (repo: string, pr: number) => `https://github.com/${repo}/pull/${pr}`;
export const issueUrl = (i: { repo: string; number: number }) => `https://github.com/${i.repo}/issues/${i.number}`;

const folderName = (cwd: string) => cwd.split(/[\\/]/).filter(Boolean).pop() ?? '';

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
export function cardHead(state: Pick<BallparkState, 'roster' | 'assignments' | 'jobs' | 'projects'>, c: Card):
  { who: string; where: string; what: string; helper?: string } {
  const lead = state.assignments.find((a) => a.sessionId === (c.jobId ? 'job:' + c.jobId : c.sessionId));
  const job = state.jobs.find((j) => j.id === c.jobId);
  const p = state.roster.find((r) => r.id === c.playerId);
  const asks = c.helper && state.assignments.find((a) => a.playerId === c.playerId);
  const folder = projectOf(state.projects, job ?? lead ?? {})?.name ?? folderName(job?.cwd ?? lead?.cwd ?? '');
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
  return status === 409 ? SPORT.words.full : `Start failed (${status})`;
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
