import { describe, it, expect } from 'vitest';
import { loadRoster, ROSTERS, sportOf, withCallUps } from '../src/roster';

describe('roster', () => {
  for (const kind of ROSTERS) {
    it(`${kind} loads with unique ids and numbers 0-99`, () => {
      const r = loadRoster(kind);
      expect(r.length).toBeGreaterThan(0);
      expect(new Set(r.map(p => p.id)).size).toBe(r.length);
      for (const p of r) {
        expect(Number.isInteger(p.number)).toBe(true);
        expect(p.number).toBeGreaterThanOrEqual(0);
        expect(p.number).toBeLessThanOrEqual(99);
      }
    });
  }
  it('call-ups fill up the free numbers, with names nobody else has', () => {
    for (const kind of ROSTERS) {
      const regulars = loadRoster(kind), all = withCallUps(regulars, sportOf(kind));
      expect(all).toHaveLength(100);
      expect(all.slice(0, regulars.length)).toEqual(regulars);
      expect(all.slice(regulars.length).every((p) => p.callUp)).toBe(true);
      for (const key of ['id', 'name', 'number'] as const) expect(new Set(all.map((p) => p[key])).size).toBe(100);
    }
  });
  it('football has 25 regulars, with every position group among them', () => {
    for (const kind of ['packers2026', 'fictional-football'] as const) {
      const regulars = loadRoster(kind).filter((p) => !p.callUp);
      expect(regulars).toHaveLength(25);
      expect(new Set(regulars.map((p) => p.position))).toEqual(new Set(['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'DB', 'K', 'P', 'LS']));
    }
  });
  it('fictional shares no name with the real roster', () => {
    const real = new Set([...loadRoster('brewers2026'), ...loadRoster('packers2026')].map(p => p.name));
    for (const p of [...loadRoster('fictional'), ...loadRoster('fictional-football')]) expect(real.has(p.name)).toBe(false);
  });
});
