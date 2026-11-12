import { describe, it, expect } from 'vitest';
import { loadRoster } from '../src/roster';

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
