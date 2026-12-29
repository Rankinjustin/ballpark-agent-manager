import type { BallparkState, DugoutItem } from './types';

/** Something the owner has to look at: a card on the left, with its player in front of the manager. */
export interface Card {
  id: string;
  /** `broke` players wait in the trainer's room instead. */
  kind: DugoutItem['kind'] | 'result' | 'broke';
  jobId: string;
  playerId?: string;
  /** A helper asks, not the job's own player. */
  helper?: boolean;
  text: string;
  at: number;
  /** The text is not complete, so it can't be allowed. */
  cut?: boolean;
}

/** Every card: requests first, then results and breakdowns, oldest first. The page and the field both use this list. */
export function cards(s: Pick<BallparkState, 'jobs' | 'assignments'>): Card[] {
  const playerOf = new Map(s.assignments.map((a) => [a.sessionId, a.playerId]));
  const all = s.jobs.flatMap((j): Card[] => {
    const lead = playerOf.get('job:' + j.id);
    const base = { jobId: j.id, playerId: lead, at: j.updatedAt };
    const asks = j.dugout.filter((d) => d.answer === undefined).map((d): Card => ({
      ...base, id: d.id, kind: d.kind, text: d.text, at: d.createdAt, ...(d.cut ? { cut: true } : {}),
      ...(d.helper ? { helper: true, playerId: playerOf.get(d.helper) ?? lead } : {}) }));
    if (j.phase === 'finished') asks.push({ ...base, id: j.id, kind: 'result', text: j.result ?? '' });
    if (j.phase === 'broken') asks.push({ ...base, id: j.id, kind: 'broke', text: j.error ?? '' });
    return asks;
  });
  const later = (c: Card) => Number(c.kind === 'result' || c.kind === 'broke');
  return all.sort((a, b) => later(a) - later(b) || a.at - b.at);
}
