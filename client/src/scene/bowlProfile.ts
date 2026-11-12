// Cross-section of the seating bowl around the field, shared by the stadium and the outfield landmarks.
import * as THREE from 'three';
import { fieldBoundary, ZONES, type BoundaryPoint } from './layout';

const FIELD_CENTER: [number, number] = [0, 45];

export interface Ring { x: number; z: number; nx: number; nz: number; kind: BoundaryPoint['kind']; theta: number; eye: number }

export function ringFromBoundary(): Ring[] {
  const b = fieldBoundary();
  const n = b.length;
  return b.map((p, i) => {
    const a = b[(i - 1 + n) % n]!, c = b[(i + 1) % n]!;
    const tx = c.x - a.x, tz = c.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    let nx = tz / l, nz = -tx / l;
    if (nx * (p.x - FIELD_CENTER[0]) + nz * (p.z - FIELD_CENTER[1]) < 0) { nx = -nx; nz = -nz; }
    const theta = Math.atan2(p.x, p.z);
    // Batter's eye: no seats in straightaway centre field.
    const eye = p.kind === 'fence' ? 1 - THREE.MathUtils.smoothstep(Math.abs(theta), 0.1, 0.16) : 0;
    return { x: p.x, z: p.z, nx, nz, kind: p.kind, theta, eye };
  });
}

export type Seg = 'wall' | 'tread' | 'riser' | 'fascia' | 'suite' | 'facade' | 'roofline';
/** w: how much of the grandstand is present here (seat rows with w < 0.6 get no seats). */
export interface ProfilePt { off: number; y: number; seg: Seg; seatRow?: boolean; w?: number }

const LOWER_ROWS = 20, LOGE_ROWS = 9, TERRACE_ROWS = 18;
/** Outfield wall height: 8 ft, foul line to foul line. */
export const WALL_H = 2.44;

/**
 * 1 where the full four-level grandstand stands (foul territory, out to the foul poles), 0 in the outfield,
 * where there are only the field-level and loge bleachers.
 */
export function grandstand(theta: number): number {
  return THREE.MathUtils.smoothstep(Math.abs(theta), 0.66, 0.8);
}

const PEN_THETA = Math.atan2(ZONES.bullpen.center[0], ZONES.bullpen.center[1]);
/** Half the pen's angular width at the fence, and how far behind the wall its floor runs. */
const PEN_HALF = 0.118, PEN_RAMP = 0.03;
export const PEN_DEPTH = 16.5;

/** 1 behind the home bullpen (left-centre), where the first bleacher rows give way to the pen floor; 0 elsewhere. */
export function penWeight(r: Pick<Ring, 'kind' | 'theta'>): number {
  if (r.kind !== 'fence') return 0;
  return 1 - THREE.MathUtils.smoothstep(Math.abs(r.theta - PEN_THETA), PEN_HALF, PEN_HALF + PEN_RAMP);
}

/** Cross-section of the stands at a ring point: (distance out from the wall, height). */
export function profile(r: Ring): ProfilePt[] {
  const outfield = r.kind === 'fence';
  const d = grandstand(r.theta);
  const wallTop = outfield ? WALL_H : 1.25;
  const k = THREE.MathUtils.lerp(0.68, 1, d); // outfield bleachers are shallower
  const pts: ProfilePt[] = [{ off: 0, y: wallTop, seg: 'wall' }, { off: 1.2, y: wallTop, seg: 'tread' }];
  let off = 1.2, y = wallTop;
  // Field level.
  for (let i = 0; i < LOWER_ROWS; i++) {
    y += 0.42 * k; pts.push({ off, y, seg: 'riser' });
    off += 0.85; pts.push({ off, y, seg: 'tread', seatRow: true });
  }
  off += 4.5; pts.push({ off, y, seg: 'tread' }); // concourse
  y += 3.4 * k; pts.push({ off, y, seg: 'fascia' });
  off += 1.0; pts.push({ off, y, seg: 'tread' });
  // Loge level (the loge bleachers in the outfield).
  for (let i = 0; i < LOGE_ROWS; i++) {
    y += 0.5 * k; pts.push({ off, y, seg: 'riser' });
    off += 0.85; pts.push({ off, y, seg: 'tread', seatRow: true });
  }
  off += 1.0; pts.push({ off, y, seg: 'tread' });
  // Club level suites and the terrace deck: foul pole to foul pole only.
  y += 4.6 * d; pts.push({ off, y, seg: 'suite' });
  y += 1.0 * d; pts.push({ off, y, seg: 'fascia' });
  off += 1.0 * d; pts.push({ off, y, seg: 'tread' });
  for (let i = 0; i < TERRACE_ROWS; i++) {
    y += 0.62 * d; pts.push({ off, y, seg: 'riser', w: d });
    off += 0.9 * d; pts.push({ off, y, seg: 'tread', seatRow: true, w: d });
  }
  off += 2; pts.push({ off, y, seg: 'tread' });
  y += THREE.MathUtils.lerp(4, 6, d); pts.push({ off, y, seg: 'facade' });
  off += 1.4; pts.push({ off, y, seg: 'roofline' });
  pts.push({ off, y: 0, seg: 'facade' });
  // Home bullpen: the rows just behind the wall drop to a floor below the field paint (no seats there).
  const pen = penWeight(r);
  if (pen > 0) {
    for (const p of pts) {
      if (p.off <= 0 || p.off >= PEN_DEPTH) continue;
      p.y = THREE.MathUtils.lerp(p.y, -0.03, pen);
      p.w = Math.min(p.w ?? 1, 1 - pen);
    }
  }
  // Batter's eye: flatten the centre-field bleachers into a dark block under the video board.
  if (r.eye > 0) {
    for (const p of pts) {
      if (p.off < 31) p.y = THREE.MathUtils.lerp(p.y, 7, r.eye);
    }
  }
  return pts;
}
