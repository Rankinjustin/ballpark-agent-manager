// Who stands where, in both sports: at work, testing, in line with a card, or resting. Pure.
import { cards, type Assignment, type BallparkState, type Job, type PlayerStatus, type RosterEntry } from '@bb/shared';
import type { PoseKind } from './drillMotion';
import type { Target } from './layout';
import { SPORT } from './sport';

export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A working player switches drills this often (spec section 5: the field looks alive). */
export const DRILL_ROTATION_MS = 90_000;

/** Seed for the choice of a drill: the session hash, advanced by one every DRILL_ROTATION_MS since the job started. */
export function drillSeed(a: Pick<Assignment, 'sessionId' | 'startedAt'>, now: number): number {
  return hashString(a.sessionId) + Math.max(0, Math.floor((now - a.startedAt) / DRILL_ROTATION_MS));
}

const DUGOUT_STATUSES: ReadonlySet<PlayerStatus> = new Set(['idle', 'waiting', 'done', 'error']);

export interface Placement {
  player: RosterEntry;
  assignment: Assignment | undefined;
  status: PlayerStatus;
  target: Target;
  slot: number;
}

/**
 * Where every roster player goes. Players with a card stand in line at the manager, in the order of the cards, or in the
 * trainer's room, unless something of theirs still runs in the background; other idle/waiting/done/error players sit in the dugout.
 */
export function placements(state: Pick<BallparkState, 'roster' | 'assignments' | 'terminals'> & { jobs?: Job[] },
  now = Date.now()): Placement[] {
  const byPlayer = new Map(state.assignments.map((a) => [a.playerId, a]));
  const carded = new Map<string, Target>();
  const line: string[] = [];
  for (const c of cards({ ...state, jobs: state.jobs ?? [] })) {
    if (!c.playerId || c.background || carded.has(c.playerId)) continue;
    carded.set(c.playerId, c.kind === 'broke' ? 'trainer' : 'manager');
    if (c.kind !== 'broke') line.push(c.playerId);
  }
  const used = new Map<Target, number>();
  const testers = state.roster.filter((p) => byPlayer.get(p.id)?.status === 'testing' && !carded.has(p.id));
  // Call-ups are only in the park while they work.
  return state.roster.filter((p) => !p.callUp || byPlayer.has(p.id)).map((player) => {
    const a = byPlayer.get(player.id);
    const status: PlayerStatus = a?.status ?? 'idle';
    let target: Target = 'dugout';
    const at = carded.get(player.id);
    if (at) target = at;
    else if (a && !DUGOUT_STATUSES.has(status)) {
      target = SPORT.workSpot(player, status === 'testing', drillSeed(a, now), testers);
    }
    const slot = target === 'manager' ? line.indexOf(player.id) : used.get(target) ?? 0;
    used.set(target, slot + 1);
    return { player, assignment: a, status, target, slot };
  });
}

/** Spots where a player only stands: nothing moves him but his own fidgeting. */
export const STANDING: ReadonlySet<Target> = new Set(['dugout', 'manager', 'trainer']);

/** What drives a player's pose: a drill or a test, or nothing while he stands somewhere or waits for his turn. */
export function poseSource(target: Target, slot: number): PoseKind | null {
  return STANDING.has(target) || SPORT.waits(target, slot) ? null : target as PoseKind;
}
