// A drill scene in both sports: everything around one working player, as a pure function of time. No three.js here.
//
// Coordinates are in the player's drill frame: origin at his anchor, x = his left, y = up (relative to the anchor's
// ground height), z = his facing. Helper figures carry their own position and yaw in that frame.
import { newPose, type Pose } from './pose';
import type { PoseKind } from './drillMotion';
import type { FootballDrill } from './football/drills';
import type { Vec3 } from './layout';

/** What moves a player: a drill or a test, of either sport. */
export type SceneKind = PoseKind | FootballDrill;

export type ActorRole = 'partner' | 'coach' | 'receiver' | 'pivot';
export interface ActorSpec { role: ActorRole; prop: 'glove' | 'fungo' | 'none'; throwsLeft: boolean }

/** `axis`: which way a football points; without one it points the way it flies. */
export interface SceneBall { on: boolean; p: [number, number, number]; axis?: readonly [number, number, number] | null }
/** Something to practice with, on the ground at (x, z). */
export interface Gear { kind: 'bag' | 'sled' | 'dummy' | 'net' | 'balls'; x: number; z: number; yaw?: number }
export interface SceneActor { on: boolean; p: [number, number, number]; yaw: number; pose: Pose; batting: boolean }
export interface SceneFrame {
  player: Pose;
  balls: SceneBall[];
  actors: SceneActor[];
  /** Resistance band between the hands (pitcher stretch). */
  band: { on: boolean; a: [number, number, number]; b: [number, number, number] };
  /** How far the sled's pad or the dummy is pushed over, radians. */
  tilt: number;
}

/** What the page needs to know about a scene to draw it. Each sport adds its own. */
export interface Scene {
  kind: SceneKind;
  anchor: Vec3;
  facing: number;
  /** True when the player holds a bat. */
  batting: boolean;
  /** Number of balls this scene animates (0..3). */
  balls: number;
  actors: ActorSpec[];
  gear?: readonly Gear[];
  /** Registry key of the real partner (catch play, even slot), if one may be standing there. */
  partnerKey: string | null;
  toWorld(p: readonly number[], out: number[]): number[];
}

/** Partner state for catch play (from the occupancy registry). */
export interface PartnerInfo { real: boolean; throwsLeft: boolean }

export function newSceneFrame(): SceneFrame {
  const ball = (): SceneBall => ({ on: false, p: [0, 0, 0] });
  const actor = (): SceneActor => ({ on: false, p: [0, 0, 0], yaw: 0, pose: newPose(), batting: false });
  return { player: newPose(), balls: [ball(), ball(), ball()], actors: [actor(), actor(), actor()],
    band: { on: false, a: [0, 0, 0], b: [0, 0, 0] }, tilt: 0 };
}

/** A thrown or batted ball: straight ground track, parabolic height peaking `apex` above the chord midpoint. */
export function arc(a: readonly number[], b: readonly number[], apex: number, u: number, out: number[]): number[] {
  out[0] = a[0]! + (b[0]! - a[0]!) * u;
  out[1] = a[1]! + (b[1]! - a[1]!) * u + 4 * apex * u * (1 - u);
  out[2] = a[2]! + (b[2]! - a[2]!) * u;
  return out;
}

export function setBall(b: SceneBall, p: readonly number[]) {
  b.on = true; b.p[0] = p[0]!; b.p[1] = p[1]!; b.p[2] = p[2]!;
}

export function lerp3(a: readonly number[], b: readonly number[], k: number, out: number[]): number[] {
  out[0] = a[0]! + (b[0]! - a[0]!) * k; out[1] = a[1]! + (b[1]! - a[1]!) * k; out[2] = a[2]! + (b[2]! - a[2]!) * k;
  return out;
}

/** Point q given in a figure's own frame (at spot p, turned by yaw) -> drill frame. */
export function fromSpot(p: readonly number[], yaw: number, q: readonly number[], out: number[]): number[] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const x = q[0]!, y = q[1]!, z = q[2]!;
  out[0] = p[0]! + x * c + z * s; out[1] = p[1]! + y; out[2] = p[2]! - x * s + z * c;
  return out;
}

export function placeActor(a: SceneActor, p: readonly number[], yaw: number, batting = false) {
  a.on = true; a.p[0] = p[0]!; a.p[1] = p[1]!; a.p[2] = p[2]!; a.yaw = yaw; a.batting = batting;
}

/** Is phase f inside [a, b) on the unit circle? */
export const inside = (f: number, a: number, b: number) => ((f - a + 1) % 1) < ((b - a + 1) % 1);
/** Progress of f through [a, b) on the unit circle. */
export const progress = (f: number, a: number, b: number) => ((f - a + 1) % 1) / ((b - a + 1) % 1);
