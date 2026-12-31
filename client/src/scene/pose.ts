// What a body can do, in both sports: the pose fields, the throwing arm, standing around, and where a hand is. No three.js here.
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
// - close: 0..1 brings both hands together in front, at the height armSwing and glove say (a two-handed catch).
// - tuck: 0..1 bends the throwing arm to hold a ball against the body; with close, both arms hold it at the chest.
// - kick: extra forward swing of the right leg, radians; back (negative) bends its knee.

export interface Pose {
  root: [number, number, number]; yaw: number; armSwing: number; crouch: number; run: number;
  glove: number; spread: number; lean: number; kneel: number; legsOut: number;
  close: number; tuck: number; kick: number;
}

export const TAU = Math.PI * 2;

export function phaseOf(t: number, period: number): number {
  const f = (t % period) / period;
  return f < 0 ? f + 1 : f;
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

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
export function stride(f: number, strides: number, intensity: number): number {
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

// Poses are written into `target`: every pose function first points it at its caller's `out` (or a fresh object).
let target: Pose = newPose();
export function writeTo(out: Pose): void { target = out; }

export function newPose(): Pose {
  return { root: [0, 0, 0], yaw: 0, armSwing: 0, crouch: 0, run: 0, glove: 0, spread: 0, lean: 0, kneel: 0,
    legsOut: 0, close: 0, tuck: 0, kick: 0 };
}

export function copyPose(from: Pose, to: Pose): Pose {
  to.root[0] = from.root[0]; to.root[1] = from.root[1]; to.root[2] = from.root[2];
  to.yaw = from.yaw; to.armSwing = from.armSwing; to.crouch = from.crouch; to.run = from.run; to.glove = from.glove;
  to.spread = from.spread; to.lean = from.lean; to.kneel = from.kneel; to.legsOut = from.legsOut;
  to.close = from.close; to.tuck = from.tuck; to.kick = from.kick;
  return to;
}

export function pose(rx: number, ry: number, rz: number, yaw: number, armSwing: number, crouch: number, run: number): Pose {
  const o = target;
  o.root[0] = rx; o.root[1] = ry; o.root[2] = rz;
  o.yaw = yaw;
  o.armSwing = armSwing;
  o.crouch = clamp01(crouch);
  o.run = Math.min(1, Math.max(-1, run));
  o.glove = 0; o.spread = 0; o.lean = 0; o.kneel = 0; o.legsOut = 0;
  o.close = 0; o.tuck = 0; o.kick = 0;
  return o;
}

/** Sets the optional fields after pose(). */
export function extra(o: Pose, glove: number, spread = 0, lean = 0, kneel = 0, legsOut = 0): Pose {
  o.glove = glove; o.spread = clamp01(spread); o.lean = lean; o.kneel = clamp01(kneel); o.legsOut = clamp01(legsOut);
  return o;
}

/** Glove arm held loose in front of the body (about where the automatic pose puts it). */
export const GLOVE_REST = 0.13;
export const GLOVE_CHEST = 0.5;

/** Standing around in the dugout or a waiting line; `seed` desynchronises players. */
export function idlePose(t: number, seed: number, out: Pose = newPose()): Pose {
  writeTo(out);
  const f = phaseOf(t + seed * 0.37, 7);
  return pose(0, 0, 0, 0.25 * Math.sin(f * TAU + seed), 0, 0.03 + 0.03 * Math.sin(f * TAU * 2), 0);
}

/** Catch at `arrive` (glove up), throw at `release` (overhand, `dur` long). A negative phase switches that part off. */
export function catchThrowPose(f: number, arrive: number, release: number, dur: number, out: Pose,
  crouch = 0.1): Pose {
  writeTo(out);
  const receive = arrive < 0 ? 0 : bump(circ(f, arrive), -0.1, -0.04, 0.03, 0.08);
  const arm = release < 0 ? 0 : throwAt(f, release, dur);
  return extra(pose(0, 0, 0, 0, arm, crouch + 0.1 * receive, 0), GLOVE_REST + (GLOVE_CHEST - GLOVE_REST) * receive);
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
  /** How far the forearms turn inward. */
  elTz: number; elGz: number;
}

export function newRigAngles(): RigAngles {
  return { hipsY: 0, torsoX: 0, torsoY: 0, thighLx: 0, thighLz: 0, thighRx: 0, thighRz: 0, kneeL: 0, kneeR: 0,
    shTx: 0, shTz: 0, elT: 0, shGx: 0, shGz: 0, elG: 0, elTz: 0, elGz: 0 };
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

  const both = p.tuck * p.close;
  o.shTx = mix(mix(o.shTx, -p.armSwing * Math.PI, p.close), -0.3, p.tuck);
  o.shGx = mix(mix(o.shGx, -p.glove * Math.PI, p.close), -0.3, both);
  o.elT = mix(mix(o.elT, -0.3, p.close), -1.85, p.tuck);
  o.elG = mix(mix(o.elG, -0.3, p.close), -1.85, both);
  o.shTz -= outT * 0.18 * p.close;
  o.shGz += outT * 0.18 * p.close;
  o.elTz = -outT * (0.25 * p.close + 0.3 * p.tuck);
  o.elGz = outT * (0.25 * p.close + 0.3 * both);
  o.thighRx -= p.kick;
  o.kneeR += 1.2 * Math.max(0, -p.kick);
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
  const h = glove ? RIG.glove : RIG.hand, ez = glove ? a.elGz : a.elTz;
  // Elbow: Rx(el) * Rz(ez), hung UPPER_ARM below the shoulder.
  let x = h[0] * Math.cos(ez) - h[1] * Math.sin(ez);
  const down = h[0] * Math.sin(ez) + h[1] * Math.cos(ez);
  let y = down * Math.cos(el) - h[2] * Math.sin(el);
  let z = down * Math.sin(el) + h[2] * Math.cos(el);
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

/** Where the toes of the right foot are for pose p, in the same frame as handPoint. */
export function toePoint(p: Pose, out: number[]): number[] {
  const a = rigAngles(p, false, scratchAngles), t = a.thighRx, k = t + a.kneeR;
  const x = -RIG.hipX, y = a.hipsY - RIG.thigh * Math.cos(t) - RIG.ankle * Math.cos(k) - 0.04, z = -RIG.thigh * Math.sin(t) - RIG.ankle * Math.sin(k) + 0.17;
  out[0] = p.root[0] + x * Math.cos(p.yaw) + z * Math.sin(p.yaw);
  out[1] = p.root[1] + y;
  out[2] = p.root[2] - x * Math.sin(p.yaw) + z * Math.cos(p.yaw);
  return out;
}
