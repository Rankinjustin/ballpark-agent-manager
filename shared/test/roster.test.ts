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
      const regulars = loadRoster(kind), all = withCallUps(regulars);
      expect(all).toHaveLength(100);
      expect(all.slice(0, regulars.length)).toEqual(regulars);
      expect(all.slice(regulars.length).every((p) => p.callUp)).toBe(true);
      for (const key of ['id', 'name', 'number'] as const) expect(new Set(all.map((p) => p[key])).size).toBe(100);
    }
  });
  it('fictional shares no name with the real roster', () => {
    const real = new Set(loadRoster('brewers2026').map(p => p.name));
    for (const p of loadRoster('fictional')) expect(real.has(p.name)).toBe(false);
  });
});
