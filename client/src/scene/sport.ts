// The one place that knows which sport is shown. Everything a sport decides for itself is asked here; only the buildings are
// chosen elsewhere (Ballpark.tsx).
import type { RosterEntry } from '@bb/shared';
import type { PoseKind } from './drillMotion';
import type { Target, Vec3 } from './layout';
import type { PartnerInfo, Scene, SceneFrame } from './scene';
import { baseball } from './baseball';
import { football } from './football/football';

export interface Sport {
  words: {
    title: string;
    ball: string;
    /** How players speak to the manager, his name for the page's hint, and where the free ones are. */
    chief: string; manager: string; resting: string;
    spots: Record<Target, string>;
  };
  /** Where the page starts looking from and at, and a spot in the open to look from when a wall is behind the camera. */
  camera: { from: Vec3; at: Vec3; open: [number, number] };
  manager: { at: [number, number]; yaw: number; name: string };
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
  makeScene(kind: PoseKind, p: RosterEntry, slot: number): Scene | null;
  sceneTime(kind: PoseKind, slot: number, clock: number, seed: number): number;
  sceneFrame(scene: Scene, t: number, out: SceneFrame, partner?: PartnerInfo): SceneFrame;
  /** Per scene, the helpers not to draw, so that a crowded spot stays readable. */
  hiddenHelpers(scenes: readonly (Scene | null)[]): number[][];
}

/** Written into the page by the server; a change of sport is a restart, and that reloads the page. */
export const isFootball = typeof window !== 'undefined' && window.__BALLPARK_SPORT__ === 'football';
export const SPORT: Sport = isFootball ? football : baseball;
