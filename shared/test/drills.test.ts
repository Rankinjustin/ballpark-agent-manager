import { describe, it, expect } from 'vitest';
import { drillsFor, testStation, pickDrill } from '../src/drills';
import { loadRoster } from '../src/roster';
import type { Position, RosterEntry } from '../src/types';

const all = [...loadRoster('brewers2026'), ...loadRoster('fictional')];
const mk = (position: Position, speed = false): RosterEntry =>
  ({ id: 'x', name: 'X', number: 1, position, bats: 'R', throws: 'R', speed });

describe('drills', () => {
  it('pitchers never get battingPractice', () => {
    const ps = all.filter(p => p.position === 'P');
    expect(ps.length).toBeGreaterThan(0);
    for (const p of ps) {
      expect(drillsFor(p)).not.toContain('battingPractice');
      expect(testStation(p)).toBe('bullpen');
    }
  });
  it('pitcher drills are pitcher things', () => {
    const allowed = ['longToss', 'partnerCatch', 'pitcherStretch', 'pitcherFielding', 'shagFlies'];
    for (const d of drillsFor(mk('P', true))) expect(allowed).toContain(d);
  });
  it('pitchers shag fly balls only while batting practice is on', () => {
    const p = mk('P');
    expect(drillsFor(p)).not.toContain('shagFlies');
    expect(drillsFor(p, { bpActive: false })).not.toContain('shagFlies');
    expect(drillsFor(p, { bpActive: true })).toContain('shagFlies');
    for (const d of ['longToss', 'partnerCatch', 'pitcherStretch', 'pitcherFielding'] as const) {
      expect(drillsFor(p, { bpActive: false })).toContain(d);
      expect(drillsFor(p, { bpActive: true })).toContain(d);
    }
    for (let seed = 0; seed < 20; seed++) {
      expect(pickDrill(p, seed)).not.toBe('shagFlies');
      expect(drillsFor(p, { bpActive: true })).toContain(pickDrill(p, seed, { bpActive: true }));
    }
    // Position players' drills do not depend on BP.
    for (const q of all.filter((x) => x.position !== 'P')) {
      expect(drillsFor(q, { bpActive: true })).toEqual(drillsFor(q));
    }
  });
  it('catchers block and frame', () => {
    expect(drillsFor(mk('C'))).toEqual(expect.arrayContaining(['blocking', 'framing']));
  });
  it('infielders take grounders', () => {
    for (const pos of ['1B', '2B', '3B', 'SS'] as const) expect(drillsFor(mk(pos))).toContain('grounders');
    for (const pos of ['2B', 'SS'] as const) expect(drillsFor(mk(pos))).toContain('doublePlay');
  });
  it('outfielders shag flies', () => {
    for (const pos of ['LF', 'CF', 'RF'] as const) expect(drillsFor(mk(pos))).toContain('flyBalls');
  });
  it('speed guys run bases', () => {
    for (const pos of ['C', '1B', 'SS', 'CF', 'DH'] as const) {
      expect(drillsFor(mk(pos, true))).toContain('baserunning');
      expect(drillsFor(mk(pos, false))).not.toContain('baserunning');
    }
  });
  it('position players hit in the cage', () => {
    for (const p of all.filter(p => p.position !== 'P')) expect(testStation(p)).toBe('cage');
  });
  it('pickDrill is deterministic', () => {
    for (const p of all) for (const seed of [0, 1, 7, 12345, -3]) {
      expect(pickDrill(p, seed)).toBe(pickDrill(p, seed));
      expect(drillsFor(p)).toContain(pickDrill(p, seed));
    }
  });
});
