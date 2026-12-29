import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { BallparkState, Job, RosterEntry } from '@bb/shared';
import { initialState } from './state';

const isStr = (v: unknown): boolean => v === undefined || typeof v === 'string';

/** A goalMemo of the right shape (object of entries with a tools array of tool records and string text fields). */
function validMemo(m: unknown): boolean {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  return Object.values(m as Record<string, unknown>).every((e) => {
    const o = e as { tools?: unknown; purpose?: unknown; pending?: unknown; testing?: unknown } | null;
    if (!o || typeof o !== 'object' || !Array.isArray(o.tools)) return false;
    if (!o.tools.every((t) => !!t && typeof t === 'object' && typeof (t as { name?: unknown }).name === 'string'
        && isStr((t as { target?: unknown }).target))) return false;
    if (!isStr(o.purpose)) return false;
    if (o.pending !== undefined && !(Array.isArray(o.pending) && o.pending.every((q) =>
      !!q && typeof q === 'object' && typeof (q as { description?: unknown }).description === 'string'))) return false;
    return o.testing === undefined || (!!o.testing && typeof o.testing === 'object');
  });
}

export function loadState(file: string, roster: RosterEntry[]): BallparkState {
  if (!existsSync(file)) return initialState(roster);
  try {
    const p = JSON.parse(readFileSync(file, 'utf8')) as BallparkState;
    if (!Array.isArray(p.assignments) || !Array.isArray(p.unassigned)
        || !p.unassigned.every((u) => u && typeof u.id === 'string' && typeof u.updatedAt === 'number')) throw new Error('bad shape');
    // Roster always comes from the current roster file, not the saved copy.
    // Sessions of players no longer on the roster, or with corrupt times, rejoin on their next event.
    const ids = new Set(roster.map((r) => r.id));
    const assignments = p.assignments.filter((a) => a && ids.has(a.playerId)
      && Number.isFinite(a.startedAt) && Number.isFinite(a.updatedAt));
    const raw: Job[] = Array.isArray(p.jobs) ? p.jobs : [];
    const jobs = raw.filter((j) => j && typeof j.id === 'string' && Array.isArray(j.dugout) && Array.isArray(j.feed))
      .map((j): Job => (j.phase === 'starting' || j.phase === 'running'
        ? { ...j, phase: 'trainer', error: 'server restarted' } : j));
    // Jobs that were mid-run when the server stopped show their player as errored.
    const dead = new Set(jobs.filter((j) => j.error === 'server restarted').map((j) => 'job:' + j.id));
    return {
      roster, unassigned: p.unassigned, jobs,
      ...(validMemo(p.goalMemo) ? { goalMemo: p.goalMemo } : {}),
      assignments: assignments.map((a) => (dead.has(a.sessionId) ? { ...a, status: 'error' as const } : a)),
    };
  } catch {
    try { renameSync(file, file + '.bad'); } catch { /* best effort */ }
    return initialState(roster);
  }
}

export function saveState(file: string, s: BallparkState): void {
  const tmp = file + '.tmp';
  writeFileSync(tmp, JSON.stringify(s));
  renameSync(tmp, file);
}
