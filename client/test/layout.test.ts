import { describe, expect, it } from 'vitest';
import { cards, drillsFor, loadRoster, testStation, type Drill } from '@bb/shared';
import type { Job, PlayerStatus } from '@bb/shared';
import {
  anchorFor, COACH_BOX, coachBoxLines, facingFor, fenceDistance, FT, inZone, MOUND, ON_DECK, onField, ZONES,
  zoneToWorld,
} from '../src/scene/layout';
import { DRILL_ROTATION_MS, drillSeed, hashString, placements } from '../src/scene/placements';
import { penWeight, profile, ringFromBoundary } from '../src/scene/bowlProfile';

const roster = loadRoster('brewers2026');
const ALL_DRILLS: Drill[] = ['longToss', 'partnerCatch', 'pitcherStretch', 'pitcherFielding', 'shagFlies', 'bullpen',
  'grounders', 'doublePlay', 'flyBalls', 'baserunning', 'blocking', 'framing', 'battingPractice'];
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);

describe('layout', () => {
  it('anchors are on the field', () => {
    for (const p of roster) {
      for (const d of drillsFor(p, { bpActive: true })) {
        if (d === 'bullpen') continue;
        for (let slot = 0; slot < 6; slot++) {
          const [x, , z] = anchorFor(d, p, slot);
          expect(Math.abs(x), `${p.id} ${d} ${slot} x`).toBeLessThanOrEqual(100);
          expect(z, `${p.id} ${d} ${slot} z`).toBeGreaterThanOrEqual(0);
          expect(z, `${p.id} ${d} ${slot} z`).toBeLessThanOrEqual(125);
        }
      }
      for (let slot = 0; slot < roster.length; slot++) {
        expect(inZone(ZONES.dugout, anchorFor('dugout', p, slot)), `${p.id} dugout ${slot}`).toBe(true);
      }
      for (let slot = 0; slot < 6; slot++) {
        const st = testStation(p);
        expect(inZone(ZONES[st], anchorFor(st, p, slot)), `${p.id} ${st} ${slot}`).toBe(true);
      }
      if (testStation(p) === 'cage') {
        // Batting practice happens at home plate, inside the turtle.
        const [x, , z] = anchorFor('cage', p, 0);
        expect(Math.abs(x), `${p.id} cage x`).toBeLessThanOrEqual(3);
        expect(Math.abs(z), `${p.id} cage z`).toBeLessThanOrEqual(3);
      }
    }
  });

  it('slots do not overlap', () => {
    const targets = [...ALL_DRILLS, 'dugout', 'cage', 'bullpen', 'manager', 'trainer'] as const;
    for (const p of roster) {
      for (const d of targets) {
        const n = d === 'dugout' ? roster.length : 8;
        const pts = Array.from({ length: n }, (_, s) => anchorFor(d, p, s));
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            expect(dist(pts[i]!, pts[j]!), `${p.id} ${d} slots ${i},${j}`).toBeGreaterThanOrEqual(1.5);
          }
        }
      }
    }
  });

  it('places idle, waiting, done and unassigned players in the dugout', () => {
    const roster = loadRoster('brewers2026').filter((p) => !p.callUp);
    const [a, b, c, d, e] = roster;
    const mk = (playerId: string, status: 'idle' | 'working' | 'waiting' | 'testing' | 'done') => ({
      playerId, status, source: 'watch' as const, sessionId: 's-' + playerId, label: '', lastActivity: '', cwd: '',
      startedAt: 0, updatedAt: 0 });
    const up = (id: string) => ({ ...a!, id, callUp: true });
    const all = [...roster, up('up1'), up('up2')];
    // A call-up is there only with something to do.
    expect(placements({ roster: all, assignments: [mk('up2', 'working')] }).map((x) => x.player.id)).toEqual([...roster.map((p) => p.id), 'up2']);
    const state = { roster, unassigned: [], assignments: [mk(a!.id, 'idle'), mk(b!.id, 'working'),
      mk(c!.id, 'waiting'), mk(d!.id, 'testing'), mk(e!.id, 'done')] };
    const pl = placements(state);
    expect(pl).toHaveLength(roster.length);
    const by = new Map(pl.map((x) => [x.player.id, x]));
    expect(by.get(a!.id)!.target).toBe('dugout');
    expect(by.get(b!.id)!.target).not.toMatch(/dugout|cage|bullpen/);
    expect(by.get(c!.id)!.target).toBe('dugout');
    expect(by.get(d!.id)!.target).toBe(testStation(d!));
    expect(by.get(e!.id)!.target).toBe('dugout');
    // slots are unique per target
    const keys = pl.map((x) => `${x.target}:${x.slot}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('working batting practice is a tee station away from the turtle', () => {
    for (const p of roster) {
      for (let s = 0; s < 4; s++) {
        const bp = anchorFor('battingPractice', p, s);
        const cage = anchorFor('cage', p, 0);
        expect(dist(bp, cage), `${p.id} slot ${s}`).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('drills rotate every 90 s while a job runs', () => {
    const a = { sessionId: 'sess-42', startedAt: 1_000_000 };
    const base = hashString(a.sessionId);
    expect(DRILL_ROTATION_MS).toBe(90_000);
    expect(drillSeed(a, a.startedAt)).toBe(base);
    expect(drillSeed(a, a.startedAt + 30_000)).toBe(base);
    expect(drillSeed(a, a.startedAt + 90_000)).toBe(base + 1);
    // A player with several drills gets a different one after a rotation, the same one within it.
    const p = roster.find((r) => r.position === 'SS')!;
    const mk = (now: number) => placements({ roster: [p], assignments: [{ playerId: p.id, status: 'working',
      source: 'watch', sessionId: a.sessionId, label: '', lastActivity: '', cwd: '', startedAt: a.startedAt,
      updatedAt: a.startedAt }] }, now)[0]!.target;
    expect(mk(a.startedAt + 30_000)).toBe(mk(a.startedAt));
    expect(mk(a.startedAt + 90_000)).not.toBe(mk(a.startedAt));
  });

  it('onField tells the playing area from the stands', () => {
    expect(onField(0, -8)).toBe(true); // behind the plate, in front of the backstop
    expect(onField(0, 60)).toBe(true);
    expect(onField(0, 118)).toBe(true);
    expect(onField(0, -25)).toBe(false); // behind the backstop net
    expect(onField(0, 130)).toBe(false); // past the centre-field wall
    expect(onField(-40, 5)).toBe(false); // first-base stands
    expect(onField(...[ZONES.dugout.center[0] - 3, ZONES.dugout.center[1] - 3] as [number, number])).toBe(false);
  });

  it('trainer players in trainer zone', () => {
    for (const p of roster) {
      for (let s = 0; s < 8; s++) {
        expect(inZone(ZONES.trainer, anchorFor('trainer', p, s)), `${p.id} trainer ${s}`).toBe(true);
      }
    }
  });

  it('the line at the manager has room for the whole roster', () => {
    const spots = roster.map((p, s) => anchorFor('manager', p, s));
    for (const [s, [x, y, z]] of spots.entries()) {
      expect(onField(x, z), `line ${s}`).toBe(true);
      for (const zone of [ZONES.dugout, ZONES.trainer]) expect(inZone(zone, [x, y, z]), `line ${s} outside`).toBe(false);
      const off = (-x - z) * Math.SQRT1_2, along = (-x + z) * Math.SQRT1_2;
      const box = along > COACH_BOX.near && along < COACH_BOX.far && off > COACH_BOX.line && off < COACH_BOX.line + COACH_BOX.depth;
      expect(box, `line ${s} outside the coach's box`).toBe(false);
    }
  });

  it('players with a card stand in line in the order of the cards, or in the trainer\'s room', () => {
    const [a, b, c, d, e, f, g] = roster.map((p) => p.id);
    const job = (id: string, phase: Job['phase'], at: number, ask = false): Job => ({
      id, playerId: 'x', play: 'research', task: 't', cwd: 'C:/x', phase, feed: [], startedAt: 0, updatedAt: at,
      dugout: ask ? [{ id: 'q' + id, kind: 'question', text: '?', createdAt: at }] : [] });
    const seat = (playerId: string, sessionId: string, status: PlayerStatus) => ({
      playerId, status, source: 'watch' as const, sessionId, label: '', lastActivity: '', cwd: '', startedAt: 0, updatedAt: 0 });
    const state = { roster, unassigned: [],
      assignments: [seat(a!, 'job:j1', 'done'), seat(b!, 'job:j2', 'waiting'), seat(c!, 'job:j3', 'error'), seat(d!, 's1', 'done'),
        seat(e!, 's1#h', 'working'), seat(f!, 's2', 'waiting'), { ...seat(g!, 's3', 'working'), background: 'npm test' }],
      jobs: [job('j1', 'finished', 10), job('j2', 'waiting', 20, true), job('j3', 'broken', 1)],
      terminals: { s1: { asks: [{ id: 'p', kind: 'permission' as const, text: 'rm', at: 15, helper: 's1#h' }], queue: [], wakes: 0,
        updatedAt: 0, reply: { text: 'ok', at: 5, shown: true } },
      s3: { asks: [], queue: [], wakes: 0, updatedAt: 0, reply: { text: 'started', at: 1, shown: true } } } };
    const at = placements(state).filter((x) => x.assignment);
    const line = at.filter((x) => x.target === 'manager').sort((x, y) => x.slot - y.slot);
    expect(line.map((x) => [x.player.id, x.slot])).toEqual([[e, 0], [b, 1], [d, 2], [a, 3]]);
    expect(line.map((x) => x.player.id)).toEqual(cards(state).filter((x) => x.kind !== 'broke' && !x.background).map((x) => x.playerId));
    expect(at.find((x) => x.player.id === c)!.target).toBe('trainer');
    expect(at.find((x) => x.player.id === f)!.target).toBe('dugout'); // waits in a session that can't be answered from here
    expect(cards(state).at(-1)).toMatchObject({ playerId: g, background: 'npm test' });
    expect(['manager', 'dugout']).not.toContain(at.find((x) => x.player.id === g)!.target); // has a card, but is still at work
  });

  it('home bullpen sits behind the left-centre wall, clear of the field and the stands', () => {
    const z = ZONES.bullpen;
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) {
      const [x, wz] = zoneToWorld(z, (lx * z.w) / 2, (lz * z.d) / 2);
      const th = Math.atan2(x, wz);
      expect(th, 'left-centre').toBeGreaterThan(0.15);
      expect(Math.hypot(x, wz), 'behind the fence').toBeGreaterThan(fenceDistance(th) + 2);
      expect(onField(x, wz)).toBe(false);
    }
    // Local +z (the rail side) faces home plate.
    const [fx, fz] = zoneToWorld(z, 0, 1);
    expect(Math.hypot(fx, fz)).toBeLessThan(Math.hypot(...z.center));
    // The stands open up behind the pen: the rows over its floor drop to the ground there, and nowhere else.
    const ring = ringFromBoundary();
    const behind = ring.filter((r) => r.kind === 'fence' && Math.abs(r.theta - 0.37) < 0.09);
    expect(behind.length).toBeGreaterThan(3);
    for (const r of behind) {
      expect(penWeight(r)).toBeCloseTo(1);
      for (const p of profile(r)) if (p.off > 0.5 && p.off < 15.5) expect(p.y).toBeLessThanOrEqual(0);
    }
    const right = ring.find((r) => r.kind === 'fence' && Math.abs(r.theta + 0.35) < 0.02)!;
    expect(penWeight(right)).toBe(0);
    // Every pen spot (pitcher and waiting line) stays inside the pen.
    for (const p of roster) {
      for (let s = 0; s < 6; s++) expect(inZone(z, anchorFor('bullpen', p, s)), `${p.id} pen ${s}`).toBe(true);
    }
  });

  // ---- F2: throwing area, BP-only shagging, rulebook on-deck circles and coaches' boxes ----

  /** Distance down the line on `side` and offset into foul ground (negative = fair), as lineZone uses them. */
  const lineCoords = (side: -1 | 1, x: number, z: number) =>
    ({ along: (side * x + z) * Math.SQRT1_2, off: (side * x - z) * Math.SQRT1_2 });
  const GRASS_EDGE = 4.6; // warning track width (Field.tsx insets the grass this far)

  it('catch play, long toss and stretching are in right field beside our first-base dugout', () => {
    const p = roster.find((r) => r.position === 'P')!;
    const dugout = lineCoords(-1, ...ZONES.dugout.center);
    for (const d of ['longToss', 'partnerCatch', 'pitcherStretch'] as const) {
      for (let s = 0; s < 16; s++) {
        const [x, , z] = anchorFor(d, p, s);
        const { along, off } = lineCoords(-1, x, z);
        expect(x, `${d} ${s} first-base side`).toBeLessThan(-15);
        expect(Math.atan2(x, z), `${d} ${s} right of centre`).toBeLessThan(-0.45);
        expect(along, `${d} ${s} past the dugout`).toBeGreaterThan(dugout.along);
        expect(off, `${d} ${s} near the line`).toBeLessThan(16.5);
        expect(off, `${d} ${s} near the line`).toBeGreaterThan(-16);
        expect(Math.hypot(x - MOUND[0], z - MOUND[1]), `${d} ${s} off the infield dirt`).toBeGreaterThan(29.5);
        expect(onField(x, z), `${d} ${s} on field`).toBe(true);
        expect(Math.hypot(x, z), `${d} ${s} clear of the warning track`)
          .toBeLessThan(fenceDistance(Math.atan2(x, z)) - GRASS_EDGE - 1);
        expect(inZone(ZONES.trainer, [x, 0, z]), `${d} ${s} outside the trainer's room`).toBe(false);
      }
    }
  });

  it('long toss partners stand 55-70 m apart and every pair faces its partner', () => {
    const p = roster.find((r) => r.position === 'P')!;
    for (const d of ['longToss', 'partnerCatch'] as const) {
      for (let pair = 0; pair < 4; pair++) {
        const a = anchorFor(d, p, 2 * pair), b = anchorFor(d, p, 2 * pair + 1);
        if (d === 'longToss') {
          expect(dist(a, b), `long toss pair ${pair}`).toBeGreaterThanOrEqual(55);
          expect(dist(a, b), `long toss pair ${pair}`).toBeLessThanOrEqual(70);
        }
        const ya = facingFor(d, p, 2 * pair), yb = facingFor(d, p, 2 * pair + 1);
        expect(Math.sin(ya) * (b[0] - a[0]) + Math.cos(ya) * (b[2] - a[2])).toBeCloseTo(dist(a, b), 6);
        expect(Math.sin(yb) * (a[0] - b[0]) + Math.cos(yb) * (a[2] - b[2])).toBeCloseTo(dist(a, b), 6);
      }
    }
  });

  it('throwing-area drills keep clear of each other, the right fielder and first base', () => {
    const p = roster.find((r) => r.position === 'P')!;
    const rf = roster.find((r) => r.position === 'RF')!;
    const fb = roster.find((r) => r.position === '1B')!;
    const groups = (['longToss', 'partnerCatch', 'pitcherStretch'] as const)
      .map((d) => Array.from({ length: 8 }, (_, s) => anchorFor(d, p, s)));
    groups.push(Array.from({ length: 4 }, (_, s) => anchorFor('flyBalls', rf, s)));
    groups.push(Array.from({ length: 4 }, (_, s) => anchorFor('grounders', fb, s)));
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        for (const a of groups[i]!) {
          for (const b of groups[j]!) expect(dist(a, b), `groups ${i},${j}`).toBeGreaterThan(4);
        }
      }
    }
  });

  it('pitchers shag fly balls only while a hitter is testing at the turtle', () => {
    const [p, p2] = roster.filter((r) => r.position === 'P');
    const h = roster.find((r) => r.position === 'SS')!;
    const mk = (playerId: string, sessionId: string, status: 'working' | 'testing') => ({ playerId, status,
      source: 'watch' as const, sessionId, label: '', lastActivity: '', cwd: '', startedAt: 0, updatedAt: 0 });
    const seen = (other?: ReturnType<typeof mk>) => {
      const out = new Set<string>();
      for (let n = 0; n < 60; n++) {
        const assignments = [mk(p!.id, `s-${n}`, 'working'), ...(other ? [other] : [])];
        out.add(placements({ roster, assignments }, 0).find((x) => x.player.id === p!.id)!.target);
      }
      return out;
    };
    expect(seen().has('shagFlies')).toBe(false);
    expect(seen(mk(h.id, 'hit', 'working')).has('shagFlies')).toBe(false);
    expect(seen(mk(h.id, 'hit', 'testing')).has('shagFlies')).toBe(true);
    // A testing pitcher throws in the bullpen, not at the turtle: no BP.
    expect(seen(mk(p2!.id, 'pen', 'testing')).has('shagFlies')).toBe(false);
  });

  it('on-deck circles follow the Official Baseball Rules diagram', () => {
    // OBR Diagram No. 1: next batter's box is a 5 ft circle, 37 ft to either side of home plate; the line between
    // the centres passes 10 ft behind the plate (centres 74 ft apart).
    expect(FT).toBeCloseTo(0.3048, 6);
    expect(ON_DECK.radius).toBeCloseTo(2.5 * FT, 6);
    expect(ON_DECK.centers).toHaveLength(2);
    const [a, b] = ON_DECK.centers;
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(74 * FT, 6);
    for (const c of ON_DECK.centers) {
      expect(Math.abs(c[0])).toBeCloseTo(37 * FT, 6);
      expect(c[1]).toBeCloseTo(-10 * FT, 6);
      expect(onField(c[0], c[1])).toBe(true);
    }
  });

  it("coaches' boxes follow the Official Baseball Rules diagram", () => {
    // 20 ft long side parallel to the foul line, 15 ft from it; short sides 1-10 ft (we draw the 10 ft maximum)
    // running away from the field; the end farthest from home plate is level with the base, 90 ft down the line.
    expect(COACH_BOX.near).toBeCloseTo(70 * FT, 6);
    expect(COACH_BOX.far).toBeCloseTo(90 * FT, 6);
    expect(COACH_BOX.line).toBeCloseTo(15 * FT, 6);
    expect(COACH_BOX.depth).toBeCloseTo(10 * FT, 6);
    for (const side of [-1, 1] as const) {
      const pts = coachBoxLines(side).map(([x, z]) => lineCoords(side, x, z));
      expect(pts).toHaveLength(4);
      const near = 70 * FT, far = 90 * FT, l = 15 * FT, d = 25 * FT;
      const want = [[near, d], [near, l], [far, l], [far, d]];
      pts.forEach((q, i) => {
        expect(q.along, `side ${side} pt ${i}`).toBeCloseTo(want[i]![0]!, 6);
        expect(q.off, `side ${side} pt ${i}`).toBeCloseTo(want[i]![1]!, 6);
      });
    }
  });
});
