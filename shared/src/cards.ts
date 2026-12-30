import type { BallparkState, DugoutItem, TerminalAsk } from './types';

/** Something the owner has to look at: a card on the left, with its player in front of the manager. */
export interface Card {
  id: string;
  /** `broke` players wait in the trainer's room instead. */
  kind: DugoutItem['kind'] | 'result' | 'broke';
  /** One of the two: a job of the app, or a session in a terminal. */
  jobId?: string;
  sessionId?: string;
  playerId?: string;
  /** A helper asks, not the lead. */
  helper?: boolean;
  text: string;
  at: number;
  /** The text is not complete, so a request can't be allowed. */
  cut?: boolean;
  questions?: TerminalAsk['questions'];
  /** A result he isn't finished with: this still runs in the background, and he goes on by himself when it ends. */
  background?: string;
}

/**
 * Every card: requests first, then results and breakdowns, then results with something still running, each oldest first. The page
 * and the field both use this list.
 */
export function cards(s: Pick<BallparkState, 'jobs' | 'assignments' | 'terminals'>): Card[] {
  const playerOf = new Map(s.assignments.map((a) => [a.sessionId, a.playerId]));
  const background = new Map(s.assignments.map((a) => [a.sessionId, a.background]));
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
  for (const [sessionId, t] of Object.entries(s.terminals ?? {})) {
    const base = { sessionId, playerId: playerOf.get(sessionId) };
    for (const { helper, ...ask } of t.asks) {
      all.push({ ...base, ...ask, ...(helper ? { helper: true, playerId: playerOf.get(helper) ?? base.playerId } : {}) });
    }
    if (t.reply?.shown) all.push({ ...base, id: sessionId, kind: 'result', text: t.reply.text, at: t.reply.at,
      ...(t.reply.cut ? { cut: true } : {}), ...(background.get(sessionId) ? { background: background.get(sessionId) } : {}) });
  }
  const later = (c: Card) => (c.background ? 2 : Number(c.kind === 'result' || c.kind === 'broke'));
  return all.sort((a, b) => later(a) - later(b) || a.at - b.at);
}
