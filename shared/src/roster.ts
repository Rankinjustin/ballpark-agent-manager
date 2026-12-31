import type { RosterEntry, Sport } from './types';
import brewers from '../data/roster.brewers2026.json' with { type: 'json' };
import fictional from '../data/roster.fictional.json' with { type: 'json' };
import packers from '../data/roster.packers2026.json' with { type: 'json' };
import fictionalFootball from '../data/roster.fictional-football.json' with { type: 'json' };

const FILES = { brewers2026: brewers, fictional, packers2026: packers, 'fictional-football': fictionalFootball };
export type RosterKind = keyof typeof FILES;
export const ROSTERS = Object.keys(FILES) as RosterKind[];

export const loadRoster = (kind: RosterKind) => FILES[kind].players as RosterEntry[];
/** Every roster belongs to a sport, so the choice of a roster is also the choice of the sport. */
export const sportOf = (kind: RosterKind) => FILES[kind].sport as Sport;

/** The same kind of names, real or made up, in the other sport. */
export const otherSport = (kind: RosterKind) =>
  ROSTERS.find((k) => sportOf(k) !== sportOf(kind) && k.startsWith('fictional') === kind.startsWith('fictional'))!;

/** What each sport calls the place, in messages of the server and on the page. */
export const WORDS: Record<Sport, { title: string; place: string; player: string; full: string }> = {
  baseball: { title: 'Brewers Ballpark', place: 'ballpark', player: 'in the Brewers Ballpark', full: "Bullpen's full" },
  football: { title: 'Lambeau Field', place: 'stadium', player: 'at Lambeau Field', full: "The practice field's full" },
};

/** The roster plus a made-up call-up for every jersey number that is still free, for when all regulars are taken. */
export function withCallUps(roster: RosterEntry[], sport: Sport = 'baseball'): RosterEntry[] {
  const base = loadRoster(sport === 'football' ? 'fictional-football' : 'fictional'), n = base.length;
  const used = new Set(roster.map((p) => p.number));
  const numbers = Array.from({ length: 100 }, (_, i) => i).filter((i) => !used.has(i));
  return [...roster, ...numbers.map((number, i) => {
    const like = base[i % n]!;
    // First and last names of the made-up roster, paired differently in every round.
    const last = base[(i + 1 + Math.floor(i / n)) % n]!.name.split(' ')[1]!;
    return { ...like, id: `up${number}`, name: `${like.name.split(' ')[0]} ${last}`, number, callUp: true };
  })];
}
