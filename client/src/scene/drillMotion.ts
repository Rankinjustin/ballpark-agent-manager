// Pure, periodic poses for each drill, plus the forward kinematics the ball scripts use to put the ball in a hand.
// No three.js here.
//
// Pose fields:
// - root: offset from the anchor in the player's facing frame (x = his left, y = up, z = forward), metres.
//   For baserunning the facing is 0, so the frame is the world frame (drillScenes subtracts the anchor).
// - yaw: turn added to the anchor facing, radians.
// - armSwing: throwing-arm shoulder pitch in units of pi. 0 hangs, -0.5 back, -1 overhead, -1.5 forward; a full
//   overhand throw runs 0 -> -2, which ends where it started, and the ball leaves the hand at RELEASE_SWING.
//   Positive values swing the arm forward-up the other way (+0.5 = straight out in front). For batting drills it is
//   the swing progress instead: 0 = loaded, 0.5 = contact, 1 = follow-through.
// - crouch: 0 standing .. 1 full catcher's crouch.
// - run: signed leg swing, -1 .. 1.
// - glove: glove-arm shoulder pitch in units of pi (0.5 = straight out in front, 1 = overhead); 0 = automatic.
// - spread: 0..1 swings both arms out to the sides (band pulls).
// - lean: extra torso pitch, radians (+ forward, - back).
// - kneel: 0..1 drops onto the knees (catcher blocking).
// - legsOut: 0..1 kicks the legs out straight in front (feet-first slide).
import type { Drill } from '@bb/shared';
import { FIRST, SECOND, THIRD } from './layout';

export interface Pose {
  root: [number, number, number]; yaw: number; armSwing: number; crouch: number; run: number;
  glove: number; spread: number; lean: number; kneel: number; legsOut: number;
}

/** Every pose source: the drills plus the on-field batting cage at home plate. */
export type PoseKind = Drill | 'cage';

const TAU = Math.PI * 2;

const PERIOD: Record<PoseKind, number> = {
  longToss: 7, partnerCatch: 4, pitcherStretch: 12, pitcherFielding: 6, shagFlies: 7, bullpen: 4,
  grounders: 5, doublePlay: 5, flyBalls: 8, baserunning: 30, blocking: 7, framing: 12, battingPractice: 3.2,
  cage: 4.5,
};

export function drillPeriod(d: PoseKind): number {
  return PERIOD[d];
}

/** Batting drills use armSwing as swing progress. */
export function isBattingDrill(d: Drill | 'cage'): boolean {
  return d === 'battingPractice' || d === 'cage';
}

export function phaseOf(t: number, period: number): number {
  const f = (t % period) / period;
  return f < 0 ? f + 1 : f;
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** 0 before a, 1 after b, smooth in between. */
export function seg(f: number, a: number, b: number): number {
  const x = clamp01((f - a) / (b - a));
  return x * x * (3 - 2 * x);
}

/** 0 -> 1 over [a, b], back to 0 over [c, d]. */
export function bump(f: number, a: number, b: number, c: number, d: number): number {
  return seg(f, a, b) - seg(f, c, d);
}

/** Signed distance from phase c to phase f on the unit circle, in [-0.5, 0.5). */
export function circ(f: number, c: number): number {
  const d = (f - c) % 1;
  return d >= 0.5 ? d - 1 : d < -0.5 ? d + 1 : d;
}

/** Stride oscillation while moving: intensity in 0..1, `strides` full leg cycles per drill period. */
function stride(f: number, strides: number, intensity: number): number {
  return Math.sin(f * TAU * strides) * clamp01(intensity);
}

/** The arm angle (armSwing) at which a thrown ball leaves the hand: up and forward over the shoulder. */
export const RELEASE_SWING = -1.25;
// seg() reaches 0.625 (= -RELEASE_SWING / 2) this far into its window.
const REL_X = (() => {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (m * m * (3 - 2 * m) < 0.625) lo = m; else hi = m; }
  return lo;
})();

/** Overhand throw lasting `dur` whose release (armSwing = RELEASE_SWING) lands exactly on phase `release`. */
export function throwAt(f: number, release: number, dur: number): number {
  const a = release - REL_X * dur;
  return -2 * seg(f, a, a + dur);
}

// Poses are written into `target`, which drillPose/idlePose point at the caller's `out` (or a fresh object).
let target: Pose = newPose();

export function newPose(): Pose {
  return { root: [0, 0, 0], yaw: 0, armSwing: 0, crouch: 0, run: 0, glove: 0, spread: 0, lean: 0, kneel: 0,
    legsOut: 0 };
}

export function copyPose(from: Pose, to: Pose): Pose {
  to.root[0] = from.root[0]; to.root[1] = from.root[1]; to.root[2] = from.root[2];
  to.yaw = from.yaw; to.armSwing = from.armSwing; to.crouch = from.crouch; to.run = from.run; to.glove = from.glove;
  to.spread = from.spread; to.lean = from.lean; to.kneel = from.kneel; to.legsOut = from.legsOut;
  return to;
}

function pose(rx: number, ry: number, rz: number, yaw: number, armSwing: number, crouch: number, run: number): Pose {
  const o = target;
  o.root[0] = rx; o.root[1] = ry; o.root[2] = rz;
  o.yaw = yaw;
  o.armSwing = armSwing;
  o.crouch = clamp01(crouch);
  o.run = Math.min(1, Math.max(-1, run));
  o.glove = 0; o.spread = 0; o.lean = 0; o.kneel = 0; o.legsOut = 0;
  return o;
}

/** Sets the optional fields after pose(). */
function extra(o: Pose, glove: number, spread = 0, lean = 0, kneel = 0, legsOut = 0): Pose {
  o.glove = glove; o.spread = clamp01(spread); o.lean = lean; o.kneel = clamp01(kneel); o.legsOut = clamp01(legsOut);
  return o;
}

/** Glove arm held loose in front of the body (about where the automatic pose puts it). */
const GLOVE_REST = 0.13;
const GLOVE_CHEST = 0.5;

// ---------------------------------------------------------------------------------------------------------------
// Drill timing. Phases (fractions of the period) shared by the poses here and the ball scripts in drillScenes.ts.

/** Catch play: each player throws at `release` and the ball reaches the partner's glove at `arrive`. */
export const CATCH = {
  partnerCatch: { release: 0.2, dur: 0.16, arrive: 0.42, hop: 0, apex: 1.6 },
  longToss: { release: 0.26, dur: 0.14, arrive: 0.5, hop: 1.8, apex: 9 },
} as const;

/** Pitcher fielding practice: mock delivery, coach taps a comebacker, field it, throw to first, ball comes back. */
export const PFP = { toss: 0.1, tap: 0.18, field: 0.36, release: 0.5, arrive: 0.62, back: 0.74, home: 0.92 } as const;

/** Fly balls: fungo contact, catch overhead, throw back in, ball rolls to the coach. */
export const FLY = { contact: 0.06, catchAt: 0.6, release: 0.71, arrive: 0.86, gone: 0.95 } as const;
/** Catch spot (local x, z) relative to the anchor; the player drifts back under the ball. */
export const FLY_CATCH = { flyBalls: [3, -6], shagFlies: [-2.2, -4] } as const;

/** Grounders: fungo contact, field low, throw to first. */
export const GROUND = { contact: 0.1, field: 0.4, release: 0.54, arrive: 0.72, gone: 0.84 } as const;
/** Lateral shuffle (local x) and charge (local z) to the fielding spot. */
export const GROUND_SHUFFLE: [number, number] = [1.4, 0.8];

/** Double play: field, feed the bag, partner catches, pivots, relays to first. */
export const DP = { contact: 0.08, field: 0.34, feed: 0.43, take: 0.5, relay: 0.6, arrive: 0.76, gone: 0.86 } as const;

/** Blocking (per half period; the halves block to either side). */
export const BLOCK = { release: 0.22, bounce: 0.38, hit: 0.45, rest: 0.54, pick: 0.72, toss: 0.82, back: 0.96 } as const;
/** Framing (per quarter period, one pitch to each corner). */
export const FRAME = { release: 0.22, receive: 0.42, set: 0.56, toss: 0.75, back: 0.93 } as const;
/** Corner offsets (local x, glove pitch) for the four framing pitches. */
export const FRAME_CORNERS: [number, number][] = [[0.3, 0.12], [-0.3, 0.12], [0.3, -0.12], [-0.3, -0.12]];

/** Tee work: contact, ball in the net, dropped to the ground, cleared. */
export const TEE = { contact: 0.63, net: 0.69, drop: 0.85, gone: 0.95 } as const;
/** Cage at home plate: BP thrower release, contact, batted-ball flight time (seconds). */
export const CAGE = { release: 0.42, contact: 0.62, flight: 3.2 } as const;

/** Bullpen session: release, mitt, throw back, back in the pitcher's glove. */
export const PEN = { release: 0.578, mitt: 0.7, toss: 0.84, back: 0.98 } as const;

// ---------------------------------------------------------------------------------------------------------------
// Baserunning: a lap on the real basepaths, in world x/z (home plate at the origin).

const R2 = Math.SQRT1_2;
type RunMode = 'stand' | 'run' | 'lead' | 'slide' | 'jog';
interface Key { f: number; x: number; z: number; mode: RunMode }
function onLine(a: readonly number[], b: readonly number[], d: number, off: [number, number] = [0, 0]): [number, number] {
  const L = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
  return [a[0]! + ((b[0]! - a[0]!) * d) / L + off[0], a[1]! + ((b[1]! - a[1]!) * d) / L + off[1]];
}
const HOME: [number, number] = [0, 0];
/** Start a few steps up the first-base line, clear of the turtle over the plate. */
const START = onLine(HOME, FIRST, 3.6);
/** Wide turn before first, out into foul ground, so he can cut the bag on the inside corner. */
const BANANA1 = onLine(HOME, FIRST, 22, [-1.3 * R2, -1.3 * R2]);
const PAST1 = onLine(FIRST, SECOND, 1.2);
const SLIDE_AT = onLine(FIRST, SECOND, 23.4);
const AT2 = onLine(FIRST, SECOND, 27.0);
const LEAD2 = onLine(SECOND, THIRD, 3.4);
const BANANA3 = onLine(SECOND, THIRD, 23, [1.2 * R2, 1.2 * R2]);
const PAST3 = onLine(THIRD, HOME, 5.5);
const BACK3 = onLine(THIRD, HOME, 1.5);
// Walk back in front of the turtle to the start.
const WALK1: [number, number] = [5.5, 6.5];
const WALK2: [number, number] = [0, 4.6];
const WALK3: [number, number] = [-3.4, 4.1];

export const LAP: readonly Key[] = [
  { f: 0.0, x: START[0], z: START[1], mode: 'stand' },
  { f: 0.04, x: START[0], z: START[1], mode: 'run' },
  { f: 0.13, x: BANANA1[0], z: BANANA1[1], mode: 'run' },
  { f: 0.155, x: FIRST[0], z: FIRST[1], mode: 'run' },
  { f: 0.165, x: PAST1[0], z: PAST1[1], mode: 'run' },
  { f: 0.255, x: SLIDE_AT[0], z: SLIDE_AT[1], mode: 'run' },
  { f: 0.275, x: AT2[0], z: AT2[1], mode: 'slide' },
  { f: 0.3, x: AT2[0], z: AT2[1], mode: 'stand' },
  { f: 0.33, x: SECOND[0], z: SECOND[1], mode: 'jog' },
  { f: 0.38, x: LEAD2[0], z: LEAD2[1], mode: 'lead' },
  { f: 0.41, x: LEAD2[0], z: LEAD2[1], mode: 'lead' },
  { f: 0.485, x: BANANA3[0], z: BANANA3[1], mode: 'run' },
  { f: 0.505, x: THIRD[0], z: THIRD[1], mode: 'run' },
  { f: 0.53, x: PAST3[0], z: PAST3[1], mode: 'run' },
  { f: 0.57, x: BACK3[0], z: BACK3[1], mode: 'jog' },
  { f: 0.75, x: WALK1[0], z: WALK1[1], mode: 'jog' },
  { f: 0.82, x: WALK2[0], z: WALK2[1], mode: 'jog' },
  { f: 0.89, x: WALK3[0], z: WALK3[1], mode: 'jog' },
  { f: 0.95, x: START[0], z: START[1], mode: 'jog' },
  { f: 1.0, x: START[0], z: START[1], mode: 'stand' },
];
// Cumulative distance at each key, so the stride follows the ground covered.
const LAP_DIST: number[] = LAP.map(() => 0);
for (let i = 1; i < LAP.length; i++) {
  LAP_DIST[i] = LAP_DIST[i - 1]! + Math.hypot(LAP[i]!.x - LAP[i - 1]!.x, LAP[i]!.z - LAP[i - 1]!.z);
}
const LAP_LEN = LAP_DIST[LAP_DIST.length - 1]!;
/** Half-stride length chosen so a whole number of strides fits the lap (keeps the pose periodic). */
const LAP_STRIDE = LAP_LEN / Math.round(LAP_LEN / 1.1);

const runPt = { x: 0, z: 0, yaw: 0, mode: 'stand' as RunMode, dist: 0, u: 0 };

/** Where the baserunner is at phase f, in world x/z, and what he is doing. */
export function basePathPoint(f: number): Readonly<typeof runPt> {
  let i = 0;
  while (i < LAP.length - 2 && LAP[i + 1]!.f <= f) i++;
  const a = LAP[i]!, b = LAP[i + 1]!;
  const u = clamp01((f - a.f) / (b.f - a.f));
  // The slide decelerates into the bag; everything else runs at a steady pace.
  const e = b.mode === 'slide' ? 1 - (1 - u) * (1 - u) : u;
  runPt.x = a.x + (b.x - a.x) * e;
  runPt.z = a.z + (b.z - a.z) * e;
  runPt.dist = LAP_DIST[i]! + (LAP_DIST[i + 1]! - LAP_DIST[i]!) * e;
  runPt.mode = b.mode;
  runPt.u = u;
  const dx = b.x - a.x, dz = b.z - a.z;
  runPt.yaw = dx * dx + dz * dz > 1e-6 ? Math.atan2(dx, dz) : Math.atan2(FIRST[0] - START[0], FIRST[1] - START[1]);
  return runPt;
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * Pose for a drill at time t (seconds). Pass `out` to reuse an object instead of allocating.
 * `aim` is the yaw (in the drill frame) toward where the player throws after fielding (first base / the bag).
 */
export function drillPose(drill: PoseKind, t: number, out: Pose = newPose(), aim = 1.2): Pose {
  target = out;
  const f = phaseOf(t, PERIOD[drill]);
  switch (drill) {
    case 'longToss':
    case 'partnerCatch': {
      const c = CATCH[drill];
      const dc = circ(f, (0.5 + c.arrive) % 1);
      const receive = seg(dc, -0.12, -0.05) - seg(dc, 0.04, 0.1);
      const reach = bump(f, c.release - c.dur * 0.7, c.release - 0.04, c.release + 0.03, c.release + 0.12);
      // Long toss: crow hop into the throw, walk back to the mark while the partner throws.
      const hop = c.hop * (seg(f, c.release - 0.18, c.release + 0.02) - seg(f, 0.55, 0.74));
      const step = c.hop === 0 ? 0.45 * bump(f, c.release - 0.12, c.release, c.release + 0.1, c.release + 0.25) : 0;
      const moving = c.hop > 0 ? bump(f, c.release - 0.18, c.release - 0.15, c.release - 0.02, c.release + 0.02)
        + 0.5 * bump(f, 0.55, 0.57, 0.72, 0.74) : 0;
      return extra(pose(0, 0, hop + step, 0, throwAt(f, c.release, c.dur),
        0.12 + 0.12 * receive + 0.12 * bump(f, c.release - 0.1, c.release - 0.04, c.release + 0.04, c.release + 0.12),
        stride(f, c.hop > 0 ? 9 : 1, moving)), GLOVE_REST + (GLOVE_CHEST - GLOVE_REST) * receive + 0.3 * reach);
    }
    case 'pitcherStretch': {
      // Arm circles, band pull-aparts, lunges, then a hamstring reach.
      const circles = 4 * clamp01((f - 0.02) / 0.26);
      const band = 0.5 * (seg(f, 0.3, 0.34) - seg(f, 0.57, 0.6));
      const arm = circles + band;
      const v = clamp01((f - 0.34) / 0.22);
      const spread = band > 0.45 ? 0.95 * (0.5 - 0.5 * Math.cos(v * TAU * 3)) : 0;
      const lunge = f > 0.6 && f < 0.8 ? Math.sin((f - 0.6) * 10 * Math.PI) ** 2 : 0;
      const reach = bump(f, 0.82, 0.86, 0.94, 0.98);
      return extra(pose(0, 0, 0.45 * lunge, 0, arm, 0.6 * lunge, 0), 0.1 + arm, spread, 1.25 * reach);
    }
    case 'pitcherFielding': {
      // Mock delivery, break toward the comebacker, field it low, turn and throw to first, jog back to the rubber.
      const leg = 0.8 * bump(f, 0.0, 0.03, 0.05, 0.08);
      const delivery = -0.55 * seg(f, 0.0, 0.06) - 1.45 * seg(f, 0.07, 0.14);
      const toBall = seg(f, 0.2, 0.34) - seg(f, 0.64, 0.88);
      const field = bump(f, 0.28, 0.34, 0.4, 0.45);
      const turn = aim * bump(f, 0.4, 0.46, 0.64, 0.74);
      const moving = bump(f, 0.2, 0.23, 0.31, 0.34) + bump(f, 0.64, 0.67, 0.85, 0.88);
      // After the mock delivery the arm sits at -2 (== 0); the real throw adds another -2.
      const arm = delivery + throwAt(f, PFP.release, 0.12);
      return extra(pose(0.9 * toBall, 0, 0.5 * bump(f, 0.04, 0.09, 0.14, 0.2) + 1.6 * toBall, turn, arm,
        0.12 + 0.6 * field + 0.2 * bump(f, 0.08, 0.12, 0.16, 0.2), leg + stride(f, 14, moving)),
      GLOVE_REST + 0.17 * field, 0, 0.35 * field);
    }
    case 'shagFlies':
    case 'flyBalls': {
      const [cx, cz] = FLY_CATCH[drill];
      const drift = seg(f, 0.12, 0.52);
      const back = seg(f, 0.76, 0.98);
      const crow = 1.1 * bump(f, 0.62, 0.69, 0.76, 0.98);
      const turn = Math.atan2(cx, cz) * bump(f, 0.08, 0.15, 0.45, 0.53);
      const moving = bump(f, 0.1, 0.15, 0.47, 0.52) + bump(f, 0.76, 0.8, 0.94, 0.98);
      const reach = bump(f, 0.5, 0.56, FLY.catchAt + 0.02, FLY.catchAt + 0.07);
      return extra(pose(cx * (drift - back), 0, cz * (drift - back) + crow, turn, throwAt(f, FLY.release, 0.12),
        0.15 * (1 - clamp01(moving)) * (1 - reach), stride(f, 18, moving)),
      GLOVE_REST + (0.95 - GLOVE_REST) * reach);
    }
    case 'bullpen': {
      // Set, leg kick, stride and release, follow-through, reset; glove up for the return throw.
      const strideOut = bump(f, 0.38, 0.52, 0.8, 0.95);
      const arm = -0.55 * seg(f, 0.3, 0.48) - 1.45 * seg(f, 0.5, 0.66);
      const receive = bump(circ(f, PEN.back), -0.08, -0.03, 0.02, 0.06);
      return extra(pose(0, 0.12 * bump(f, 0.25, 0.35, 0.4, 0.48), 0.8 * strideOut,
        -0.35 * bump(f, 0.22, 0.38, 0.48, 0.56), arm, 0.1 + 0.3 * bump(f, 0.5, 0.6, 0.72, 0.85),
        0.8 * bump(f, 0.25, 0.35, 0.42, 0.5)), receive > 0.01 ? GLOVE_REST + (GLOVE_CHEST - GLOVE_REST) * receive : 0);
    }
    case 'grounders': {
      // Ready hop, shuffle across and charge, glove down, transfer, turn and throw to first, back to the spot.
      const [sx, sz] = GROUND_SHUFFLE;
      const go = seg(f, 0.12, 0.36) - seg(f, 0.7, 0.95);
      const field = bump(f, 0.3, 0.37, GROUND.field + 0.04, GROUND.field + 0.1);
      const turn = aim * bump(f, GROUND.field + 0.04, GROUND.field + 0.12, 0.66, 0.76);
      const hop = 0.06 * bump(f, GROUND.contact - 0.04, GROUND.contact - 0.01, GROUND.contact + 0.01,
        GROUND.contact + 0.04);
      const moving = bump(f, 0.12, 0.15, 0.33, 0.36) + bump(f, 0.7, 0.73, 0.92, 0.95);
      return extra(pose(sx * go, hop, sz * go, turn, throwAt(f, GROUND.release, 0.12), 0.32 + 0.53 * field,
        stride(f, 16, moving) * 0.7), GLOVE_REST + 0.17 * field, 0, 0.35 * field);
    }
    case 'doublePlay': {
      // Field the grounder, flip to the bag, follow the throw, drift back.
      const go = seg(f, 0.12, 0.3) - seg(f, 0.7, 0.95);
      const field = bump(f, 0.26, 0.31, DP.field + 0.03, DP.field + 0.08);
      const turn = aim * bump(f, DP.field + 0.02, DP.field + 0.08, 0.62, 0.72);
      const follow = 1.2 * bump(f, DP.feed, DP.feed + 0.1, 0.62, 0.8);
      const moving = bump(f, 0.12, 0.15, 0.27, 0.3) + bump(f, 0.7, 0.73, 0.92, 0.95)
        + bump(f, DP.feed, DP.feed + 0.03, 0.55, 0.6);
      return extra(pose(-0.8 * go + follow * Math.sin(aim), 0, 0.7 * go + follow * Math.cos(aim), turn,
        throwAt(f, DP.feed, 0.08), 0.32 + 0.53 * field, stride(f, 16, moving) * 0.7),
      GLOVE_REST + 0.17 * field, 0, 0.35 * field);
    }
    case 'baserunning': {
      const p = basePathPoint(f);
      const run = Math.sin((p.dist / LAP_STRIDE) * Math.PI);
      if (p.mode === 'lead') {
        // Shuffle off the bag facing the plate, weight low.
        return extra(pose(p.x, 0, p.z, Math.atan2(-p.x, -p.z), 0, 0.35, 0.35 * run), 0.2);
      }
      if (p.mode === 'slide' || p.mode === 'stand') {
        // Feet-first slide into second, then pop up; elsewhere 'stand' is just a set position.
        const down = p.mode === 'slide' ? seg(p.u, 0, 0.35) : f > 0.27 && f < 0.31 ? 1 - seg(f, 0.28, 0.3) : 0;
        return extra(pose(p.x, -0.45 * down, p.z, p.yaw, 0.6 * down, 0.15 + 0.1 * down, run * (1 - down)),
          down > 0 ? 0.9 * down : 0, 0, -1.05 * down, 0, down);
      }
      return pose(p.x, 0, p.z, p.yaw, 0, p.mode === 'jog' ? 0.04 : 0.1, run * (p.mode === 'jog' ? 0.6 : 1));
    }
    case 'blocking': {
      // Two balls in the dirt per period, one to each side: drop to the knees, smother it, pick it up, toss back.
      const g = (f * 2) % 1, side = f < 0.5 ? 1 : -1;
      const k = bump(g, BLOCK.release + 0.04, BLOCK.bounce, 0.6, 0.7);
      const pick = bump(g, 0.6, 0.66, BLOCK.pick, BLOCK.pick + 0.05);
      const up = bump(g, BLOCK.pick, BLOCK.pick + 0.05, BLOCK.toss + 0.05, BLOCK.back);
      return extra(pose(side * 0.45 * k, 0, 0.15 * k + 0.25 * pick, 0, throwAt(g, BLOCK.toss, 0.12),
        0.9 - 0.4 * up, 0), 0.42 - 0.24 * k + 0.1 * pick, 0, 0.35 * k + 0.35 * pick, k);
    }
    case 'framing': {
      const q = (f * 4) % 1, i = Math.floor(f * 4) % 4;
      const [lx, ly] = FRAME_CORNERS[i]!;
      // Reach to the pitch, then pull it back toward the zone (the "frame"), then throw it back.
      const at = seg(q, FRAME.release, FRAME.receive - 0.02) - seg(q, FRAME.set + 0.15, FRAME.back);
      const frame = 1 - 0.75 * seg(q, FRAME.receive + 0.02, FRAME.set);
      return extra(pose(lx * at * frame, 0, 0, 0.4 * lx * at * frame, throwAt(q, FRAME.toss, 0.12),
        0.92 - 0.35 * bump(q, FRAME.set + 0.05, FRAME.toss - 0.05, FRAME.toss + 0.05, FRAME.back), 0),
      0.42 + ly * at * frame);
    }
    case 'battingPractice': {
      const swing = seg(f, 0.58, 0.68) - seg(f, 0.85, 0.98);
      const strideIn = bump(f, 0.45, 0.58, 0.85, 0.98);
      return pose(0, 0, 0, 0, swing + 0.04 * Math.sin(f * TAU * 3) * (1 - seg(f, 0.4, 0.5)),
        0.18 + 0.08 * strideIn, 0.3 * strideIn);
    }
    case 'cage': {
      // Timed to the BP thrower: load as he releases, stride, full swing through contact, hold the finish.
      const swing = seg(f, CAGE.contact - 0.05, CAGE.contact + 0.05) - seg(f, 0.86, 0.99);
      const strideIn = bump(f, 0.4, 0.55, 0.86, 0.99);
      return pose(0, 0, 0, 0, swing + 0.04 * Math.sin(f * TAU * 3) * (1 - seg(f, 0.35, 0.45)),
        0.18 + 0.08 * strideIn, 0.3 * strideIn);
    }
  }
}

/** Standing around in the dugout or a waiting line; `seed` desynchronises players. */
export function idlePose(t: number, seed: number, out: Pose = newPose()): Pose {
  target = out;
  const f = phaseOf(t + seed * 0.37, 7);
  return pose(0, 0, 0, 0.25 * Math.sin(f * TAU + seed), 0, 0.03 + 0.03 * Math.sin(f * TAU * 2), 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Helper figures (coaches, receivers, the pivot man). Phase f is the drill phase.

/** Catch at `arrive` (glove up), throw at `release` (overhand, `dur` long). A negative phase switches that part off. */
export function catchThrowPose(f: number, arrive: number, release: number, dur: number, out: Pose,
  crouch = 0.1): Pose {
  target = out;
  const receive = arrive < 0 ? 0 : bump(circ(f, arrive), -0.1, -0.04, 0.03, 0.08);
  const arm = release < 0 ? 0 : throwAt(f, release, dur);
  return extra(pose(0, 0, 0, 0, arm, crouch + 0.1 * receive, 0), GLOVE_REST + (GLOVE_CHEST - GLOVE_REST) * receive);
}

/** Fungo coach: batting stance, swing through `contact`. armSwing is swing progress. */
export function fungoPose(f: number, contact: number, out: Pose): Pose {
  target = out;
  const s = 0.5 * seg(f, contact - 0.05, contact) + 0.5 * seg(f, contact, contact + 0.05)
    - seg(f, contact + 0.18, contact + 0.32);
  return pose(0, 0, 0, 0, s, 0.12 + 0.1 * bump(f, contact - 0.06, contact - 0.02, contact + 0.04, contact + 0.1), 0);
}

/** Pivot man at second: take the feed, step across, relay to first. Position and yaw are set by the scene. */
export function pivotPose(f: number, out: Pose): Pose {
  target = out;
  const moving = bump(f, 0.26, 0.29, 0.41, 0.45) + bump(f, 0.7, 0.73, 0.92, 0.95);
  const receive = bump(f, DP.take - 0.08, DP.take - 0.03, DP.take + 0.02, DP.take + 0.06);
  return extra(pose(0, 0, 0, 0, throwAt(f, DP.relay, 0.1), 0.15 + 0.1 * receive, stride(f, 14, moving)),
  GLOVE_REST + (GLOVE_CHEST - GLOVE_REST) * receive);
}

/** BP thrower behind the L-screen at the cage: short-arm throw at CAGE.release, reach into the bucket after. */
export function bpThrowerPose(t: number, out: Pose): Pose {
  target = out;
  const f = phaseOf(t, PERIOD.cage);
  const bucket = bump(f, 0.72, 0.8, 0.9, 0.98);
  return extra(pose(0, 0, 0, 0, throwAt(f, CAGE.release, 0.14), 0.12 + 0.5 * bucket, 0), GLOVE_REST, 0,
    0.3 * bump(f, CAGE.release - 0.04, CAGE.release + 0.02, CAGE.release + 0.08, 0.6) + 0.5 * bucket);
}

/** Bullpen catcher in his crouch: receive the pitch at PEN.mitt, throw it back at PEN.toss. */
export function penCatcherPose(t: number, out: Pose): Pose {
  target = out;
  const f = phaseOf(t, PERIOD.bullpen);
  const receive = bump(f, PEN.mitt - 0.12, PEN.mitt - 0.03, PEN.mitt + 0.04, PEN.mitt + 0.1);
  const rise = bump(f, PEN.mitt + 0.04, PEN.toss - 0.06, PEN.toss + 0.06, PEN.back);
  return extra(pose(0, 0, 0, 0, throwAt(f, PEN.toss, 0.12), 0.9 - 0.35 * rise, 0), 0.42 + 0.06 * receive);
}

// ---------------------------------------------------------------------------------------------------------------
// Rig angles and forward kinematics. PlayerFigure's applyPose drives the bones from rigAngles(); handPoint() runs
// the same chain in plain maths so ball scripts can put the ball in a hand or glove.

/** Figure dimensions in metres: a real body's, which the skin in player.bin is made for (checked by a test). */
export const RIG = {
  hipX: 0.105, thigh: 0.45, shin: 0.51, ankle: 0.44, shoulderX: 0.2, shoulderY: 0.46, upperArm: 0.27, forearm: 0.33,
  hand: [0, -0.33, 0.02] as const, glove: [0, -0.37, 0.035] as const,
};

/** Where the bat meets the ball in the batter's own frame (x = toward the ball's way out, z = in front of him), by drill. */
export const HIT = { cage: [0.35, 0.95, 0.9], battingPractice: [0.56, 0.79, 0], fungo: [0.61, 0.97, 0.5] } as const;

export interface RigAngles {
  hipsY: number; torsoX: number; torsoY: number;
  thighLx: number; thighLz: number; thighRx: number; thighRz: number; kneeL: number; kneeR: number;
  shTx: number; shTz: number; elT: number; shGx: number; shGz: number; elG: number;
}

export function newRigAngles(): RigAngles {
  return { hipsY: 0, torsoX: 0, torsoY: 0, thighLx: 0, thighLz: 0, thighRx: 0, thighRz: 0, kneeL: 0, kneeR: 0,
    shTx: 0, shTz: 0, elT: 0, shGx: 0, shGz: 0, elG: 0 };
}

/** Bone angles for a non-batting pose. Throwing arm T, glove arm G; the left arm sits at +x. */
export function rigAngles(p: Pose, throwsLeft: boolean, o: RigAngles): RigAngles {
  const c = p.crouch, run = p.run, k = p.kneel, L = p.legsOut;
  const a1 = 1.25 * c, a2 = 0.95 * c;
  o.hipsY = mix(RIG.thigh * Math.cos(a1) + RIG.shin * Math.cos(a2) + 0.012, RIG.thigh + 0.075, k);
  o.thighLx = mix(-a1 - run * 0.65, 0, k) - 1.3 * L;
  o.thighRx = mix(-a1 + run * 0.65, 0, k) - 1.3 * L;
  o.thighLz = 0.2 * c * (1 - k);
  o.thighRz = -0.2 * c * (1 - k);
  o.kneeL = mix(2.2 * c + 0.2 * Math.abs(run) + 1.1 * Math.max(0, -run), 1.5, k) * (1 - L);
  o.kneeR = mix(2.2 * c + 0.2 * Math.abs(run) + 1.1 * Math.max(0, run), 1.5, k) * (1 - L);
  o.torsoX = 0.45 * c * (1 - k) + 0.12 * Math.abs(run) + p.lean;

  // armSwing 0 -> -2 is one overhand throw; how far "into" the throw we are, 0..1..0.
  // A second throw in one period runs -2 -> -4; fold it back onto 0 -> -2.
  const into = Math.sin(Math.PI * clamp01(((-p.armSwing) % 2) / 2));
  // The running arm swing fades out as a throw starts and back in as it finishes (no pop at either end).
  const folded = (-p.armSwing) % 2;
  const throwing = p.armSwing < 0 ? seg(folded, 0, 0.15) * (1 - seg(folded, 1.85, 2)) : 0;
  const outT = throwsLeft ? 1 : -1;
  const swingT = (1 - throwing) * run * 0.7 * (throwsLeft ? 1 : -1);
  const spread = (p.spread * Math.PI) / 2;
  o.shTx = -p.armSwing * Math.PI + swingT;
  o.shTz = outT * (0.12 + 0.3 * into + spread);
  o.elT = -(0.25 + 1.0 * into + 1.1 * Math.abs(run));
  const swingG = run * 0.7 * (throwsLeft ? -1 : 1);
  if (p.glove !== 0) {
    o.shGx = -p.glove * Math.PI + swingG * 0.5;
    o.elG = -0.3 - 0.6 * Math.abs(run);
  } else {
    o.shGx = -0.3 - 1.0 * c - 1.1 * into + swingG;
    o.elG = -(0.35 + 0.5 * c + 0.4 * into + 1.1 * Math.abs(run));
  }
  o.shGz = -outT * (0.12 + 0.15 * c + spread);
  o.torsoY = (throwsLeft ? 1 : -1) * 0.35 * into;
  return o;
}

const scratchAngles = newRigAngles();

/**
 * Where the throwing hand (glove = false) or the glove (glove = true) is for pose p, in the frame the pose's root is
 * given in: root -> yaw -> hips -> torso -> shoulder -> elbow, exactly as the rig nests its groups. Writes `out`.
 */
export function handPoint(p: Pose, throwsLeft: boolean, glove: boolean, out: number[]): number[] {
  const a = rigAngles(p, throwsLeft, scratchAngles);
  const left = glove ? !throwsLeft : throwsLeft;
  const sx = glove ? a.shGx : a.shTx, sz = glove ? a.shGz : a.shTz, el = glove ? a.elG : a.elT;
  const h = glove ? RIG.glove : RIG.hand;
  // Elbow: Rx(el), hung UPPER_ARM below the shoulder.
  let x: number = h[0];
  let y = h[1] * Math.cos(el) - h[2] * Math.sin(el);
  let z = h[1] * Math.sin(el) + h[2] * Math.cos(el);
  y -= RIG.upperArm;
  // Shoulder: Euler XYZ = Rx(sx) * Rz(sz).
  let x2 = x * Math.cos(sz) - y * Math.sin(sz);
  let y2 = x * Math.sin(sz) + y * Math.cos(sz);
  x = x2; y = y2;
  y2 = y * Math.cos(sx) - z * Math.sin(sx);
  let z2 = y * Math.sin(sx) + z * Math.cos(sx);
  y = y2; z = z2;
  x += left ? RIG.shoulderX : -RIG.shoulderX;
  y += RIG.shoulderY;
  // Torso: Euler XYZ = Rx(torsoX) * Ry(torsoY).
  x2 = x * Math.cos(a.torsoY) + z * Math.sin(a.torsoY);
  z2 = -x * Math.sin(a.torsoY) + z * Math.cos(a.torsoY);
  x = x2; z = z2;
  y2 = y * Math.cos(a.torsoX) - z * Math.sin(a.torsoX);
  z2 = y * Math.sin(a.torsoX) + z * Math.cos(a.torsoX);
  y = y2 + a.hipsY; z = z2;
  // Figure yaw, then the root offset.
  const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
  out[0] = p.root[0] + x * cy + z * sy;
  out[1] = p.root[1] + y;
  out[2] = p.root[2] - x * sy + z * cy;
  return out;
}
