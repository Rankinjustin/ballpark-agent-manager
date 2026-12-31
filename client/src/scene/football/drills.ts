// The football drills: who moves how, and where ball, helpers and gear are, as pure functions of time. No three.js here.
//
// Times are seconds within one round of the drill. Where a ball is caught, kicked or picked up, and where sled and dummies stand, comes
// from the hands and feet of the pose at that moment, so that they meet. The shared shapes are in ../scene.ts and ../pose.ts.
import type { RosterEntry } from '@bb/shared';
import { bump, handPoint, mix, newPose, seg, TAU, throwAt, toePoint, type Pose } from '../pose';
import { arc, fromSpot, lerp3, placeActor, type ActorRole, type Gear, type Scene, type SceneActor, type SceneFrame } from '../scene';
import { anchorFor, facingFor, POSTS, TESTING } from './layout';

export type FootballDrill = 'dropBack' | 'route' | 'bags' | 'sled' | 'tackle' | 'shuffle' | 'backpedal' | 'kick' | 'punt' | 'snap'
  | 'stretch' | 'catch' | 'fieldGoal' | 'net' | 'endZone';

/** Length of a football, and half its thickness. */
export const BALL = { long: 0.28, r: 0.085 };

const OWN: Partial<Record<RosterEntry['position'], FootballDrill>> = {
  QB: 'dropBack', WR: 'route', TE: 'route', RB: 'bags', OL: 'sled', DL: 'tackle', LB: 'shuffle', DB: 'backpedal', K: 'kick', P: 'punt', LS: 'snap',
};
/** His group's drill every other time, stretching and catch in between. */
export const drillsFor = (p: RosterEntry): FootballDrill[] => {
  const own = OWN[p.position] ?? 'route';
  return [own, 'stretch', own, 'catch'];
};
export const testStation = (p: RosterEntry): FootballDrill => (p.position === 'QB' ? 'net' : /^(K|P|LS)$/.test(p.position) ? 'fieldGoal' : 'endZone');

/** Seconds of one round. */
export const PERIOD: Record<FootballDrill, number> = { dropBack: 7, route: 8, bags: 7, sled: 5, tackle: 6, shuffle: 7.5, backpedal: 7.5, kick: 9,
  punt: 9, snap: 6.5, stretch: 12, catch: 4.4, fieldGoal: 8, net: 5.4, endZone: 8 };
/** The moments that matter: a ball leaves the hand or reaches one, a foot meets the ball, a shoulder meets the pad. */
export const AT = {
  dropBack: { release: 2.5, arrive: 3.25, back: 4.3, home: 5.1 }, route: { release: 2.45, arrive: 3.15, back: 5.2, home: 5.75 },
  sled: { hit: 1.15, off: 3 }, tackle: { hit: 1.75, off: 2.9 }, shuffle: { hit: 3.3, off: 4.3 },
  backpedal: { release: 2.75, arrive: 3.4, back: 5, home: 5.5 }, kick: { foot: 1.95, net: 2.2, pick: 4.9, set: 6.8 },
  punt: { drop: 1.3, foot: 1.6, arrive: 4.7, away: 6.4, pick: 7.2 }, snap: { release: 1.12, arrive: 1.7, back: 3, home: 3.55 },
  catch: { release: 0.9, arrive: 1.45 }, fieldGoal: { foot: 1.95, posts: 3.45, down: 4, fresh: 5.4 }, net: { release: 1.75, net: 2.15, gone: 3.6, pick: 4.2 },
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Running.

/** A way over the field: (second, x, z) by (second, x, z), smooth, standing still where two in a row are at the same place. */
class Path {
  private gone: number[] = [0];
  private v: [number, number][];
  constructor(private keys: readonly (readonly [number, number, number])[]) {
    const same = (i: number) => keys[i]![1] === keys[i + 1]![1] && keys[i]![2] === keys[i + 1]![2], n = keys.length - 1;
    this.v = keys.map((_, i) => {
      if (i === 0 || i === n || same(i - 1) || same(i)) return [0, 0];
      const a = keys[i - 1]!, b = keys[i + 1]!;
      return [(b[1] - a[1]) / (b[0] - a[0]), (b[2] - a[2]) / (b[0] - a[0])];
    });
    const p = [0, 0], q = [0, 0], T = keys[n]![0];
    this.spot(0, p);
    for (let i = 1; i <= 256; i++) { this.spot((i / 256) * T, q); this.gone.push(this.gone[i - 1]! + Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!)); p[0] = q[0]!; p[1] = q[1]!; }
  }

  private spot(s: number, out: number[]) {
    const k = this.keys;
    let i = 0;
    while (i < k.length - 2 && k[i + 1]![0] <= s) i++;
    const a = k[i]!, b = k[i + 1]!, h = b[0] - a[0], u = (s - a[0]) / h, u2 = u * u, u3 = u2 * u;
    for (const c of [0, 1] as const) out[c] = (2 * u3 - 3 * u2 + 1) * a[c + 1]! + (u3 - 2 * u2 + u) * h * this.v[i]![c] + (3 * u2 - 2 * u3) * b[c + 1]! + (u3 - u2) * h * this.v[i + 1]![c];
  }

  /** Where he is after `s` seconds, and how his legs swing: with the metres he has covered, wider the faster he is. */
  at(s: number, out: { x: number; z: number; run: number }): void {
    const T = this.keys.at(-1)![0], i = Math.min(255.999, (s / T) * 256), n = Math.floor(i), step = this.gone[n + 1]! - this.gone[n]!;
    this.spot(s, xz);
    out.x = xz[0]!;
    out.z = xz[1]!;
    out.run = Math.sin(((this.gone[n]! + step * (i - n)) / 1.7) * TAU) * Math.min(1, (step * 256) / T / 4.5);
  }
}
const xz = [0, 0], here = { x: 0, z: 0, run: 0 };

const PATHS = {
  dropBack: new Path([[0, 0, 0], [0.5, 0, 0], [1.9, 0, -4.2], [3.3, 0, -4.2], [5, 0, 0], [7, 0, 0]]),
  target: new Path([[0, 0, 3], [0.6, 0, 3], [2.7, 0, 12.6], [3.1, 0, 12], [3.6, 0, 12], [6.4, 0, 3], [7, 0, 3]]),
  route: new Path([[0, 0, 0], [0.6, 0, 0], [2.65, 0, 10.6], [3, 0, 10], [3.6, 0, 10], [6.7, 0, 0], [8, 0, 0]]),
  bags: new Path([[0, 0, 0], [0.6, 0, 0], [2.8, 0, 5.6], [3.5, 0.9, 6.3], [4.2, 1.5, 5], [5.9, 1.3, 0.2], [6.4, 0.5, -0.4], [6.8, 0, 0], [7, 0, 0]]),
  tackle: new Path([[0, 0, 0], [0.9, 0, 0], [1.75, 0, 2.7], [2.3, 0, 3.35], [3.1, 0, 3.35], [5.3, 0, 0], [6, 0, 0]]),
  shuffle: new Path([[0, 0, 0], [0.6, 0, 0], [2.3, -3.4, 0], [2.5, -3.4, 0.15], [3.3, -3.4, 2.5], [3.8, -3.4, 3], [4.4, -3.4, 3], [6.7, 0, 0], [7.5, 0, 0]]),
  backpedal: new Path([[0, 0, 0], [0.5, 0, 0], [2.3, 0, -6], [2.55, 0.1, -6.05], [3.4, 2, -2.4], [4, 2.2, 0], [4.7, 1.6, 1.6], [5.2, 1.6, 1.6], [6.8, 0, 0], [7.5, 0, 0]]),
  kick: new Path([[0, 1, -2.2], [1.1, 1, -2.2], [1.95, 0.12, -0.29], [2.5, 0.1, 0.45], [3.1, 0.1, 0.8], [4.5, 0, 2.9], [5.2, 0, 2.9], [6.3, 0, 0.6], [7.1, 0, 0.6], [7.8, 1.2, -0.7], [8.6, 1, -2.2], [9, 1, -2.2]]),
  fieldGoal: new Path([[0, 1, -2.2], [1.1, 1, -2.2], [1.95, 0.12, -0.29], [2.5, 0.1, 0.45], [3.2, 0.1, 0.8], [3.7, 0.1, 0.8], [5.8, 1, -2.2], [8, 1, -2.2]]),
  punt: new Path([[0, 0, 0], [0.9, 0, 0], [1.6, 0, 1.1], [2.1, 0, 1.4], [3, 0, 1.4], [4.6, 0, 0], [9, 0, 0]]),
  net: new Path([[0, 0, 0], [0.4, 0, 0], [1.3, 0, -1.8], [2.3, 0, -1.8], [3.5, 0, 0], [5.4, 0, 0]]),
};
/** Puts a pose on a path; `scale` makes the legs swing less. */
function follow(p: Pose, path: Path, s: number, scale = 1) {
  path.at(s, here);
  p.root[0] = here.x; p.root[2] = here.z; p.run = here.run * scale;
}

// ---------------------------------------------------------------------------------------------------------------
// Arms and ball.

const REST = 0.1; // where the left arm hangs by itself
function clear(p: Pose): Pose {
  p.root[0] = p.root[1] = p.root[2] = 0;
  p.yaw = p.armSwing = p.run = p.spread = p.lean = p.kneel = p.legsOut = p.close = p.tuck = p.kick = 0;
  p.crouch = 0.05; p.glove = REST;
  return p;
}
/** Reaches for the ball with both hands, has it at `at`, and pulls it to his chest. `up`: how high, 0.5 is straight in front. */
function receive(p: Pose, s: number, at: number, up = 0.46) {
  const reach = seg(s, at - 0.5, at - 0.12), hold = seg(s, at + 0.03, at + 0.35);
  if (reach <= 0) return;
  p.close = reach;
  p.tuck = hold;
  p.armSwing = up * (reach - hold);
  p.glove = mix(REST, up, reach - hold);
}
/** Holds the ball with both hands until he throws it at `release`. */
function pass(p: Pose, s: number, release: number, dur = 0.75) {
  const hold = 1 - seg(s, release - 0.5, release - 0.26);
  p.close = p.tuck = hold;
  p.armSwing = throwAt(s, release, dur);
}
/** The hands at the ground in front of him. */
function low(p: Pose, k: number) {
  if (k <= 0) return;
  p.crouch = mix(p.crouch, 0.8, k); p.lean = mix(p.lean, 0.72, k); p.close = mix(p.close, 1, k); p.tuck = mix(p.tuck, 0, k);
  p.armSwing = mix(p.armSwing, 0.36, k); p.glove = mix(p.glove, 0.36, k);
}
/** A lineman's stance: one hand on the ground. */
function stance(p: Pose, k: number) {
  p.crouch = mix(p.crouch, 0.85, k); p.lean = mix(p.lean, 0.74, k); p.armSwing = mix(p.armSwing, 0.38, k); p.glove = mix(p.glove, 0.12, k);
}

const h1 = [0, 0, 0], h2 = [0, 0, 0], v1 = [0, 0, 0], v2 = [0, 0, 0], v3 = [0, 0, 0];
/** Where a ball is that this pose holds: between both hands, in the crook of the arm, or in the throwing hand. */
export function held(p: Pose, out: number[]): number[] {
  handPoint(p, false, false, h1);
  handPoint(p, false, true, h2);
  const arm = (1 - p.close) * p.tuck, c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  // In the crook: back from the hand, and a little to the inside.
  const x = 0.03 * arm, y = 0.03 * arm, z = 0.05 * p.close - 0.1 * arm;
  for (const i of [0, 1, 2] as const) out[i] = mix(h1[i]!, (h1[i]! + h2[i]!) / 2, p.close);
  out[0]! += x * c + z * s; out[1]! += y; out[2]! += z * c - x * s;
  return out;
}
const heldBy = (a: SceneActor, out: number[]) => fromSpot(a.p, a.yaw, held(a.pose, v3), out);

// ---------------------------------------------------------------------------------------------------------------
// The player's movement in each drill.

const LOW_AT = (s: number, at: number) => bump(s, at - 0.5, at - 0.1, at + 0.15, at + 0.6);
/** The right leg swings back, meets the ball and goes through. */
const swing = (s: number, foot: number, high: number) => -0.95 * seg(s, foot - 0.42, foot - 0.18) + (0.95 + high) * seg(s, foot - 0.18, foot + 0.2) - high * seg(s, foot + 0.3, foot + 0.75);
/** Legs that are busy kicking don't run. */
const planted = (s: number, foot: number) => 1 - bump(s, foot - 0.3, foot - 0.12, foot + 0.35, foot + 0.6);

/** Two rounds of the same catch, half a round apart, make a pair. */
function catchMove(p: Pose, s: number) {
  const { release, arrive } = AT.catch, T = PERIOD.catch, mine = arrive + T / 2;
  if (s > mine - 0.6) receive(p, s, mine);
  else pass(p, s, release);
  p.crouch = 0.08;
}

export function drillMove(kind: FootballDrill, s: number, p: Pose): Pose {
  clear(p);
  switch (kind) {
    case 'dropBack': {
      const a = AT.dropBack;
      follow(p, PATHS.dropBack, s);
      if (s < 4) pass(p, s, a.release); else receive(p, s, a.home);
      p.crouch = 0.1;
      break;
    }
    case 'route':
    case 'endZone': {
      const a = AT.route, high = kind === 'endZone';
      follow(p, PATHS.route, s);
      p.yaw = Math.PI * (seg(s, 2.45, 2.85) + seg(s, 6.6, 7.3));
      p.lean = 0.12 * bump(s, 0.5, 0.9, 2.2, 2.6);
      // In the end zone he goes up for it.
      if (high) p.root[1] = 0.45 * bump(s, a.arrive - 0.22, a.arrive, a.arrive + 0.02, a.arrive + 0.3);
      if (s < 4.2) receive(p, s, a.arrive, high ? 0.8 : 0.5); else pass(p, s, a.back);
      break;
    }
    case 'bags':
      follow(p, PATHS.bags, s, 1);
      p.yaw = Math.PI * (seg(s, 2.8, 4.1) + seg(s, 5.8, 6.8));
      p.tuck = 1;
      p.crouch = 0.14;
      p.lean = 0.1;
      p.root[1] = 0.07 * Math.abs(p.run) * bump(s, 0.7, 1, 2.6, 3);
      break;
    case 'sled': {
      const { hit, off } = AT.sled, up = seg(s, 0.85, hit), k = up - seg(s, off, off + 0.7), back = seg(s, off + 0.1, off + 1.2);
      p.root[2] = 0.5 * up + 0.35 * seg(s, hit, off - 0.2) - 0.85 * back;
      p.crouch = 0.05 + 0.33 * k; p.lean = 0.4 * k;
      p.armSwing = 0.42 * k; p.glove = mix(REST, 0.42, k); p.close = 0.35 * k;
      p.run = 0.55 * Math.sin((s - hit) * TAU * 1.8) * bump(s, hit, hit + 0.2, off - 0.3, off) + 0.35 * Math.sin((s - off) * TAU * 1.6) * bump(s, off + 0.1, off + 0.4, off + 0.9, off + 1.2);
      stance(p, 1 - seg(s, 0.85, 1.05) + seg(s, off + 1.3, off + 1.8));
      break;
    }
    case 'tackle':
    case 'shuffle': {
      const lb = kind === 'shuffle', { hit, off } = AT[kind], k = bump(s, hit - 0.35, hit, off, off + 0.4);
      follow(p, PATHS[kind], s, lb && s < 2.5 ? 0.6 : 1);
      p.yaw = lb ? 2.29 * (seg(s, off + 0.1, off + 0.6) - seg(s, 6.5, 7.1)) : Math.PI * (seg(s, off + 0.2, off + 0.7) + seg(s, 5.2, 5.8));
      p.crouch = 0.05 + 0.25 * bump(s, 0.5, 0.8, off, off + 0.4); p.lean = 0.2 * bump(s, 0.9, 1.2, off, off + 0.4) + 0.28 * k;
      // The arms go around it.
      p.armSwing = 0.42 * k; p.glove = mix(REST, 0.42, k);
      if (!lb) stance(p, 1 - seg(s, 0.85, 1.15) + seg(s, 5.5, 5.95));
      break;
    }
    case 'backpedal': {
      const a = AT.backpedal;
      follow(p, PATHS.backpedal, s);
      p.crouch = 0.05 + 0.2 * bump(s, 0.3, 0.6, 2.5, 3); p.lean = 0.16 * bump(s, 0.3, 0.6, 3.1, 3.5);
      p.yaw = 0.3 * bump(s, 2.5, 2.8, 3.6, 4.2);
      if (s < 4.3) receive(p, s, a.arrive); else pass(p, s, a.back);
      break;
    }
    case 'kick': {
      const a = AT.kick;
      follow(p, PATHS.kick, s, planted(s, a.foot));
      p.yaw = -0.35 * (1 - seg(s, 1.2, 1.9)) + Math.PI * seg(s, 5.2, 5.8) + (Math.PI - 0.35) * seg(s, 7.1, 8.5);
      p.kick = swing(s, a.foot, 1.2); p.lean = -0.12 * bump(s, 1.7, 2, 2.3, 2.7);
      p.spread = 0.35 * bump(s, 1.6, 1.8, 2.3, 2.7);
      p.close = p.tuck = bump(s, a.pick, a.pick + 0.5, a.set - 0.5, a.set);
      low(p, LOW_AT(s, a.pick) + LOW_AT(s, a.set));
      break;
    }
    case 'fieldGoal':
      follow(p, PATHS.fieldGoal, s, planted(s, AT.fieldGoal.foot));
      p.yaw = -0.35 * (1 - seg(s, 1.2, 1.9)) + Math.PI * seg(s, 3.5, 4) + (Math.PI - 0.35) * seg(s, 5.6, 6.3);
      p.kick = swing(s, AT.fieldGoal.foot, 1.2); p.lean = -0.12 * bump(s, 1.7, 2, 2.3, 2.7);
      p.spread = 0.35 * bump(s, 1.6, 1.8, 2.3, 2.7);
      break;
    case 'punt': {
      const a = AT.punt;
      follow(p, PATHS.punt, s, planted(s, a.foot));
      p.kick = swing(s, a.foot - 0.07, 1.5); // a dropped ball is met above the grass
      p.lean = -0.15 * bump(s, 1.4, 1.7, 2, 2.4);
      // Holds it out in front, lets it fall; later takes the next one from the bag.
      const hold = 1 - seg(s, a.drop - 0.05, a.drop + 0.2) + seg(s, a.pick - 0.4, a.pick);
      p.close = hold; p.tuck = 1 - seg(s, 0.6, 1.1) + seg(s, a.pick + 0.1, a.pick + 0.6);
      p.tuck = Math.min(1, p.tuck) * hold;
      p.armSwing = 0.3 * hold; p.glove = mix(REST, 0.3, hold);
      p.spread = 0.3 * bump(s, 1.4, 1.6, 2, 2.4);
      low(p, LOW_AT(s, a.pick));
      break;
    }
    case 'net': {
      const a = AT.net;
      follow(p, PATHS.net, s);
      p.crouch = 0.1;
      if (s < 3) pass(p, s, a.release);
      else { p.close = seg(s, a.pick - 0.5, a.pick); p.tuck = seg(s, a.pick + 0.1, a.pick + 0.6); p.armSwing = 0.36 * p.close * (1 - p.tuck); p.glove = mix(REST, 0.36, p.close); }
      low(p, LOW_AT(s, a.pick));
      break;
    }
    case 'snap': {
      const a = AT.snap, T = PERIOD.snap, down = 1 - seg(s, 1.3, 1.9) + seg(s, 4.8, 5.4);
      p.yaw = Math.PI * (seg(s, 1.6, 2.3) + seg(s, 4, 4.7));
      if (s > a.release + 0.3 && s < T) receive(p, s, a.home);
      low(p, down);
      // The arms pull the ball back between the legs.
      const pull = 0.34 * bump(s, a.release - 0.14, a.release, a.release + 0.15, a.release + 0.6);
      p.armSwing = Math.max(0, p.armSwing - pull); p.glove = Math.max(0.02, p.glove - pull);
      p.crouch -= 0.3 * down; p.lean += 0.35 * down;
      break;
    }
    case 'stretch': {
      // Hands to the toes, then four straight kicks up to his outstretched hands.
      const toes = bump(s, 0.6, 1.8, 3.6, 4.6), arms = bump(s, 5, 5.6, 11, 11.6);
      p.lean = 1.25 * toes; p.armSwing = 0.42 * toes + 0.5 * arms; p.glove = mix(REST, 0.42, toes) + (0.5 - REST) * arms;
      for (const at of [6.1, 7.4, 8.7, 10]) p.kick += 1.35 * bump(s, at - 0.4, at, at + 0.05, at + 0.5) - 0.35 * bump(s, at - 0.7, at - 0.5, at - 0.45, at - 0.2);
      break;
    }
    case 'catch':
      catchMove(p, s);
  }
  return p;
}

// ---------------------------------------------------------------------------------------------------------------
// Scenes: the player, his helpers, the ball and the gear.

export interface FootballScene extends Scene {
  kind: FootballDrill;
  /** Points worked out once: where the ball lies, and where sled or dummy is touched (z and height at the first touch). */
  spot: [number, number, number];
  touch: { z: number; y: number };
}

const HELPERS: Partial<Record<FootballDrill, ActorRole[]>> = { dropBack: ['receiver'], route: ['coach'], endZone: ['coach'], backpedal: ['coach'], punt: ['receiver'],
  snap: ['coach'], fieldGoal: ['partner'] };
/** The passer beside the runner's start; the coach the back runs away from; the catcher of a punt; the one behind the snapper. */
const PASSER: [number, number, number] = [-1.7, 0, -1.2], COACH: [number, number, number] = [0, 0, 7], RETURNER: [number, number, number] = [0, 0, 34], BEHIND: [number, number, number] = [0, 0, -7];
const HOLDER: [number, number, number] = [-0.62, 0, 0.12];
/** Half as thick as they are: a dummy, and the pad of a sled. */
export const DUMMY_R = 0.23, PAD = 0.16;
const NET = { kick: 4.6, net: 8 };
const TEE_H = 0.17;

const probe = newPose();
export function makeScene(kind: FootballDrill, p: RosterEntry, slot: number): FootballScene | null {
  if (slot >= (TESTING[kind] ?? Infinity)) return null;
  const anchor = anchorFor(kind, p, slot), facing = facingFor(kind, p, slot), c = Math.cos(facing), s = Math.sin(facing);
  const scene: FootballScene = {
    kind, anchor, facing, batting: false, balls: 1, actors: (HELPERS[kind] ?? []).map((role) => ({ role, prop: 'none' as const, throwsLeft: false })), partnerKey: null,
    spot: [0, 0, 0], touch: { z: 0, y: 1 },
    toWorld: (q, out) => { out[0] = anchor[0] + q[0]! * c + q[2]! * s; out[1] = anchor[1] + q[1]!; out[2] = anchor[2] - q[0]! * s + q[2]! * c; return out; },
  };
  const gear: Gear[] = [];
  if (kind === 'sled' || kind === 'tackle' || kind === 'shuffle') {
    scene.balls = 0;
    handPoint(drillMove(kind, AT[kind].hit, probe), false, false, v1);
    // The sled's pad is where the hands are, the dummy in front of the chest, between the arms.
    scene.touch = kind === 'sled' ? { z: v1[2]!, y: v1[1]! } : { z: probe.root[2] + 0.3, y: 1.1 };
    gear.push(kind === 'sled' ? { kind: 'sled', x: 0, z: scene.touch.z + PAD } : { kind: 'dummy', x: probe.root[0], z: scene.touch.z + DUMMY_R });
    if (kind === 'shuffle') for (const x of [-0.7, -1.7, -2.7]) gear.push({ kind: 'bag', x, z: 0, yaw: Math.PI / 2 });
  } else if (kind === 'bags') for (let i = 0; i < 5; i++) gear.push({ kind: 'bag', x: 0, z: 1.1 + i * 0.85 });
  else if (kind === 'stretch') scene.balls = 0;
  else if (kind === 'catch') {
    if (slot % 2) scene.balls = 0;
    else {
      scene.partnerKey = `catch:${slot + 1}`;
      scene.actors.push({ role: 'partner', prop: 'none', throwsLeft: false });
      const other = anchorFor(kind, p, slot + 1);
      scene.spot = [0, 0, Math.hypot(other[0] - anchor[0], other[2] - anchor[2])];
    }
  } else if (kind === 'kick') {
    held(drillMove(kind, AT.kick.pick, probe), v1);
    scene.spot = [v1[0]!, BALL.r, v1[2]!];
    gear.push({ kind: 'net', x: 0, z: NET.kick });
  } else if (kind === 'net') gear.push({ kind: 'net', x: 0, z: NET.net });
  if (kind === 'punt' || kind === 'net' || kind === 'fieldGoal') {
    // A bag of balls where the next one is picked up.
    if (kind === 'fieldGoal') gear.push({ kind: 'balls', x: -1.3, z: 0.6 });
    else { held(drillMove(kind, AT[kind].pick, probe), v1); gear.push({ kind: 'balls', x: v1[0]!, z: v1[2]! + 0.05 }); }
    if (kind === 'punt') gear.push({ kind: 'balls', x: RETURNER[0], z: RETURNER[2] - 0.62 });
  }
  if (gear.length) scene.gear = gear;
  return scene;
}

/** Pairs share a clock, half a round apart; the others start at different moments. */
export function sceneTime(kind: FootballDrill, slot: number, clock: number, seed: number): number {
  if (kind === 'catch') return clock + Math.floor(slot / 2) * 1.37 + (slot % 2 ? PERIOD.catch / 2 : 0);
  return clock + (seed % 1000) / 97;
}

const UPRIGHT = [0.12, 1, 0] as const, ACROSS = [1, 0, 0] as const, spin: [number, number, number] = [0, 1, 0];
const other = newPose();

/** A helper stands at `p`, looking along `yaw`. */
function helper(out: SceneFrame, p: readonly number[], yaw: number): Pose {
  const a = out.actors[0]!;
  placeActor(a, p, yaw);
  return clear(a.pose);
}
/** The pose of the helper at another moment, for the end of a ball's flight. */
function thenHeld(a: SceneActor, move: (p: Pose) => void, out: number[], p: readonly number[] = a.p, yaw = a.yaw) {
  move(clear(other));
  return fromSpot(p, yaw, held(other, v3), out);
}

export function sceneFrame(scene: FootballScene, t: number, out: SceneFrame, partner?: { real: boolean }): SceneFrame {
  const { kind } = scene, T = PERIOD[kind], s = ((t % T) + T) % T, me = drillMove(kind, s, out.player), ball = out.balls[0]!, a = out.actors[0]!;
  for (const b of out.balls) b.on = false;
  for (const x of out.actors) x.on = false;
  out.tilt = 0;
  ball.axis = null;
  const show = (p: readonly number[], axis: readonly [number, number, number] | null = null) => { ball.on = true; ball.p[0] = p[0]!; ball.p[1] = p[1]!; ball.p[2] = p[2]!; ball.axis = axis; };
  const mine = () => show(held(me, v1), me.tuck * (1 - me.close) > 0.5 ? null : ACROSS), his = () => show(heldBy(a, v1), ACROSS);
  const myHands = (at: number, to: number[]) => held(drillMove(kind, at, other), to);
  const fly = (from: number, to: number, apex: number) => show(arc(v1, v2, apex, (s - from) / (to - from), v3));
  /** Out from my hand at `r1`, in his hands at `c1`, back from his at `r2`, in mine at `c2`. */
  const swap = (r1: number, c1: number, r2: number, c2: number, move: (p: Pose, at: number) => void, where: (at: number) => readonly number[], yaw: number, start = false) => {
    if (s < r1) return start ? his() : mine();
    if (s < c1) { if (start) thenHeld(a, (p) => move(p, r1), v1, where(r1), yaw); else myHands(r1, v1); if (start) myHands(c1, v2); else thenHeld(a, (p) => move(p, c1), v2, where(c1), yaw); return fly(r1, c1, 0.9); }
    if (s < r2) return start ? mine() : his();
    if (s < c2) { if (start) myHands(r2, v1); else thenHeld(a, (p) => move(p, r2), v1, where(r2), yaw); if (start) thenHeld(a, (p) => move(p, c2), v2, where(c2), yaw); else myHands(c2, v2); return fly(r2, c2, 0.9); }
    return start ? his() : mine();
  };

  switch (kind) {
    case 'dropBack': {
      const c = AT.dropBack, move = (p: Pose, at: number) => { PATHS.target.at(at, here); p.run = here.run; if (at < 3.7) receive(p, at, c.arrive, 0.5); else pass(p, at, c.back); };
      const where = (at: number) => { PATHS.target.at(at, here); there[0] = here.x; there[2] = here.z; return there; };
      const yaw = Math.PI * (seg(s, 2.5, 2.9) + seg(s, 6.3, 6.9));
      move(helper(out, where(s), yaw), s);
      swap(c.release, c.arrive, c.back, c.home, move, where, Math.PI);
      break;
    }
    case 'route':
    case 'endZone':
    case 'backpedal': {
      const back = kind === 'backpedal', c = back ? AT.backpedal : AT.route, p0 = back ? COACH : PASSER, yaw = back ? Math.PI : 0.14;
      const move = (p: Pose, at: number) => { if (at < c.back - 0.6) pass(p, at, c.release); else receive(p, at, c.home); };
      move(helper(out, p0, yaw), s);
      swap(c.release, c.arrive, c.back, c.home, move, () => p0, yaw, true);
      break;
    }
    case 'bags': mine(); break;
    case 'snap': {
      const c = AT.snap, move = (p: Pose, at: number) => { p.crouch = 0.15; if (at < 2.4) receive(p, at, c.arrive, 0.36); else pass(p, at, c.back); };
      move(helper(out, BEHIND, 0), s);
      swap(c.release, c.arrive, c.back, c.home, move, () => BEHIND, 0);
      if (s < c.release || s > 5.2) ball.axis = ALONG;
      break;
    }
    case 'catch': {
      const c = AT.catch, half = T / 2;
      if (!scene.balls) break;
      const place = [0, 0, scene.spot[2]];
      catchMove(helper(out, place, Math.PI), (s + half) % T);
      swap(c.release, c.arrive, c.release + half, c.arrive + half, (p, at) => catchMove(p, (at + half) % T), () => place, Math.PI);
      a.on = !partner?.real;
      break;
    }
    case 'sled':
    case 'tackle':
    case 'shuffle': {
      const { hit, off } = AT[kind], { z, y } = scene.touch;
      const push = (p: Pose) => Math.atan2(Math.max(0, (kind === 'sled' ? handPoint(p, false, false, v1)[2]! : p.root[2] + 0.3 + 0.55 * (p.lean - 0.48) * seg(s, hit, hit + 0.2)) - z), y);
      if (s >= hit && s < off) out.tilt = push(me);
      else if (s >= off) {
        // Weighted at the foot, or on springs: it rights itself.
        const u = s - off;
        out.tilt = push(drillMove(kind, off - 0.001, other)) * Math.exp(-2.6 * u) * Math.cos(5.5 * u);
      }
      break;
    }
    case 'kick': {
      const c = AT.kick, [bx, by, bz] = scene.spot;
      if (s < c.foot || s >= c.set + 0.05) show([0, TEE_H, 0], UPRIGHT);
      else if (s < c.net) { set(v1, 0, TEE_H, 0); set(v2, 0, 2, NET.kick - 0.2); fly(c.foot, c.net, 0.1); ball.axis = tumble(s); }
      else if (s < 2.8) { const k = (s - c.net) / 0.6; show([0, mix(2, by, k * k), mix(NET.kick - 0.2, 3.9, k)], tumble(s)); }
      else if (s < c.pick) show([mix(0, bx, seg(s, 2.8, 3.3)), by, mix(3.9, bz, seg(s, 2.8, 3.3))], ACROSS);
      else { held(me, v1); const k = seg(s, c.pick, c.pick + 0.25), d = seg(s, c.set - 0.2, c.set + 0.05); lerp3([bx, by, bz], v1, k, v2); show(lerp3(v2, [0, TEE_H, 0], d, v3), d > 0.7 ? UPRIGHT : ACROSS); }
      break;
    }
    case 'fieldGoal': {
      const c = AT.fieldGoal, h = helper(out, HOLDER, Math.PI / 2), placed = 1 - seg(s, c.foot, c.foot + 0.3) + seg(s, c.fresh + 0.3, c.fresh + 0.9);
      h.kneel = 1; h.lean = 0.35 + 0.35 * placed; h.armSwing = 0.12 + 0.12 * placed;
      if (s < c.foot || s >= c.fresh + 0.9) show([0, TEE_H, 0], UPRIGHT);
      else if (s < c.down) { set(v1, 0, TEE_H, 0); set(v2, 0.3, 0.6, POSTS + 7); fly(c.foot, c.down, 8); ball.axis = tumble(s); }
      else if (s >= c.fresh) { const k = seg(s, c.fresh, c.fresh + 0.9); show([mix(-1.3, 0, k), 0.45 + 0.3 * Math.sin(k * Math.PI) - (0.45 - TEE_H) * k, mix(0.6, 0, k)], UPRIGHT); }
      break;
    }
    case 'punt': {
      const c = AT.punt, move = (p: Pose, at: number) => { receive(p, at, c.arrive, 0.62); low(p, bump(at, c.away - 0.5, c.away - 0.1, c.away + 0.1, c.away + 0.6)); if (at > c.away + 0.1) { const k = 1 - seg(at, c.away + 0.1, c.away + 0.6); p.close *= k; p.tuck *= k; } };
      move(helper(out, RETURNER, Math.PI), s);
      toePoint(drillMove(kind, c.foot, other), v2);
      const foot = [v2[0]!, v2[1]! + 0.1, v2[2]! + 0.02];
      if (s < c.drop || s >= c.pick) mine();
      else if (s < c.foot) { myHands(c.drop, v1); const k = (s - c.drop) / (c.foot - c.drop); show([mix(v1[0]!, foot[0]!, k), mix(v1[1]!, foot[1]!, k * k), mix(v1[2]!, foot[2]!, k)], ALONG); }
      else if (s < c.arrive) { thenHeld(a, (p) => move(p, c.arrive), v2, RETURNER, Math.PI); set(v1, foot[0]!, foot[1]!, foot[2]!); fly(c.foot, c.arrive, 13); }
      else if (s < c.away) his();
      break;
    }
    case 'net': {
      const c = AT.net;
      if (s < c.release || s >= c.pick) mine();
      else if (s < c.net) { myHands(c.release, v1); set(v2, 0, 1.75, NET.net - 0.2); fly(c.release, c.net, 0.25); }
      else if (s < c.gone) { const k = Math.min(1, (s - c.net) / 0.6), roll = seg(s, c.net + 0.6, c.gone); show([0, mix(1.75, BALL.r, k * k), mix(NET.net - 0.2, NET.net - 0.7, k) - 0.4 * roll], ACROSS); }
      break;
    }
    case 'stretch': break;
  }
  return out;
}
const there = [0, 0, 0], ALONG = [0, 0, 1] as const;
const set = (v: number[], x: number, y: number, z: number) => { v[0] = x; v[1] = y; v[2] = z; };
/** End over end. */
function tumble(s: number) { spin[1] = Math.cos(s * 16); spin[2] = Math.sin(s * 16); return spin; }
