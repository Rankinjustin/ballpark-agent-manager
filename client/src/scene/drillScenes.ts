// Pure ball scripts and helper figures for each drill. No three.js here.
//
// A scene is everything around one working player that makes his drill read as baseball: the ball (in his hand, in
// flight, in a glove, rolling), and the people he works with (a throwing partner, a fungo coach, a receiver at first
// base, the pivot man at second). Everything is a pure function of time, periodic, and written into a preallocated
// SceneFrame so the render loop never allocates.
//
// Coordinates are in the player's drill frame: origin at his anchor, x = his left, y = up (relative to the anchor's
// ground height), z = his facing. Helper figures carry their own position and yaw in that frame.
import type { RosterEntry } from '@bb/shared';
import {
  BLOCK, CAGE, CATCH, catchThrowPose, DP, drillPeriod, drillPose, FLY, FRAME, fungoPose, GROUND, handPoint,
  newPose, PEN, penCatcherPose, PFP, phaseOf, pivotPose, seg, TEE, bpThrowerPose, type Pose, type PoseKind,
} from './drillMotion';
import {
  anchorFor, BP_THROWER, BULLPEN_PLATE_LOCAL, facingFor, FIRST, groundY, SECOND, TEE_NET_GAP, ZONES, zoneToWorld,
  type Vec3,
} from './layout';

/** Regulation baseball radius (metres). */
export const BALL_R = 0.037;

export type ActorRole = 'partner' | 'coach' | 'receiver' | 'pivot';
export interface ActorSpec { role: ActorRole; prop: 'glove' | 'fungo'; throwsLeft: boolean }

export interface SceneBall { on: boolean; p: [number, number, number] }
export interface SceneActor { on: boolean; p: [number, number, number]; yaw: number; pose: Pose; batting: boolean }
export interface SceneFrame {
  player: Pose;
  balls: SceneBall[];
  actors: SceneActor[];
  /** Resistance band between the hands (pitcher stretch). */
  band: { on: boolean; a: [number, number, number]; b: [number, number, number] };
}

/** A fixed spot in the drill frame plus a facing. */
interface Spot { p: [number, number, number]; yaw: number }

export interface SceneCtx {
  kind: PoseKind;
  anchor: Vec3;
  facing: number;
  slot: number;
  period: number;
  throwsLeft: boolean;
  /** True when the player holds a bat (tee work, the cage). */
  batting: boolean;
  /** Yaw in the drill frame toward where the player throws after fielding. */
  aim: number;
  /** Number of balls this scene animates (0..3). */
  balls: number;
  actors: ActorSpec[];
  /** Catch play: distance to the partner, who stands straight ahead facing back. */
  partnerDist: number;
  /** Registry key of the real partner (catch play, even slot), if one may be standing there. */
  partnerKey: string | null;
  coach: Spot | null;
  receiver: Spot | null;
  /** Double play: where the pivot man waits and the spot on the bag where he takes the feed. */
  pivotFrom: Spot | null;
  bag: Spot | null;
  /** Bullpen catcher (rendered by Facilities) and the cage BP thrower (rendered by Facilities). */
  catcher: Spot | null;
  thrower: Spot | null;
  /** Fixed ball spots: tee ball, net hit point, plate contact point, batted-ball landing spots. */
  pts: [number, number, number][];
  toWorld(p: readonly number[], out: number[]): number[];
  toLocal(wx: number, wy: number, wz: number, out: number[]): number[];
}

export function newSceneFrame(): SceneFrame {
  const ball = (): SceneBall => ({ on: false, p: [0, 0, 0] });
  const actor = (): SceneActor => ({ on: false, p: [0, 0, 0], yaw: 0, pose: newPose(), batting: false });
  return { player: newPose(), balls: [ball(), ball(), ball()], actors: [actor(), actor(), actor()],
    band: { on: false, a: [0, 0, 0], b: [0, 0, 0] } };
}

// ---------------------------------------------------------------------------------------------------------------
// Ball paths.

/** A thrown or batted ball: straight ground track, parabolic height peaking `apex` above the chord midpoint. */
export function arc(a: readonly number[], b: readonly number[], apex: number, u: number, out: number[]): number[] {
  out[0] = a[0]! + (b[0]! - a[0]!) * u;
  out[1] = a[1]! + (b[1]! - a[1]!) * u + 4 * apex * u * (1 - u);
  out[2] = a[2]! + (b[2]! - a[2]!) * u;
  return out;
}

// Grounder shape: comes off the bat down to the dirt by u = 0.12, then hops of shrinking height, then rolls.
const HOPS: [number, number, number][] = [[0.12, 0.34, 0.6], [0.34, 0.52, 0.32], [0.52, 0.66, 0.14]];

/** A ground ball from the bat (a) to the fielder's glove (b): down, a few shrinking hops, a roll, up into the glove. */
export function grounderRoll(a: readonly number[], b: readonly number[], u: number, out: number[]): number[] {
  out[0] = a[0]! + (b[0]! - a[0]!) * u;
  out[2] = a[2]! + (b[2]! - a[2]!) * u;
  let y = BALL_R;
  if (u < HOPS[0]![0]) {
    const k = u / HOPS[0]![0];
    y = a[1]! + (BALL_R - a[1]!) * k * k; // driven down into the dirt
  } else {
    for (const [s, e, h] of HOPS) if (u >= s && u < e) { const k = (u - s) / (e - s); y = BALL_R + 4 * h * k * (1 - k); }
  }
  // Last few metres: the glove comes down to meet it.
  const k = seg(u, 0.9, 1);
  out[1] = y + (b[1]! - y) * k;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Scene construction (allocates; once per placement).

const R2 = Math.SQRT1_2;
const toFirstHome: [number, number] = [R2, -R2];
const toFirstSecond: [number, number] = [R2, R2];

/** Spot near first base where a receiver takes throws; k spreads receivers down the line so they don't overlap. */
function firstBaseSpot(k: number): [number, number] {
  const d = 0.9 * k - 0.4;
  return [FIRST[0] + toFirstSecond[0] * 0.9 + toFirstHome[0] * d, FIRST[1] + toFirstSecond[1] * 0.9 + toFirstHome[1] * d];
}

const RECEIVER_SLOT: Partial<Record<RosterEntry['position'], number>> = { '2B': 0, SS: 1, '3B': 2, '1B': 3 };

/** Yaw (drill frame) of a batting figure whose left side points along (dx, dz). */
const battingYaw = (dx: number, dz: number) => Math.atan2(-dz, dx);
/** Yaw (drill frame) of a figure facing along (dx, dz). */
const facingYaw = (dx: number, dz: number) => Math.atan2(dx, dz);

export function makeScene(kind: PoseKind, p: RosterEntry, slot: number): SceneCtx | null {
  if (kind === 'cage' && p.position === 'P') return null; // pitchers never bat
  if ((kind === 'cage' || kind === 'bullpen' || kind === 'pitcherFielding') && slot > 0) return null; // waiting line
  const station = kind === 'cage' ? 'cage' : kind;
  const anchor = anchorFor(station, p, slot);
  const facing = facingFor(station, p, slot);
  const c = Math.cos(facing), s = Math.sin(facing);
  const toLocal = (wx: number, wy: number, wz: number, out: number[]) => {
    const dx = wx - anchor[0], dz = wz - anchor[2];
    out[0] = dx * c - dz * s; out[1] = wy - anchor[1]; out[2] = dx * s + dz * c;
    return out;
  };
  const toWorld = (q: readonly number[], out: number[]) => {
    out[0] = anchor[0] + q[0]! * c + q[2]! * s; out[1] = anchor[1] + q[1]!; out[2] = anchor[2] - q[0]! * s + q[2]! * c;
    return out;
  };
  /** World ground point -> local spot. */
  const at = (wx: number, wz: number, yaw = 0): Spot =>
    ({ p: toLocal(wx, groundY(wx, wz), wz, [0, 0, 0]) as [number, number, number], yaw });
  const facingTo = (sp: Spot, x: number, z: number) => { sp.yaw = facingYaw(x - sp.p[0], z - sp.p[2]); return sp; };

  const ctx: SceneCtx = {
    kind, anchor, facing, slot, period: drillPeriod(kind), throwsLeft: p.throws === 'L',
    batting: kind === 'battingPractice' || kind === 'cage', aim: 1.2, balls: 0, actors: [], partnerDist: 0,
    partnerKey: null, coach: null, receiver: null, pivotFrom: null, bag: null, catcher: null, thrower: null, pts: [],
    toWorld, toLocal,
  };
  const helper = (role: ActorRole, prop: 'glove' | 'fungo' = 'glove') =>
    ctx.actors.push({ role, prop, throwsLeft: false });

  switch (kind) {
    case 'partnerCatch':
    case 'longToss': {
      // Pairs: slot 2k (owns the ball) faces slot 2k+1 straight ahead.
      const other = anchorFor(kind, p, slot % 2 === 0 ? slot + 1 : slot - 1);
      ctx.partnerDist = Math.hypot(other[0] - anchor[0], other[2] - anchor[2]);
      if (slot % 2 === 0) {
        ctx.balls = 1;
        ctx.partnerKey = `${kind}:${slot + 1}`;
        helper('partner');
      }
      break;
    }
    case 'pitcherStretch':
    case 'baserunning':
      break;
    case 'pitcherFielding': {
      ctx.balls = 1;
      ctx.coach = at(-4.5, 10.5);
      const rc = firstBaseSpot(5);
      ctx.receiver = facingTo(at(rc[0], rc[1]), 0, 0);
      ctx.aim = facingYaw(ctx.receiver.p[0], ctx.receiver.p[2]);
      helper('coach', 'fungo');
      helper('receiver');
      break;
    }
    case 'shagFlies':
    case 'flyBalls':
    case 'grounders':
    case 'doublePlay': {
      // The fungo coach stands on the line from the fielder's base spot toward home plate.
      const base = anchorFor(kind, p, 0);
      const r = Math.hypot(base[0], base[2]);
      const ux = base[0] / r, uz = base[2] / r;
      const back = kind === 'flyBalls' ? 42 : kind === 'shagFlies' ? 34 : r - 8;
      ctx.coach = at(anchor[0] - ux * back, anchor[2] - uz * back);
      helper('coach', 'fungo');
      ctx.balls = 1;
      if (kind === 'grounders' || kind === 'doublePlay') {
        const k = kind === 'doublePlay' ? 4 : ((RECEIVER_SLOT[p.position] ?? 1) + slot) % 5;
        const rc = firstBaseSpot(k);
        ctx.receiver = facingTo(at(rc[0], rc[1]), 0, 0);
        helper('receiver');
        ctx.aim = facingYaw(ctx.receiver.p[0], ctx.receiver.p[2]);
      }
      if (kind === 'doublePlay') {
        // The pivot man comes from the other side of the bag.
        const side = anchor[0] > 0 ? -1 : 1;
        ctx.pivotFrom = at(side * 6.5, 35.5);
        ctx.bag = at(SECOND[0] + side * 0.6, SECOND[1] - 0.6);
        ctx.aim = facingYaw(ctx.bag.p[0], ctx.bag.p[2]);
        helper('pivot');
      }
      break;
    }
    case 'blocking':
    case 'framing': {
      ctx.balls = 1;
      ctx.coach = { p: [0, 0, kind === 'blocking' ? 9 : 8], yaw: Math.PI };
      const w = toWorld(ctx.coach.p, [0, 0, 0]);
      ctx.coach.p[1] = groundY(w[0]!, w[2]!) - anchor[1];
      helper('coach');
      break;
    }
    case 'battingPractice': {
      ctx.balls = 1;
      const tee = toLocal(anchor[0], 0.78, anchor[2] + 0.55, [0, 0, 0]);
      const net = toLocal(anchor[0] + 0.25, 1.35, anchor[2] + TEE_NET_GAP - 0.06, [0, 0, 0]);
      const below = toLocal(anchor[0] + 0.3, BALL_R, anchor[2] + TEE_NET_GAP - 0.25, [0, 0, 0]);
      const rest = toLocal(anchor[0] + 0.35, BALL_R, anchor[2] + TEE_NET_GAP - 0.75, [0, 0, 0]);
      ctx.pts = [tee, net, below, rest] as [number, number, number][];
      break;
    }
    case 'cage': {
      ctx.balls = 2;
      const tw = BP_THROWER[0] + 0.55, tz = BP_THROWER[1];
      ctx.thrower = { p: toLocal(tw, groundY(tw, tz), tz, [0, 0, 0]) as [number, number, number], yaw: Math.PI - facing };
      const contact = toLocal(0, 0.95, 0.35, [0, 0, 0]);
      // Three batted balls in turn: a fly to left-centre, a deep one to centre, a liner to right.
      const land = [[28, 62], [-6, 80], [-30, 52]].map(([x, z]) => toLocal(x!, BALL_R, z!, [0, 0, 0]));
      ctx.pts = [contact, ...land] as [number, number, number][];
      break;
    }
    case 'bullpen': {
      ctx.balls = 1;
      const pz = ZONES.bullpen;
      const [cx, cz] = zoneToWorld(pz, BULLPEN_PLATE_LOCAL[0] + 0.9, BULLPEN_PLATE_LOCAL[1]);
      ctx.catcher = { p: toLocal(cx, groundY(cx, cz), cz, [0, 0, 0]) as [number, number, number],
        yaw: pz.yaw - Math.PI / 2 - facing };
      break;
    }
  }
  return ctx;
}

/** Most helper figures of each crowded kind drawn at once, across every drill on the field. */
export const HELPER_CAPS = { homeFungo: 2, firstReceiver: 1 } as const;
export type HelperClass = keyof typeof HELPER_CAPS;
/** A fungo coach this close to home plate counts toward the home-plate cap. */
const HOME_RADIUS = 16;

/** Which capped kind scene actor `i` is: a fungo coach by home plate, a receiver at first base, or neither. */
export function helperClass(ctx: SceneCtx, i: number): HelperClass | null {
  const a = ctx.actors[i];
  if (!a) return null;
  if (a.role === 'receiver') return 'firstReceiver';
  if (a.role === 'coach' && a.prop === 'fungo' && ctx.coach) {
    const w = ctx.toWorld(ctx.coach.p, [0, 0, 0]);
    if (Math.hypot(w[0]!, w[2]!) < HOME_RADIUS) return 'homeFungo';
  }
  return null;
}

/**
 * Per scene, the actor indices to leave undrawn so the capped kinds stay within HELPER_CAPS. Earlier scenes in the
 * list keep theirs; the others' balls still fly to and from the same spots, which sit within a few metres.
 */
export function hiddenHelpers(ctxs: readonly (SceneCtx | null)[]): number[][] {
  const used: Record<HelperClass, number> = { homeFungo: 0, firstReceiver: 0 };
  return ctxs.map((c) => {
    const out: number[] = [];
    c?.actors.forEach((_, i) => {
      const k = helperClass(c, i);
      if (!k) return;
      if (used[k] < HELPER_CAPS[k]) used[k]++;
      else out.push(i);
    });
    return out;
  });
}

/** How long before the whole scene repeats exactly (the cage cycles through three batted balls). */
export function sceneCycle(ctx: SceneCtx): number {
  return ctx.kind === 'cage' ? ctx.period * 3 : ctx.period;
}

/**
 * The scene clock. Throwing pairs share one clock (the odd partner runs half a period behind), the cage hitter and
 * the bullpen pitcher run on the raw clock because the BP thrower and the bullpen catcher (Facilities) do, and every
 * other player is desynchronised by his seed.
 */
export function sceneTime(kind: PoseKind, slot: number, clock: number, seed: number): number {
  if (kind === 'partnerCatch' || kind === 'longToss') {
    return clock + Math.floor(slot / 2) * 1.37 + (slot % 2 === 1 ? drillPeriod(kind) / 2 : 0);
  }
  if (kind === 'cage' || kind === 'bullpen') return clock;
  return clock + (seed % 1000) / 97;
}

// ---------------------------------------------------------------------------------------------------------------
// Frame evaluation (allocation-free).

const scratch = newPose();
const scratch2 = newPose();
const v1 = [0, 0, 0], v2 = [0, 0, 0], v3 = [0, 0, 0], vg = [0, 0, 0];

function setBall(b: SceneBall, p: readonly number[]) {
  b.on = true; b.p[0] = p[0]!; b.p[1] = p[1]!; b.p[2] = p[2]!;
}

function lerp3(a: readonly number[], b: readonly number[], k: number, out: number[]): number[] {
  out[0] = a[0]! + (b[0]! - a[0]!) * k; out[1] = a[1]! + (b[1]! - a[1]!) * k; out[2] = a[2]! + (b[2]! - a[2]!) * k;
  return out;
}

/** Point q given in a figure's own frame (at spot p, turned by yaw) -> drill frame. */
function fromSpot(p: readonly number[], yaw: number, q: readonly number[], out: number[]): number[] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const x = q[0]!, y = q[1]!, z = q[2]!;
  out[0] = p[0]! + x * c + z * s; out[1] = p[1]! + y; out[2] = p[2]! - x * s + z * c;
  return out;
}

function placeActor(a: SceneActor, p: readonly number[], yaw: number, batting = false) {
  a.on = true; a.p[0] = p[0]!; a.p[1] = p[1]!; a.p[2] = p[2]!; a.yaw = yaw; a.batting = batting;
}

/** Hand (or glove) of a helper figure posed by `pose` at spot (p, yaw). */
function actorHand(p: readonly number[], yaw: number, pose: Pose, glove: boolean, out: number[]): number[] {
  handPoint(pose, false, glove, v3);
  return fromSpot(p, yaw, v3, out);
}

/** Player's hand or glove at phase f of the current cycle (t0 = cycle start), corrected for the ground under him. */
function playerHand(ctx: SceneCtx, t0: number, f: number, glove: boolean, out: number[]): number[] {
  drillPose(ctx.kind, t0 + f * ctx.period, scratch, ctx.aim);
  if (ctx.kind === 'baserunning') { scratch.root[0] -= ctx.anchor[0]; scratch.root[2] -= ctx.anchor[2]; }
  handPoint(scratch, ctx.throwsLeft, glove, out);
  out[1] = out[1]! + groundLift(ctx, scratch);
  return out;
}

/** Height of the ground under the player's current spot, relative to his anchor (only the mound is not flat). */
function groundLift(ctx: SceneCtx, pose: Pose): number {
  ctx.toWorld(pose.root, vg);
  return groundY(vg[0]!, vg[2]!) - ctx.anchor[1];
}

/** Ball held since it was caught at phase `caught`: in the glove briefly, then moved to the throwing hand. */
function held(ctx: SceneCtx, t0: number, f: number, caught: number, out: number[]): number[] {
  const k = seg((f - caught + 1) % 1, 0.03, 0.07);
  playerHand(ctx, t0, f, true, v1);
  playerHand(ctx, t0, f, false, out);
  return lerp3(v1, out, k, out);
}

/** Is phase f inside [a, b) on the unit circle? */
const inside = (f: number, a: number, b: number) => ((f - a + 1) % 1) < ((b - a + 1) % 1);
/** Progress of f through [a, b) on the unit circle. */
const progress = (f: number, a: number, b: number) => ((f - a + 1) % 1) / ((b - a + 1) % 1);

/** Fungo coach's hands: where he holds the ball, and where the bat meets it (coach frame). */
const FUNGO_HOLD = [0.25, 1.05, 0.4];
const FUNGO_CONTACT = [0.6, 0.95, 0.5];

/** Partner state for catch play (from the occupancy registry). */
export interface PartnerInfo { real: boolean; throwsLeft: boolean }
const NO_PARTNER: PartnerInfo = { real: false, throwsLeft: false };

/** Catch-play partner's hand or glove at his time tp: L ahead of the player, turned half round. */
function partnerPoint(ctx: SceneCtx, tp: number, L: number, left: boolean, glove: boolean, out: number[]): number[] {
  drillPose(ctx.kind, tp, scratch2);
  handPoint(scratch2, left, glove, v3);
  out[0] = -v3[0]!; out[1] = v3[1]!; out[2] = L - v3[2]!;
  return out;
}

/** Bullpen catcher's mitt or throwing hand at time t. */
function penCatcherHand(cat: Spot, t: number, glove: boolean, out: number[]): number[] {
  return actorHand(cat.p, cat.yaw, penCatcherPose(t, scratch2), glove, out);
}

/** Fill `out` with everything in the scene at time t. */
export function sceneFrame(ctx: SceneCtx, t: number, out: SceneFrame, partner: PartnerInfo = NO_PARTNER): SceneFrame {
  const P = ctx.period;
  const f = phaseOf(t, P);
  const t0 = t - f * P;
  drillPose(ctx.kind, t, out.player, ctx.aim);
  if (ctx.kind === 'baserunning') { out.player.root[0] -= ctx.anchor[0]; out.player.root[2] -= ctx.anchor[2]; }
  for (const b of out.balls) b.on = false;
  for (const a of out.actors) a.on = false;
  out.band.on = false;
  const ball = out.balls[0]!;

  switch (ctx.kind) {
    case 'partnerCatch':
    case 'longToss': {
      if (ctx.balls === 0) break;
      const c = CATCH[ctx.kind];
      const L = ctx.partnerDist, pl = partner.real ? partner.throwsLeft : false;
      // Partner: L ahead, turned half round, half a period out of phase.
      // Ghost partner (when no real player has the other half of the pair): his root offset is in his own,
      // half-turned frame, so it flips sign in mine.
      const a = out.actors[0]!;
      drillPose(ctx.kind, t + P / 2, a.pose);
      a.on = !partner.real; a.batting = false; a.yaw = Math.PI;
      a.p[0] = -a.pose.root[0]; a.p[1] = 0; a.p[2] = L - a.pose.root[2];
      a.pose.root[0] = 0; a.pose.root[2] = 0;
      const myCatch = (0.5 + c.arrive) % 1;
      if (inside(f, c.release, c.arrive)) {
        playerHand(ctx, t0, c.release, false, v1);
        partnerPoint(ctx, t0 + (c.arrive) * P + P / 2, L, pl, true, v2);
        setBall(ball, arc(v1, v2, c.apex, progress(f, c.release, c.arrive), v3));
      } else if (inside(f, c.arrive, 0.5 + c.release)) {
        const k = seg(f, c.arrive + 0.03, c.arrive + 0.07);
        partnerPoint(ctx, t0 + (f) * P + P / 2, L, pl, true, v1);
        const g0 = v1[0]!, g1 = v1[1]!, g2 = v1[2]!;
        partnerPoint(ctx, t0 + (f) * P + P / 2, L, pl, false, v2);
        ball.on = true;
        ball.p[0] = g0 + (v2[0]! - g0) * k; ball.p[1] = g1 + (v2[1]! - g1) * k; ball.p[2] = g2 + (v2[2]! - g2) * k;
      } else if (inside(f, 0.5 + c.release, myCatch)) {
        partnerPoint(ctx, t0 + (0.5 + c.release) * P + P / 2, L, pl, false, v1);
        const s0 = v1[0]!, s1 = v1[1]!, s2 = v1[2]!;
        playerHand(ctx, t0 + (myCatch < f ? P : 0), myCatch, true, v2);
        v1[0] = s0; v1[1] = s1; v1[2] = s2;
        setBall(ball, arc(v1, v2, c.apex, progress(f, 0.5 + c.release, myCatch), v3));
      } else {
        setBall(ball, held(ctx, t0, f, myCatch, v3));
      }
      break;
    }
    case 'pitcherStretch': {
      if (f > 0.31 && f < 0.58) {
        out.band.on = true;
        handPoint(out.player, ctx.throwsLeft, false, out.band.a);
        handPoint(out.player, ctx.throwsLeft, true, out.band.b);
      }
      break;
    }
    case 'pitcherFielding': {
      const coach = ctx.coach!, rc = ctx.receiver!;
      // Coach turns to hit toward where the pitcher will field the ball.
      playerHand(ctx, t0, PFP.field, true, v1);
      const cyaw = battingYaw(v1[0]! - coach.p[0], v1[2]! - coach.p[2]);
      const ca = out.actors[0]!, ra = out.actors[1]!;
      fungoPose(f, PFP.tap, ca.pose);
      placeActor(ca, coach.p, cyaw, true);
      catchThrowPose(f, PFP.arrive, PFP.back, 0.14, ra.pose);
      placeActor(ra, rc.p, rc.yaw);
      grounderScript(ctx, t0, f, ball, coach.p, cyaw, rc, PFP.toss, PFP.tap, PFP.field, PFP.release, PFP.arrive,
        PFP.back, PFP.home);
      break;
    }
    case 'shagFlies':
    case 'flyBalls': {
      const coach = ctx.coach!;
      const ca = out.actors[0]!;
      const cyaw = battingYaw(-coach.p[0], -coach.p[2]);
      fungoPose(f, FLY.contact, ca.pose);
      placeActor(ca, coach.p, cyaw, true);
      fromSpot(coach.p, cyaw, FUNGO_CONTACT, v1);
      if (inside(f, FLY.contact, FLY.catchAt)) {
        playerHand(ctx, t0, FLY.catchAt, true, v2);
        setBall(ball, arc(v1, v2, ctx.kind === 'flyBalls' ? 24 : 19, progress(f, FLY.contact, FLY.catchAt), v3));
      } else if (inside(f, FLY.catchAt, FLY.release)) {
        setBall(ball, held(ctx, t0, f, FLY.catchAt, v3));
      } else if (inside(f, FLY.release, FLY.arrive)) {
        playerHand(ctx, t0, FLY.release, false, v1);
        // One hop in front of the coach.
        fromSpot(coach.p, cyaw, ROLL_TO, v2);
        v2[2] = v2[2]! - 3; v2[1] = coach.p[1] + BALL_R;
        setBall(ball, arc(v1, v2, 6, progress(f, FLY.release, FLY.arrive), v3));
      } else if (inside(f, FLY.arrive, FLY.gone)) {
        fromSpot(coach.p, cyaw, ROLL_TO, v2);
        v2[1] = coach.p[1] + BALL_R;
        v1[0] = v2[0]!; v1[1] = v2[1]!; v1[2] = v2[2]! - 3;
        setBall(ball, lerp3(v1, v2, 1 - (1 - progress(f, FLY.arrive, FLY.gone)) ** 2, v3));
      } else if (f >= FLY.gone) {
        ball.on = false;
      } else {
        // New ball: toss it up and hit it.
        fromSpot(coach.p, cyaw, FUNGO_HOLD, v2);
        setBall(ball, arc(v2, v1, 0.5, seg(f, 0, FLY.contact), v3));
      }
      break;
    }
    case 'grounders': {
      const coach = ctx.coach!, rc = ctx.receiver!;
      playerHand(ctx, t0, GROUND.field, true, v1);
      const cyaw = battingYaw(v1[0]! - coach.p[0], v1[2]! - coach.p[2]);
      const ca = out.actors[0]!, ra = out.actors[1]!;
      fungoPose(f, GROUND.contact, ca.pose);
      placeActor(ca, coach.p, cyaw, true);
      catchThrowPose(f, GROUND.arrive, -1, 0, ra.pose);
      placeActor(ra, rc.p, rc.yaw);
      grounderScript(ctx, t0, f, ball, coach.p, cyaw, rc, 0.97, GROUND.contact, GROUND.field, GROUND.release,
        GROUND.arrive, GROUND.gone, 0.9);
      break;
    }
    case 'doublePlay': {
      const coach = ctx.coach!, rc = ctx.receiver!, bag = ctx.bag!, from = ctx.pivotFrom!;
      playerHand(ctx, t0, DP.field, true, v1);
      const cyaw = battingYaw(v1[0]! - coach.p[0], v1[2]! - coach.p[2]);
      const ca = out.actors[0]!, ra = out.actors[1]!, pv = out.actors[2]!;
      fungoPose(f, DP.contact, ca.pose);
      placeActor(ca, coach.p, cyaw, true);
      catchThrowPose(f, DP.arrive, -1, 0, ra.pose);
      placeActor(ra, rc.p, rc.yaw);
      pivotSpot(ctx, f, pv);
      if (inside(f, DP.contact, DP.field)) {
        fromSpot(coach.p, cyaw, FUNGO_CONTACT, v2);
        setBall(ball, grounderRoll(v2, v1, progress(f, DP.contact, DP.field), v3));
      } else if (inside(f, DP.field, DP.feed)) {
        setBall(ball, held(ctx, t0, f, DP.field, v3));
      } else if (inside(f, DP.feed, DP.take)) {
        playerHand(ctx, t0, DP.feed, false, v1);
        pivotHand(ctx, DP.take, true, v2);
        setBall(ball, arc(v1, v2, 0.5, progress(f, DP.feed, DP.take), v3));
      } else if (inside(f, DP.take, DP.relay)) {
        pivotHand(ctx, f, true, v1);
        pivotHand(ctx, f, false, v2);
        setBall(ball, lerp3(v1, v2, seg(f, DP.take + 0.02, DP.take + 0.06), v3));
      } else if (inside(f, DP.relay, DP.arrive)) {
        pivotHand(ctx, DP.relay, false, v1);
        catchThrowPose(DP.arrive, DP.arrive, -1, 0, scratch2);
        actorHand(rc.p, rc.yaw, scratch2, true, v2);
        setBall(ball, arc(v1, v2, 1.3, progress(f, DP.relay, DP.arrive), v3));
      } else if (inside(f, DP.arrive, DP.gone)) {
        setBall(ball, actorHand(rc.p, rc.yaw, ra.pose, true, v3));
      } else if (inside(f, 0.92, DP.contact)) {
        fromSpot(coach.p, cyaw, FUNGO_HOLD, v1);
        fromSpot(coach.p, cyaw, FUNGO_CONTACT, v2);
        setBall(ball, arc(v1, v2, 0.5, seg(progress(f, 0.92, DP.contact), 0.4, 1), v3));
      }
      break;
    }
    case 'baserunning':
      break;
    case 'blocking': {
      const coach = ctx.coach!, ca = out.actors[0]!;
      const g = (f * 2) % 1, h0 = t0 + (f < 0.5 ? 0 : P / 2), side = f < 0.5 ? 1 : -1;
      catchThrowPose(g, BLOCK.back, BLOCK.release, 0.14, ca.pose);
      placeActor(ca, coach.p, coach.yaw);
      if (inside(g, BLOCK.release, BLOCK.bounce)) {
        catchThrowPose(BLOCK.release, BLOCK.back, BLOCK.release, 0.14, scratch2);
        actorHand(coach.p, coach.yaw, scratch2, false, v1);
        v2[0] = side * 0.45; v2[1] = BALL_R; v2[2] = 1.15;
        setBall(ball, arc(v1, v2, 0.6, progress(g, BLOCK.release, BLOCK.bounce), v3));
      } else if (inside(g, BLOCK.bounce, BLOCK.hit)) {
        v1[0] = side * 0.45; v1[1] = BALL_R; v1[2] = 1.15;
        drillPose('blocking', h0 + (BLOCK.hit / 2) * P, scratch);
        v2[0] = scratch.root[0]; v2[1] = 0.72; v2[2] = scratch.root[2] + 0.38; // chest protector
        setBall(ball, arc(v1, v2, 0.12, progress(g, BLOCK.bounce, BLOCK.hit), v3));
      } else if (inside(g, BLOCK.hit, 0.66)) {
        drillPose('blocking', h0 + (BLOCK.hit / 2) * P, scratch);
        v1[0] = scratch.root[0]; v1[1] = 0.72; v1[2] = scratch.root[2] + 0.38;
        v2[0] = scratch.root[0]; v2[1] = BALL_R; v2[2] = scratch.root[2] + 0.8; // smothered, dead in front
        const k = clamp(progress(g, BLOCK.hit, BLOCK.rest), 1);
        lerp3(v1, v2, k, v3);
        v3[1] = Math.max(BALL_R, v1[1]! * (1 - k * k) + BALL_R * k * k + 0.12 * Math.sin(Math.PI * Math.min(1, k * 1.6)));
        setBall(ball, v3);
      } else if (inside(g, 0.66, BLOCK.toss)) {
        drillPose('blocking', h0 + (BLOCK.hit / 2) * P, scratch);
        v1[0] = scratch.root[0]; v1[1] = BALL_R; v1[2] = scratch.root[2] + 0.8;
        playerHand(ctx, h0, (g) / 2, false, v2);
        setBall(ball, lerp3(v1, v2, seg(g, 0.66, BLOCK.pick), v3));
      } else if (inside(g, BLOCK.toss, BLOCK.back)) {
        playerHand(ctx, h0, (BLOCK.toss) / 2, false, v1);
        catchThrowPose(BLOCK.back, BLOCK.back, BLOCK.release, 0.14, scratch2);
        actorHand(coach.p, coach.yaw, scratch2, true, v2);
        setBall(ball, arc(v1, v2, 1.6, progress(g, BLOCK.toss, BLOCK.back), v3));
      } else {
        actorHand(coach.p, coach.yaw, ca.pose, true, v1);
        actorHand(coach.p, coach.yaw, ca.pose, false, v2);
        setBall(ball, lerp3(v1, v2, seg(progress(g, BLOCK.back, BLOCK.release), 0.1, 0.4), v3));
      }
      break;
    }
    case 'framing': {
      const coach = ctx.coach!, ca = out.actors[0]!;
      const q = (f * 4) % 1, q0 = t0 + Math.floor(f * 4) * (P / 4);
      catchThrowPose(q, FRAME.back, FRAME.release, 0.14, ca.pose);
      placeActor(ca, coach.p, coach.yaw);
      if (inside(q, FRAME.release, FRAME.receive)) {
        catchThrowPose(FRAME.release, FRAME.back, FRAME.release, 0.14, scratch2);
        actorHand(coach.p, coach.yaw, scratch2, false, v1);
        playerHand(ctx, q0, (FRAME.receive) / 4, true, v2);
        setBall(ball, arc(v1, v2, 0.45, progress(q, FRAME.release, FRAME.receive), v3));
      } else if (inside(q, FRAME.receive, FRAME.toss)) {
        playerHand(ctx, q0, (q) / 4, true, v1);
        playerHand(ctx, q0, (q) / 4, false, v2);
        setBall(ball, lerp3(v1, v2, seg(q, 0.62, 0.68), v3));
      } else if (inside(q, FRAME.toss, FRAME.back)) {
        playerHand(ctx, q0, (FRAME.toss) / 4, false, v1);
        catchThrowPose(FRAME.back, FRAME.back, FRAME.release, 0.14, scratch2);
        actorHand(coach.p, coach.yaw, scratch2, true, v2);
        setBall(ball, arc(v1, v2, 1.1, progress(q, FRAME.toss, FRAME.back), v3));
      } else {
        actorHand(coach.p, coach.yaw, ca.pose, true, v1);
        actorHand(coach.p, coach.yaw, ca.pose, false, v2);
        setBall(ball, lerp3(v1, v2, seg(progress(q, FRAME.back, FRAME.release), 0.1, 0.4), v3));
      }
      break;
    }
    case 'battingPractice': {
      // The tee ball itself is part of the station; this is the ball he just hit.
      const tee = ctx.pts[0]!, net = ctx.pts[1]!, below = ctx.pts[2]!, rest = ctx.pts[3]!;
      if (inside(f, TEE.contact, TEE.net)) setBall(ball, arc(tee, net, 0.08, progress(f, TEE.contact, TEE.net), v3));
      else if (inside(f, TEE.net, TEE.drop)) {
        const k = progress(f, TEE.net, TEE.drop);
        lerp3(net, below, k, v3);
        v3[1] = net[1]! + (BALL_R - net[1]!) * k * k + 0.15 * Math.max(0, Math.sin(Math.PI * (k - 0.85) / 0.15));
        setBall(ball, v3);
      } else if (inside(f, TEE.drop, TEE.gone)) setBall(ball, lerp3(below, rest, seg(f, TEE.drop, TEE.gone), v3));
      break;
    }
    case 'cage': {
      const th = ctx.thrower!;
      const contact = ctx.pts[0]!;
      bpThrowerPose(t, scratch2);
      if (inside(f, 0.86, CAGE.release)) {
        setBall(ball, actorHand(th.p, th.yaw, scratch2, false, v3)); // fresh ball out of the bucket
      } else if (inside(f, CAGE.release, CAGE.contact)) {
        bpThrowerPose(t0 + CAGE.release * P, scratch2);
        actorHand(th.p, th.yaw, scratch2, false, v1);
        setBall(ball, arc(v1, contact, 0.35, progress(f, CAGE.release, CAGE.contact), v3));
      }
      // The batted ball from the most recent swing, still in the air or rolling.
      const k = Math.floor((t - CAGE.contact * P) / P);
      const since = t - (k * P + CAGE.contact * P);
      const land = ctx.pts[1 + (((k % 3) + 3) % 3)]!;
      const flight = CAGE.flight + (((k % 3) + 3) % 3 === 2 ? -0.9 : 0);
      const apex = [16, 24, 6][((k % 3) + 3) % 3]!;
      const hit = out.balls[1]!;
      if (since < flight) {
        setBall(hit, arc(contact, land, apex, since / flight, v3));
      } else if (since < flight + 0.9) {
        // Skips once and rolls on in the same direction.
        const u = (since - flight) / 0.9;
        const dx = land[0]! - contact[0]!, dz = land[2]! - contact[2]!, r = Math.hypot(dx, dz);
        const roll = 9 * (1 - (1 - u) * (1 - u));
        v3[0] = land[0]! + (dx / r) * roll; v3[2] = land[2]! + (dz / r) * roll;
        v3[1] = BALL_R + 1.2 * Math.max(0, Math.sin(Math.PI * u / 0.45)) * (u < 0.45 ? 1 : 0);
        setBall(hit, v3);
      }
      break;
    }
    case 'bullpen': {
      const cat = ctx.catcher!;
      if (inside(f, PEN.release, PEN.mitt)) {
        playerHand(ctx, t0, PEN.release, false, v1);
        penCatcherHand(cat, t0 + (PEN.mitt) * P, true, v2);
        setBall(ball, arc(v1, v2, 0.3, progress(f, PEN.release, PEN.mitt), v3));
      } else if (inside(f, PEN.mitt, PEN.toss)) {
        penCatcherHand(cat, t0 + (f) * P, true, v1);
        const g0 = v1[0]!, g1 = v1[1]!, g2 = v1[2]!;
        penCatcherHand(cat, t0 + (f) * P, false, v2);
        v1[0] = g0; v1[1] = g1; v1[2] = g2;
        setBall(ball, lerp3(v1, v2, seg(f, PEN.mitt + 0.04, PEN.mitt + 0.08), v3));
      } else if (inside(f, PEN.toss, PEN.back)) {
        penCatcherHand(cat, t0 + (PEN.toss) * P, false, v1);
        const s0 = v1[0]!, s1 = v1[1]!, s2 = v1[2]!;
        playerHand(ctx, t0, PEN.back, true, v2);
        v1[0] = s0; v1[1] = s1; v1[2] = s2;
        setBall(ball, arc(v1, v2, 1.4, progress(f, PEN.toss, PEN.back), v3));
      } else {
        setBall(ball, held(ctx, t0, f, PEN.back, v3));
      }
      break;
    }
  }
  return out;
}

const ROLL_TO = [0, BALL_R, 0.9];
const clamp = (x: number, hi: number) => Math.min(hi, Math.max(0, x));

/**
 * Shared fungo-grounder script: coach holds the ball [home, toss), tosses and hits it at `tap`, it rolls to the
 * fielder's glove at `field`, he transfers and throws at `release`, the receiver gloves it at `arrive`, then either
 * throws it back to the coach (`back` -> `home`) or drops it in the bucket (ball off from `back` to `home`).
 */
function grounderScript(ctx: SceneCtx, t0: number, f: number, ball: SceneBall, coachP: readonly number[], cyaw: number,
  rc: Spot, toss: number, tap: number, field: number, release: number, arrive: number, back: number, home: number) {
  const throwsBack = ctx.kind === 'pitcherFielding';
  if (inside(f, tap, field)) {
    fromSpot(coachP, cyaw, FUNGO_CONTACT, v1);
    playerHand(ctx, t0, field, true, v2);
    setBall(ball, grounderRoll(v1, v2, progress(f, tap, field), v3));
  } else if (inside(f, field, release)) {
    setBall(ball, held(ctx, t0, f, field, v3));
  } else if (inside(f, release, arrive)) {
    playerHand(ctx, t0, release, false, v1);
    catchThrowPose(arrive, arrive, throwsBack ? back : -1, 0.14, scratch2);
    actorHand(rc.p, rc.yaw, scratch2, true, v2);
    setBall(ball, arc(v1, v2, 1.2, progress(f, release, arrive), v3));
  } else if (inside(f, arrive, back)) {
    catchThrowPose(f, arrive, throwsBack ? back : -1, 0.14, scratch2);
    actorHand(rc.p, rc.yaw, scratch2, true, v1);
    const g0 = v1[0]!, g1 = v1[1]!, g2 = v1[2]!;
    actorHand(rc.p, rc.yaw, scratch2, false, v2);
    v1[0] = g0; v1[1] = g1; v1[2] = g2;
    setBall(ball, lerp3(v1, v2, throwsBack ? seg(f, arrive + 0.03, arrive + 0.07) : 0, v3));
  } else if (inside(f, back, home)) {
    if (!throwsBack) return; // into the bucket at first
    catchThrowPose(back, arrive, back, 0.14, scratch2);
    actorHand(rc.p, rc.yaw, scratch2, false, v1);
    fromSpot(coachP, cyaw, FUNGO_HOLD, v2);
    setBall(ball, arc(v1, v2, 3, progress(f, back, home), v3));
  } else if (inside(f, home, toss)) {
    setBall(ball, fromSpot(coachP, cyaw, FUNGO_HOLD, v3));
  } else {
    fromSpot(coachP, cyaw, FUNGO_HOLD, v1);
    fromSpot(coachP, cyaw, FUNGO_CONTACT, v2);
    setBall(ball, arc(v1, v2, 0.5, progress(f, toss, tap), v3));
  }
}

/** Pivot man: waits off the bag, breaks to it, takes the feed, steps across toward first, jogs back. */
function pivotSpot(ctx: SceneCtx, f: number, a: SceneActor) {
  const from = ctx.pivotFrom!, bag = ctx.bag!, rc = ctx.receiver!;
  const toBag = seg(f, 0.28, 0.45) - seg(f, 0.7, 0.95);
  const across = 0.7 * (seg(f, DP.take + 0.02, DP.relay - 0.02) - seg(f, 0.7, 0.95));
  const dx = rc.p[0] - bag.p[0], dz = rc.p[2] - bag.p[2], r = Math.hypot(dx, dz);
  lerp3(from.p, bag.p, toBag, a.p);
  a.p[0] += (dx / r) * across; a.p[2] += (dz / r) * across;
  a.on = true; a.batting = false;
  // Face the feeder (the player, near the origin) until he has it, then turn to first.
  const faceFeed = facingYaw(-a.p[0], -a.p[2]);
  const faceFirst = facingYaw(dx, dz);
  const k = seg(f, DP.take + 0.01, DP.relay - 0.03) - seg(f, DP.relay + 0.08, 0.9);
  let d = faceFirst - faceFeed;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  a.yaw = faceFeed + d * k;
  pivotPose(f, a.pose);
}

function pivotHand(ctx: SceneCtx, f: number, glove: boolean, out: number[]): number[] {
  const tmp = pivotScratch;
  pivotSpot(ctx, f, tmp);
  return actorHand(tmp.p, tmp.yaw, tmp.pose, glove, out);
}
const pivotScratch: SceneActor = { on: false, p: [0, 0, 0], yaw: 0, pose: newPose(), batting: false };
