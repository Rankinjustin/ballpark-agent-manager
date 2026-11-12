import type { RosterEntry } from './types';
import brewers from '../data/roster.brewers2026.json' with { type: 'json' };
import fictional from '../data/roster.fictional.json' with { type: 'json' };

export function loadRoster(kind: 'brewers2026' | 'fictional'): RosterEntry[] {
  return (kind === 'brewers2026' ? brewers : fictional).players as RosterEntry[];
}
