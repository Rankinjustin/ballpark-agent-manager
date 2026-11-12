import { describe, expect, it } from 'vitest';
import { loadRoster, type RosterEntry } from '@bb/shared';
import {
  arc, BALL_R, grounderRoll, helperClass, hiddenHelpers, makeScene, newSceneFrame, sceneCycle, sceneFrame, type SceneCtx,
} from '../src/scene/drillScenes';
import {
  CAGE, CATCH, drillPeriod, drillPose, FLY, GROUND, handPoint, newPose, PEN, penCatcherPose, RIG, type PoseKind,
} from '../src/scene/drillMotion';
import { FIRST, SECOND, THIRD, onField } from '../src/scene/layout';
import { SHOULDER_X, SHOULDER_Y, UPPER_ARM } from '../src/scene/figureParts';

const roster = loadRoster('brewers2026');
const byPos = (pos: RosterEntry['position']) => roster.find((p) => p.position === pos)!;
const P = byPos('P'), C = byPos('C'), SS = byPos('SS'), CF = byPos('CF'), DH = byPos('DH'), B1 = byPos('1B');
const dist3 = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

function scene(kind: PoseKind, p: RosterEntry, slot = 0): SceneCtx {
  const s = makeScene(kind, p, slot);
  expect(s, `${kind} scene`).not.toBeNull();
  return s!;
}

/** Ball 0 position at drill phase f (t = f * period). */
function ballAt(ctx: SceneCtx, f: number, i = 0) {
  const fr = sceneFrame(ctx, f * ctx.period, newSceneFrame());
  return { on: fr.balls[i]!.on, p: [...fr.balls[i]!.p] };
}

const SCENES: [PoseKind, RosterEntry][] = [
  ['partnerCatch', SS], ['longToss', CF], ['pitcherStretch', P], ['pitcherFielding', P], ['shagFlies', P],
  ['flyBalls', CF], ['grounders', SS], ['grounders', B1], ['doublePlay', SS], ['baserunning', CF], ['blocking', C],
  ['framing', C], ['battingPractice', DH], ['cage', SS], ['bullpen', P],
];

describe('ball flight', () => {
  it('arc starts and ends on its endpoints and is a parabola', () => {
    const a = [0, 1.9, 0], b = [0, 1.5, 14], o = [0, 0, 0];
    expect(dist3(arc(a, b, 3, 0, o), a)).toBeLessThan(1e-9);
    expect(dist3(arc(a, b, 3, 1, o), b)).toBeLessThan(1e-9);
    // Equal time steps -> constant second difference in height (constant gravity), linear ground track.
    const ys = [0, 0.25, 0.5, 0.75, 1].map((u) => arc(a, b, 3, u, o)[1]);
    const d2 = ys.slice(2).map((y, i) => y! - 2 * ys[i + 1]! + ys[i]!);
    for (const d of d2) expect(d).toBeCloseTo(d2[0]!, 9);
    expect(arc(a, b, 3, 0.5, o)[1]).toBeCloseTo((1.9 + 1.5) / 2 + 3, 9);
    expect(arc(a, b, 3, 0.5, o)[2]).toBeCloseTo(7, 9);
  });

  it('a grounder stays at ground height give or take its bounces, and ends at the glove', () => {
    const a = [0, 0.9, 0], b = [1, 0.35, 25], o = [0, 0, 0];
    for (let i = 0; i <= 200; i++) {
      const u = i / 200;
      const p = grounderRoll(a, b, u, o);
      expect(p[1], `u=${u}`).toBeGreaterThanOrEqual(BALL_R - 1e-9);
      if (u > 0.15 && u < 0.9) expect(p[1], `u=${u}`).toBeLessThanOrEqual(0.75);
    }
    expect(dist3(grounderRoll(a, b, 0, o), a)).toBeLessThan(1e-9);
    expect(dist3(grounderRoll(a, b, 1, o), b)).toBeLessThan(1e-9);
    // It does bounce: the height goes up again after touching down.
    const hs = Array.from({ length: 101 }, (_, i) => grounderRoll(a, b, i / 100, o)[1]!);
    let rises = 0;
    for (let i = 2; i < hs.length; i++) if (hs[i - 1]! - hs[i - 2]! < 0 && hs[i]! - hs[i - 1]! > 0) rises++;
    expect(rises).toBeGreaterThanOrEqual(2);
  });
});

describe('drill scenes', () => {
  it('every scene is periodic: player pose, balls and helpers repeat each cycle', () => {
    for (const [k, p] of SCENES) {
      const ctx = scene(k, p);
      const T = sceneCycle(ctx);
      for (const t of [0.13, 1.7, 5.31, 11.9]) {
        const a = sceneFrame(ctx, t, newSceneFrame()), b = sceneFrame(ctx, t + T, newSceneFrame());
        for (let i = 0; i < 3; i++) expect(a.player.root[i]).toBeCloseTo(b.player.root[i]!, 6);
        a.balls.forEach((ball, i) => {
          expect(ball.on, `${k} ball ${i} on @${t}`).toBe(b.balls[i]!.on);
          if (ball.on) expect(dist3(ball.p, b.balls[i]!.p), `${k} ball ${i} @${t}`).toBeLessThan(1e-6);
        });
        a.actors.forEach((ac, i) => expect(dist3(ac.p, b.actors[i]!.p), `${k} actor ${i}`).toBeLessThan(1e-6));
      }
    }
  });

  it('the ball never teleports while it is in play (hand -> flight -> glove is continuous)', () => {
    for (const [k, p] of SCENES) {
      const ctx = scene(k, p);
      if (ctx.balls === 0) continue;
      const T = sceneCycle(ctx), n = Math.round(T * 240), dt = T / n;
      const prev = newSceneFrame(), cur = newSceneFrame();
      sceneFrame(ctx, 0, prev);
      let maxSpeed = 0;
      for (let i = 1; i <= n; i++) {
        sceneFrame(ctx, i * dt, cur);
        for (let b = 0; b < ctx.balls; b++) {
          if (cur.balls[b]!.on && prev.balls[b]!.on) {
            maxSpeed = Math.max(maxSpeed, dist3(cur.balls[b]!.p, prev.balls[b]!.p) / dt);
          }
        }
        for (let b = 0; b < 3; b++) {
          prev.balls[b]!.on = cur.balls[b]!.on;
          prev.balls[b]!.p[0] = cur.balls[b]!.p[0]; prev.balls[b]!.p[1] = cur.balls[b]!.p[1];
          prev.balls[b]!.p[2] = cur.balls[b]!.p[2];
        }
      }
      // A hard BP line drive or a bullpen fastball is the fastest thing here (~40 m/s).
      expect(maxSpeed, k).toBeLessThan(48);
      expect(maxSpeed, k).toBeGreaterThan(5);
    }
  });

  it('catch play: the ball leaves the thrower hand and ends in the partner glove', () => {
    for (const kind of ['partnerCatch', 'longToss'] as const) {
      const ctx = scene(kind, SS, 0);
      const c = CATCH[kind], Pd = drillPeriod(kind);
      const pose = newPose(), hand = [0, 0, 0], glove = [0, 0, 0];
      handPoint(drillPose(kind, c.release * Pd, pose), SS.throws === 'L', false, hand);
      expect(dist3(ballAt(ctx, c.release + 1e-6).p, hand), `${kind} release`).toBeLessThan(0.05);
      // Partner stands L metres in front, facing back; his frame is rotated half a turn.
      drillPose(kind, c.arrive * Pd + Pd / 2, pose);
      handPoint(pose, false, true, glove);
      const inMine = [-glove[0]!, glove[1]!, ctx.partnerDist - glove[2]!];
      expect(dist3(ballAt(ctx, c.arrive - 1e-6).p, inMine), `${kind} catch`).toBeLessThan(0.05);
      // Long toss is a long arc: well above both players at the midpoint.
      const mid = ballAt(ctx, (c.release + c.arrive) / 2).p[1]!;
      expect(mid, kind).toBeGreaterThan(kind === 'longToss' ? 8 : 2);
      expect(ctx.partnerDist, kind).toBeGreaterThan(kind === 'longToss' ? 35 : 12);
    }
  });

  it('only the even slot of a throwing pair owns the ball', () => {
    expect(scene('partnerCatch', SS, 0).balls).toBe(1);
    expect(scene('partnerCatch', SS, 1).balls).toBe(0);
  });

  it('fly balls go up high from the home-plate side and come down in the glove overhead', () => {
    const ctx = scene('flyBalls', CF);
    const start = ballAt(ctx, FLY.contact + 1e-6).p;
    expect(start[2], 'hit from in front (toward home)').toBeGreaterThan(30);
    let apex = 0;
    for (let f = FLY.contact; f < FLY.catchAt; f += 0.01) apex = Math.max(apex, ballAt(ctx, f).p[1]!);
    expect(apex).toBeGreaterThan(18);
    const fr = sceneFrame(ctx, FLY.catchAt * ctx.period - 1e-6, newSceneFrame());
    const g = handPoint(fr.player, CF.throws === 'L', true, [0, 0, 0]);
    expect(dist3(fr.balls[0]!.p, g)).toBeLessThan(0.05);
    expect(g[1]).toBeGreaterThan(1.9); // overhead catch
  });

  it('grounders roll along the ground to the fielder, who throws to a receiver at first base', () => {
    const ctx = scene('grounders', SS);
    for (let f = GROUND.contact + 0.03; f < GROUND.field - 0.02; f += 0.005) {
      expect(ballAt(ctx, f).p[1], `f=${f}`).toBeLessThan(0.8);
    }
    const fr = sceneFrame(ctx, GROUND.field * ctx.period - 1e-6, newSceneFrame());
    expect(dist3(fr.balls[0]!.p, handPoint(fr.player, false, true, [0, 0, 0]))).toBeLessThan(0.05);
    expect(fr.player.crouch).toBeGreaterThan(0.7);
    // Receiver near the first-base bag, in world coordinates.
    const w = ctx.toWorld(fr.actors[1]!.p, [0, 0, 0]);
    expect(Math.hypot(w[0]! - FIRST[0], w[2]! - FIRST[1])).toBeLessThan(5);
    // Coach with the fungo is between the fielder and home plate.
    const cw = ctx.toWorld(fr.actors[0]!.p, [0, 0, 0]);
    expect(Math.hypot(cw[0]!, cw[2]!)).toBeLessThan(12);
    expect(fr.actors[0]!.batting).toBe(true);
  });

  it('double play: feed reaches the man at second, who relays to first', () => {
    const ctx = scene('doublePlay', SS);
    const fr = newSceneFrame();
    let nearBag = false, nearFirst = false;
    for (let f = 0; f < 1; f += 0.005) {
      sceneFrame(ctx, f * ctx.period, fr);
      if (!fr.balls[0]!.on) continue;
      const w = ctx.toWorld(fr.balls[0]!.p, [0, 0, 0]);
      if (Math.hypot(w[0]! - SECOND[0], w[2]! - SECOND[1]) < 1.6) nearBag = true;
      if (Math.hypot(w[0]! - FIRST[0], w[2]! - FIRST[1]) < 4) nearFirst = true;
    }
    expect(nearBag).toBe(true);
    expect(nearFirst).toBe(true);
  });

  it('baserunning follows the basepaths: touches every base and slides once', () => {
    const ctx = scene('baserunning', CF, 2);
    const fr = newSceneFrame();
    const near = [Infinity, Infinity, Infinity];
    let slid = false;
    for (let f = 0; f < 1; f += 0.002) {
      sceneFrame(ctx, f * ctx.period, fr);
      const w = ctx.toWorld(fr.player.root, [0, 0, 0]);
      expect(onField(w[0]!, w[2]!), `on field f=${f}`).toBe(true);
      [FIRST, SECOND, THIRD].forEach((b, i) => { near[i] = Math.min(near[i]!, Math.hypot(w[0]! - b[0], w[2]! - b[1])); });
      if (fr.player.legsOut > 0.8) slid = true;
      // Never runs through the turtle over home plate.
      expect(Math.hypot(w[0]!, w[2]! + 0.6), `turtle f=${f}`).toBeGreaterThan(3);
    }
    for (const d of near) expect(d).toBeLessThan(1.6);
    expect(slid).toBe(true);
  });

  it('cage: the BP pitch reaches the plate, and batted balls fly out onto the field', () => {
    const ctx = scene('cage', SS);
    const T = sceneCycle(ctx);
    const fr = newSceneFrame();
    const contact = sceneFrame(ctx, CAGE.contact * ctx.period - 1e-4, newSceneFrame()).balls[0]!.p;
    const cw = ctx.toWorld(contact, [0, 0, 0]);
    expect(Math.hypot(cw[0]!, cw[2]!)).toBeLessThan(1);
    let far = 0;
    for (let t = 0; t < T; t += 0.02) {
      sceneFrame(ctx, t, fr);
      if (!fr.balls[1]!.on) continue;
      const w = ctx.toWorld(fr.balls[1]!.p, [0, 0, 0]);
      far = Math.max(far, Math.hypot(w[0]!, w[2]!));
      if (Math.hypot(w[0]!, w[2]!) > 4) expect(onField(w[0]!, w[2]!), `t=${t}`).toBe(true);
    }
    expect(far).toBeGreaterThan(50);
  });

  it('bullpen: the pitch ends in the bullpen catcher mitt', () => {
    const ctx = scene('bullpen', P);
    const t = PEN.mitt * ctx.period - 1e-6;
    const fr = sceneFrame(ctx, t, newSceneFrame());
    const g = handPoint(penCatcherPose(t, newPose()), false, true, [0, 0, 0]);
    const c = ctx.catcher!;
    const cc = Math.cos(c.yaw), cs = Math.sin(c.yaw);
    const inMine = [c.p[0] + g[0]! * cc + g[2]! * cs, c.p[1] + g[1]!, c.p[2] - g[0]! * cs + g[2]! * cc];
    expect(dist3(fr.balls[0]!.p, inMine)).toBeLessThan(0.05);
  });

  it('tee work: the ball comes off the tee into the net', () => {
    const ctx = scene('battingPractice', DH);
    const fr = newSceneFrame();
    let maxZ = -Infinity;
    for (let f = 0; f < 1; f += 0.005) {
      sceneFrame(ctx, f * ctx.period, fr);
      if (fr.balls[0]!.on) maxZ = Math.max(maxZ, ctx.toWorld(fr.balls[0]!.p, [0, 0, 0])[2]!);
    }
    const anchorZ = ctx.anchor[2];
    expect(maxZ - anchorZ).toBeGreaterThan(2);
    expect(maxZ - anchorZ).toBeLessThan(2.5);
  });

  it('blocking: a coach throws the ball into the dirt in front of the kneeling catcher', () => {
    const ctx = scene('blocking', C);
    const fr = newSceneFrame();
    let lowFront = false, knelt = false;
    for (let f = 0; f < 1; f += 0.004) {
      sceneFrame(ctx, f * ctx.period, fr);
      if (fr.player.kneel > 0.9) knelt = true;
      const b = fr.balls[0]!.p;
      if (fr.balls[0]!.on && b[1]! < 0.1 && b[2]! > 0.5 && b[2]! < 2) lowFront = true;
    }
    expect(knelt).toBe(true);
    expect(lowFront).toBe(true);
    expect(fr.actors[0]!.p[2]).toBeGreaterThan(6);
  });

  it('waiting-line pitchers at pitcher fielding practice have no scene of their own', () => {
    expect(makeScene('pitcherFielding', P, 1)).toBeNull();
    expect(makeScene('cage', SS, 1)).toBeNull();
  });

  it('pitchers never get a batting scene', () => {
    for (const p of roster.filter((r) => r.position === 'P')) {
      expect(makeScene('cage', p, 0)?.batting ?? false).toBe(false);
    }
  });

  it('rig dimensions match the figure geometry', () => {
    expect(RIG.shoulderX).toBe(SHOULDER_X);
    expect(RIG.shoulderY).toBe(SHOULDER_Y);
    expect(RIG.upperArm).toBe(UPPER_ARM);
  });

  it('sceneFrame does not allocate the frame (writes into out)', () => {
    const ctx = scene('grounders', SS);
    const out = newSceneFrame();
    const b0 = out.balls[0], a0 = out.actors[0], pl = out.player;
    sceneFrame(ctx, 1.23, out);
    expect(out.balls[0]).toBe(b0);
    expect(out.actors[0]).toBe(a0);
    expect(out.player).toBe(pl);
  });
});

describe('helper caps', () => {
  it('shows at most 2 fungo coaches at home and 1 receiver at first, across all drills', () => {
    const inf = roster.filter((p) => ['1B', '2B', 'SS', '3B'].includes(p.position));
    const pitchers = roster.filter((p) => p.position === 'P').slice(0, 2);
    const ctxs = [...inf.map((p, i) => makeScene('grounders', p, i)), makeScene('doublePlay', SS, 0),
      ...pitchers.map((p, i) => makeScene(i === 0 ? 'pitcherFielding' : 'pitcherStretch', p, i)),
      makeScene('flyBalls', CF, 0), null];
    const hidden = hiddenHelpers(ctxs);
    expect(hidden).toHaveLength(ctxs.length);
    let coaches = 0, receivers = 0, far = 0;
    ctxs.forEach((c, i) => c?.actors.forEach((a, k) => {
      if (hidden[i]!.includes(k)) return;
      const cls = helperClass(c, k);
      if (cls === 'homeFungo') coaches++;
      if (cls === 'firstReceiver') receivers++;
      if (a.role === 'coach' && cls === null) far++;
    }));
    console.log('PT helpers visible', { coaches, receivers, far });
    expect(coaches).toBe(2);
    expect(receivers).toBe(1);
    expect(far).toBe(1); // the fly-ball fungo coach is out in the outfield, not capped
    // Pivot men and partners are never hidden.
    ctxs.forEach((c, i) => c?.actors.forEach((a, k) => {
      if (a.role === 'pivot' || a.role === 'partner') expect(hidden[i]).not.toContain(k);
    }));
  });
});
