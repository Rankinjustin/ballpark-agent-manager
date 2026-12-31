// Pure layout of the football stadium. Metres; midfield at the origin, +z toward the south end zone, +y up. The page looks south from
// the north end zone, so west, the home team's sideline, is on the right, which in these axes is -x.
import type { RosterEntry } from '@bb/shared';
import type { Target, Vec3 } from '../layout';
import type { FootballDrill } from './drills';

export const YD = 0.9144;
/** Goal lines, end lines and sidelines, from the middle of the field. */
export const GOAL_LINE = 50 * YD, END_LINE = 60 * YD, SIDELINE = (160 / 6) * YD;
/** The white border around the field, 6 ft wide. */
export const BORDER = 2 * YD;

/** The wall in front of the stands: a rounded rectangle with sides that bow a little, |x/a|^n + |z/b|^n = 1. */
const WALL = { a: 36.5, b: 63, n: 3.2 };
const wallAt = (x: number, z: number) => Math.abs(x / WALL.a) ** WALL.n + Math.abs(z / WALL.b) ** WALL.n;
export const WALL_H = 1.6;

/** A point of an outline seen from above, with the direction away from the field. */
export interface RingPt { x: number; z: number; nx: number; nz: number }

/** The wall as a closed loop of evenly spaced points, starting in the west and turning toward the south. */
export function wallRing(count = 144): RingPt[] {
  const fine = Array.from({ length: 4001 }, (_, i) => {
    const t = (i / 4000) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    return [-WALL.a * Math.sign(c) * Math.abs(c) ** (2 / WALL.n), WALL.b * Math.sign(s) * Math.abs(s) ** (2 / WALL.n)] as const;
  });
  const far = [0];
  for (let i = 1; i < fine.length; i++) far.push(far[i - 1]! + Math.hypot(fine[i]![0] - fine[i - 1]![0], fine[i]![1] - fine[i - 1]![1]));
  const out: RingPt[] = [];
  for (let i = 0, k = 0; i < count; i++) {
    const want = (i / count) * far.at(-1)!;
    while (far[k + 1]! < want) k++;
    const f = (want - far[k]!) / (far[k + 1]! - far[k]!), [x0, z0] = fine[k]!, [x1, z1] = fine[k + 1]!;
    const x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
    const nx = Math.sign(x) * Math.abs(x / WALL.a) ** (WALL.n - 1) / WALL.a, nz = Math.sign(z) * Math.abs(z / WALL.b) ** (WALL.n - 1) / WALL.b;
    const l = Math.hypot(nx, nz);
    out.push({ x, z, nx: nx / l, nz: nz / l });
  }
  return out;
}

/** True inside the wall, with a small margin. */
export const onField = (x: number, z: number) => wallAt(x * 1.04, z * 1.025) < 1;

/** The bench area on the west sideline, the medical tent beside it, and the head coach in front of both. */
export const BENCH = { x: -32, from: -17, to: 13 };
export const TENT: [number, number] = [-32.4, -27];
export const COACH: [number, number] = [-27.2, -20.5];
const EAST = Math.PI / 2;

const LINE_ROW = 14;
/** The line in front of the coach, along the sideline to the south. A full row turns back on the field side. */
function lineSpot(s: number): [number, number] {
  const row = Math.floor(s / LINE_ROW), i = s % LINE_ROW;
  return [COACH[0] + row * 1.55, COACH[1] + 1.9 + (row % 2 ? LINE_ROW - 1 - i : i) * 1.55];
}

/** Three staggered rows, in front of the benches and behind them. */
function benchSpot(s: number): [number, number] {
  const row = s % 3, col = Math.floor(s / 3) % 15;
  return [BENCH.x + [1.1, 2.4, -1.3][row]!, BENCH.from + 1 + col * 1.95 + (row === 1 ? 0.95 : 0)];
}

/** Two rows of four in front of the tent. */
const tentSpot = (s: number): [number, number] => [TENT[0] + 2.4 + (Math.floor(s / 4) % 2) * 1.4, TENT[1] - 3 + (s % 4) * 1.8];

/** How many can test at once; the others wait their turn. */
export const TESTING: Partial<Record<FootballDrill, number>> = { fieldGoal: 1, net: 2, endZone: 4 };
/** Where the goal posts at the north end are; the ball for a field goal lies POSTS metres in front of them. */
export const POSTS = 20.86;
const NORTH = Math.PI;

/** Groups of a drill side by side: from (x, z), `cols` to a row, dx apart, then rows dz apart. North, where the page looks from, is -z. */
const PLACE: Record<Exclude<FootballDrill, 'catch' | 'fieldGoal' | 'net' | 'endZone'>, { x: number; z: number; cols: number; dx: number; dz: number; yaw: number }> = {
  sled: { x: -18.5, z: -27, cols: 3, dx: 5.8, dz: 2.7, yaw: EAST },
  tackle: { x: 3, z: -27, cols: 3, dx: 5.2, dz: 2.7, yaw: EAST },
  shuffle: { x: -18.5, z: -13.5, cols: 8, dx: 4.9, dz: 2, yaw: NORTH },
  stretch: { x: -18, z: -9.8, cols: 8, dx: 2.2, dz: 2.3, yaw: NORTH },
  bags: { x: 2.5, z: -8.8, cols: 2, dx: 8.4, dz: 2.9, yaw: EAST },
  dropBack: { x: 5.5, z: 2.6, cols: 1, dx: 0, dz: 2, yaw: EAST },
  route: { x: 4, z: 20, cols: 1, dx: 0, dz: 3, yaw: EAST },
  backpedal: { x: -10, z: 14, cols: 1, dx: 0, dz: 3.1, yaw: EAST },
  snap: { x: 20.2, z: -20, cols: 1, dx: 0, dz: 9, yaw: 0 },
  kick: { x: 21.6, z: -27, cols: 1, dx: 0, dz: 9, yaw: 0 },
  punt: { x: 25, z: -30, cols: 8, dx: 1.2, dz: 2, yaw: 0 },
};
/** Pairs in lanes along the field; a second group is farther south. */
const CATCH = { x: -18, z: 1, dx: 2.2, lanes: 8, far: 9, next: 41 };

/** The tests, at the goal posts: one kicker, a net on either side, four receivers. The others wait behind them. */
function testSpot(target: 'fieldGoal' | 'net' | 'endZone', s: number): [number, number, number] {
  const wait = s - (TESTING[target] ?? 0), side = s % 2 ? -1 : 1, k = Math.floor(s / 2);
  if (target === 'fieldGoal') return wait < 0 ? [0, POSTS - END_LINE, NORTH] : [3 + wait * 1.6, POSTS - END_LINE + 2, NORTH];
  if (target === 'net') return wait < 0 ? [side * 17, -50.3, side * EAST] : [side * (15.4 + k * 1.6), -43.4, NORTH];
  return wait < 0 ? [side * (7.5 + k * 4.4), -39.7, NORTH] : [side * (1.4 + k * 1.7), -35.4 + 0.2 * k, NORTH];
}

/** Where someone starts, and which way he looks. */
function spot(target: Target, slot: number): [number, number, number] {
  if (target === 'manager') { const [x, z] = lineSpot(slot); return [x, z, Math.atan2(COACH[0] - x, COACH[1] - z)]; }
  if (target === 'trainer') return [...tentSpot(slot), EAST];
  if (target === 'fieldGoal' || target === 'net' || target === 'endZone') return testSpot(target, slot);
  if (target === 'catch') {
    const pair = Math.floor(slot / 2);
    return [CATCH.x + (pair % CATCH.lanes) * CATCH.dx, CATCH.z + (slot % 2) * CATCH.far + (pair < CATCH.lanes ? 0 : CATCH.next), slot % 2 ? NORTH : 0];
  }
  const p = PLACE[target as keyof typeof PLACE];
  return p ? [p.x + (slot % p.cols) * p.dx, p.z + Math.floor(slot / p.cols) * p.dz, p.yaw] : [...benchSpot(slot), EAST];
}

export function anchorFor(target: Target, _p: RosterEntry, slot: number): Vec3 {
  const [x, z] = spot(target, slot);
  return [x, 0, z];
}

export const facingFor = (target: Target, _p: RosterEntry, slot: number): number => spot(target, slot)[2];
/** He faces the first in line. */
export const COACH_YAW = 0;
