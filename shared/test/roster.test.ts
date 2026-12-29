import { describe, it, expect } from 'vitest';
import { loadRoster, withCallUps } from '../src/roster';

describe('roster', () => {
  for (const kind of ['brewers2026', 'fictional'] as const) {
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
    for (const kind of ['brewers2026', 'fictional'] as const) {
      const all = withCallUps(loadRoster(kind));
      expect(all).toHaveLength(100);
      expect(all.filter((p) => p.callUp)).toHaveLength(79);
      for (const key of ['id', 'name', 'number'] as const) expect(new Set(all.map((p) => p[key])).size).toBe(100);
    }
  });
  it('both rosters have 21 players', () => {
    expect(loadRoster('brewers2026')).toHaveLength(21);
    expect(loadRoster('fictional')).toHaveLength(21);
  });
  it('Senzatela is gone from the real roster', () => {
    expect(loadRoster('brewers2026').some(p => /senzatela/i.test(p.name))).toBe(false);
  });
  it('fictional shares no name with the real roster', () => {
    const real = new Set(loadRoster('brewers2026').map(p => p.name));
    for (const p of loadRoster('fictional')) expect(real.has(p.name)).toBe(false);
  });
});
