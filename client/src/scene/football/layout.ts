// Pure layout of the football stadium. Metres; midfield at the origin, +z toward the south end zone, +y up. The page looks south from
// the north end zone, so west, the home team's sideline, is on the right, which in these axes is -x.
import type { RosterEntry } from '@bb/shared';
import type { Target, Vec3 } from '../layout';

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

export function anchorFor(target: Target, _p: RosterEntry, slot: number): Vec3 {
  const [x, z] = target === 'manager' ? lineSpot(slot) : target === 'trainer' ? tentSpot(slot) : benchSpot(slot);
  return [x, 0, z];
}

export function facingFor(target: Target, p: RosterEntry, slot: number): number {
  if (target !== 'manager') return EAST;
  const [x, , z] = anchorFor(target, p, slot);
  return Math.atan2(COACH[0] - x, COACH[1] - z);
}
/** He faces the first in line. */
export const COACH_YAW = 0;
