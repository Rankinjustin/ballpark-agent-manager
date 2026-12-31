// The one place that knows which sport is shown. Everything a sport decides for itself is asked here; only the buildings are
// chosen elsewhere (Ballpark.tsx).
import type { BufferGeometry, Material, Texture } from 'three';
import type { RosterEntry, Sport as SportName, WORDS } from '@bb/shared';
import type { Target, Vec3 } from './layout';
import type { PartnerInfo, Scene, SceneFrame, SceneKind } from './scene';
import { baseball } from './baseball';
import { football } from './football/football';

export interface Sport {
  words: (typeof WORDS)[SportName] & {
    ball: string;
    /** How players speak to the manager, his name for the page's hint, and where the free ones are. */
    chief: string; manager: string; resting: string;
    spots: Partial<Record<Target, string>>;
  };
  /** Where the page starts looking from and at, and a spot in the open to look from when a wall is behind the camera. */
  camera: { from: Vec3; at: Vec3; open: [number, number] };
  /** Where the sun shines from, and how far the sky's photo is turned so that its own sun is there too. */
  sun: { from: Vec3; turn: number };
  manager: { at: [number, number]; yaw: number; name: string };
  /** How players look: the lettering on the outfit, which of the three builds, and whether they wear a glove. */
  figure: { letters(name: string, number: number | string): Texture; look(p: RosterEntry, seed: number): number; glove: boolean;
    /** Seen from farther away than this, the light over his head is drawn bigger, so that its color stays readable. */
    light?: number;
    /** What is written on the coaches' jackets, when they have some. */
    jacket?(): Texture };
  /** The ball, pointing along y, and half its thickness. Seen from farther away than `near`, it is drawn bigger, so that it stays visible. */
  ball: { shape(): BufferGeometry; paint(): Material; r: number; near: number };
  /** Where tests are run. */
  testSpots: ReadonlySet<Target>;
  /** Where he works or tests. `testers`: everyone who tests now. */
  workSpot(p: RosterEntry, testing: boolean, seed: number, testers: readonly RosterEntry[]): Target;
  /** True when this slot only waits there for its turn. */
  waits(target: Target, slot: number): boolean;
  anchorFor(target: Target, p: RosterEntry, slot: number): Vec3;
  facingFor(target: Target, p: RosterEntry, slot: number): number;
  groundY(x: number, z: number): number;
  onField(x: number, z: number): boolean;
  makeScene(kind: SceneKind, p: RosterEntry, slot: number): Scene | null;
  sceneTime(kind: SceneKind, slot: number, clock: number, seed: number): number;
  sceneFrame(scene: Scene, t: number, out: SceneFrame, partner?: PartnerInfo): SceneFrame;
  /** Per scene, the helpers not to draw, so that a crowded spot stays readable. */
  hiddenHelpers(scenes: readonly (Scene | null)[]): number[][];
}

/** Written into the page by the server; a change of sport is a restart, and that reloads the page. */
export const isFootball = typeof window !== 'undefined' && window.__BALLPARK_SPORT__ === 'football';
export const SPORT: Sport = isFootball ? football : baseball;
