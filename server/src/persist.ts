import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { BallparkState, Job, JobPhase, RosterEntry } from '@bb/shared';
import { STOPPED } from './jobs/dugout';
import { freePlayers, initialState } from './state';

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

/** Phase names of older versions. */
const OLD_PHASES: Record<string, JobPhase> = { starting: 'working', running: 'working', dugout: 'waiting', umpire: 'finished',
  trainer: 'broken', safe: 'resting', pulled: 'resting' };

/**
 * What is left of a job after a restart: every job process ended with the server. A question or plan can still be answered
 * (the answer starts the session again), and a result stands. A permission prompt and a helper's request can't come back.
 */
function afterRestart(j: Job): Job {
  const phase = OLD_PHASES[j.phase] ?? j.phase;
  const dugout = j.dugout.map((d) => (d.answer === undefined && (d.kind === 'permission' || d.helper) ? { ...d, answer: STOPPED } : d));
  const asks = dugout.some((d) => d.answer === undefined);
  const cutOff = phase === 'working' || (phase === 'waiting' && !asks);
  const check = j.check?.state === 'running' ? { check: { state: 'stopped' as const } } : {};
  const out = j.out?.state === 'sending' ? { out: { state: 'failed' as const, text: 'The ballpark stopped before his work was on GitHub.' } } : {};
  return { ...j, dugout, ...check, ...out, ...(cutOff ? { phase: 'broken', error: 'server restarted' } : { phase }) };
}

export function loadState(file: string, roster: RosterEntry[]): BallparkState {
  if (!existsSync(file)) return initialState(roster);
  try {
    const p = JSON.parse(readFileSync(file, 'utf8')) as BallparkState;
    if (!Array.isArray(p.assignments) || !Array.isArray(p.unassigned)
        || !p.unassigned.every((u) => u && typeof u.id === 'string' && typeof u.updatedAt === 'number')) throw new Error('bad shape');
    // Roster always comes from the current roster file, not the saved copy.
    // Sessions with corrupt times rejoin on their next event. The helpers of jobs are gone.
    const saved = p.assignments.filter((a) => a && Number.isFinite(a.startedAt) && Number.isFinite(a.updatedAt)
      && !a.parentSessionId?.startsWith('job:'));
    // A player who isn't on the roster any more hands his session to a free one, and it keeps its place in the list.
    const ids = new Set(roster.map((r) => r.id));
    let assignments = saved;
    for (const a of saved.filter((x) => !ids.has(x.playerId))) {
      const free = freePlayers({ roster, assignments }), to = free[Math.floor(Math.random() * free.length)];
      assignments = assignments.flatMap((x) => (x !== a ? [x] : to ? [{ ...a, playerId: to.id }] : []));
    }
    const raw: Job[] = Array.isArray(p.jobs) ? p.jobs : [];
    const jobs = raw.filter((j) => j && typeof j.id === 'string' && Array.isArray(j.dugout) && Array.isArray(j.feed))
      .map(afterRestart);
    // Jobs that were mid-run when the server stopped show their player as errored.
    const dead = new Set(jobs.filter((j) => j.error === 'server restarted').map((j) => 'job:' + j.id));
    // The hooks beside open terminals connect again and bring their requests back.
    const terminals = Object.fromEntries(Object.entries(p.terminals ?? {})
      .filter(([, t]) => t && Array.isArray(t.queue) && Number.isFinite(t.wakes) && Number.isFinite(t.updatedAt))
      .map(([sid, t]) => [sid, { ...t, asks: [], waiting: false }]));
    return {
      roster, unassigned: p.unassigned, jobs, ...(p.terminals ? { terminals } : {}), ...(Array.isArray(p.projects) ? { projects: p.projects } : {}), ...(Array.isArray(p.issues) ? { issues: p.issues } : {}),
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
