// Pure text for the outfield scoreboard.
import type { BallparkState, RosterEntry } from '@bb/shared';

export interface ScoreboardText { lines: string[]; counts: string; more: number }

const MAX_LABEL = 20;
/** A longer line runs over the edge of the board. */
const MAX_LINE = 41;

function trunc(s: string, n: number): string {
  // ASCII only: the bundled board font has no other glyphs, and a missing glyph makes troika fetch a fallback font.
  const t = s.replace(/\s+/g, ' ').replace(/[^ -~]/g, '?').trim();
  return t.length > n ? t.slice(0, n - 3) + '...' : t;
}

/** Surname = everything after the first word, so "Jackson Chourio" gives CHOURIO. */
function surname(name: string): string {
  const parts = name.trim().split(/\s+/);
  const plain = (parts.length > 1 ? parts.slice(1).join(' ') : parts[0] ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  return plain.replace(/[^ -~]/g, '?').toUpperCase();
}

/** One line per assignment (up to `max`), the number of lines left out, and the status counts. */
export function scoreboardLines(state: BallparkState, roster: readonly RosterEntry[], max: number): ScoreboardText {
  const byId = new Map(roster.map((p) => [p.id, p]));
  const rows = state.assignments.filter((a) => byId.has(a.playerId));
  const lines = rows.slice(0, max).map((a) => {
    const p = byId.get(a.playerId)!;
    // The goal sentence when the server has one; else the job label, else what he is doing now.
    const who = `#${p.number} ${surname(p.name)}  `, status = a.status.toUpperCase();
    const label = trunc(a.goal || a.label || a.lastActivity || '', Math.min(MAX_LABEL, MAX_LINE - who.length - status.length - 2));
    return `${who}${label ? label + '  ' : ''}${status}`;
  });
  const n = (f: (s: string) => boolean) => rows.filter((a) => f(a.status)).length;
  const active = n((s) => s === 'working' || s === 'testing');
  const counts = `ACTIVE ${active}  WAITING ${n((s) => s === 'waiting')}  DONE ${n((s) => s === 'done')}`
    + `  UNASSIGNED ${state.unassigned.length}`;
  return { lines, counts, more: Math.max(0, rows.length - lines.length) };
}
