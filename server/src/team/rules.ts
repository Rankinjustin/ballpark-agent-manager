// What the server allows a goal's jobs to do. Pure checks; every refusal is an Error whose text the agent reads.
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { BallparkState, Job, LineupJob, TeamGoal } from '@bb/shared';
import { underAny } from '../jobs/jobFiles';

export const MAX_LINEUP = 12;
export const MAX_OUTS = 3;
export const TASK_MAX = 20_000;

/** An existing absolute local folder (no UNC or device paths), resolved. */
export function localFolder(raw: string): string {
  if (!isAbsolute(raw) || /^[\\/]{2}/.test(raw)) throw new Error('cwd must be an absolute folder');
  const dir = resolve(raw);
  let ok = false;
  try { ok = statSync(dir).isDirectory(); } catch { /* reported below */ }
  if (!ok) throw new Error('cwd is not a folder');
  return dir;
}

const real = (p: string) => { try { return realpathSync.native(p); } catch { return p; } };

/** True when the folders are the same or one holds the other, also through links. */
export function overlap(a: string, b: string): boolean {
  const [x, y] = [real(a), real(b)];
  return underAny(x, [y]) || underAny(y, [x]);
}

/**
 * The editing job that already has `folder` (or one above or below it). A job keeps its folder until it is safe or
 * pulled, because "out" or a resume can send its player back to work.
 */
export function folderHolder(s: Pick<BallparkState, 'jobs'>, folder: string): Job | undefined {
  return s.jobs.find((j) => (j.play === 'free' || j.play === 'ticket') && j.phase !== 'safe' && j.phase !== 'pulled'
    && overlap(j.cwd, folder));
}

const text = (v: unknown, what: string, max = TASK_MAX): string => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${what} is missing`);
  if (v.length > max) throw new Error(`${what} is longer than ${max} characters`);
  return v.trim();
};

/**
 * The lineup after a proposal: jobs that already have a player stay as they are, the rest is replaced. A job keeps its
 * approval only when nothing about it changed.
 */
export function mergeLineup(old: LineupJob[], proposed: unknown): LineupJob[] {
  // An empty proposal drops the jobs that have not started.
  if (!Array.isArray(proposed) || (!proposed.length && !old.length)) throw new Error('the lineup has no jobs');
  const started = old.filter((j) => j.jobId);
  const fresh = proposed.map((p: Record<string, unknown>): LineupJob => {
    const key = text(p?.key, 'key', 40);
    if (!/^[\w-]+$/.test(key)) throw new Error(`key "${key}" may only hold letters, digits, - and _`);
    const play = p.play ?? 'free';
    if (play !== 'research' && play !== 'review' && play !== 'free') throw new Error(`${key}: bad play`);
    const after = p.after ?? [];
    if (!Array.isArray(after) || after.some((a) => typeof a !== 'string')) throw new Error(`${key}: bad after`);
    let folder: string;
    try { folder = localFolder(text(p.folder, 'folder')); } catch (e) {
      throw new Error(`${key}: folder ${String(p.folder)}: ${(e as Error).message}`);
    }
    const check = p.check === undefined || p.check === '' ? undefined : text(p.check, `${key}: check`, 500);
    // The owner approves what the page shows: no hidden second line.
    if (check && /[\r\n]/.test(check)) throw new Error(`${key}: check must be one line`);
    return { key, title: text(p.title, `${key}: title`, 120), folder, task: text(p.task, `${key}: task`), play,
      after: after as string[], ...(check ? { check } : {}), approved: false, outs: 0 };
  }).filter((j) => !started.some((o) => o.key === j.key));
  const same = (a: LineupJob, b: LineupJob) => (['title', 'folder', 'task', 'play', 'check'] as const).every((k) => a[k] === b[k])
    && a.after.join() === b.after.join();
  const all = [...started, ...fresh.map((j) => {
    const was = old.find((o) => o.key === j.key);
    return was && same(was, j) ? was : j;
  })];
  if (all.length > MAX_LINEUP) throw new Error(`a goal can have at most ${MAX_LINEUP} jobs; ask the owner how to go on`);
  const keys = new Set(all.map((j) => j.key));
  if (keys.size !== all.length) throw new Error('two jobs have the same key');
  // Dependencies must exist and must not form a loop.
  const done = new Set<string>();
  for (let left = all; left.length;) {
    const next = left.filter((j) => j.after.every((a) => done.has(a)));
    if (!next.length) {
      const missing = left.flatMap((j) => j.after).find((a) => !keys.has(a));
      throw new Error(missing ? `a job waits for "${missing}", which is not in the lineup` : 'jobs wait for each other in a loop');
    }
    next.forEach((j) => done.add(j.key));
    left = left.filter((j) => !done.has(j.key));
  }
  return all;
}

/** Why an assigned job can't start yet; undefined when it can. The player cap is checked by the job runner. */
export function blocker(s: BallparkState, goal: TeamGoal, j: LineupJob): string | undefined {
  const waits = j.after.filter((k) => {
    const id = goal.lineup.find((x) => x.key === k)?.jobId;
    return s.jobs.find((x) => x.id === id)?.phase !== 'safe';
  });
  if (waits.length) return `waiting for ${waits.join(', ')} to be safe`;
  const holder = j.play === 'free' ? folderHolder(s, j.folder) : undefined;
  if (holder) return `another player is still working in ${holder.cwd}`;
  return undefined;
}
