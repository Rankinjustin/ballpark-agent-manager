import type { RosterEntry } from './types';
import brewers from '../data/roster.brewers2026.json' with { type: 'json' };
import fictional from '../data/roster.fictional.json' with { type: 'json' };

export function loadRoster(kind: 'brewers2026' | 'fictional'): RosterEntry[] {
  return (kind === 'brewers2026' ? brewers : fictional).players as RosterEntry[];
}

/** The roster plus a made-up call-up for every jersey number that is still free, for when all regulars are taken. */
export function withCallUps(roster: RosterEntry[]): RosterEntry[] {
  const base = fictional.players as RosterEntry[], n = base.length;
  const used = new Set(roster.map((p) => p.number));
  const numbers = Array.from({ length: 100 }, (_, i) => i).filter((i) => !used.has(i));
  return [...roster, ...numbers.map((number, i) => {
    const like = base[i % n]!;
    // First and last names of the made-up roster, paired differently in every round.
    const last = base[(i + 1 + Math.floor(i / n)) % n]!.name.split(' ')[1]!;
    return { ...like, id: `up${number}`, name: `${like.name.split(' ')[0]} ${last}`, number, callUp: true };
  })];
}
