// Stands and buildings: a cross-section pulled along an outline.
import * as THREE from 'three';
import type { Seat } from '../crowdParts';
import type { RingPt } from './layout';

/**
 * A corner of the cross-section: distance from the outline, height, and the colour of the face that leads to it. `row`: people sit on
 * this face, on a metal bench or on chairs. `tex`: this face is left out here and drawn by `band` with a texture.
 */
export interface Pt { off: number; y: number; colour: string; row?: 'bench' | 'chair'; tex?: string }

const AISLE = 0.55; // half its width
const SEAT = 0.58;
const BENCH = '#b4b9bb', STEP = '#d9a320';

interface Mesh { pos: number[]; col: number[] }
type P3 = [number, number, number];
const quad = (m: Mesh, a: P3, b: P3, c: P3, d: P3, k: THREE.Color) => {
  m.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < 6; i++) m.col.push(k.r, k.g, k.b);
};

const at = (r: RingPt, off: number, y: number): P3 => [r.x + r.nx * off, y, r.z + r.nz * off];
/** The point `d` metres from a toward b. */
const toward = (a: P3, b: P3, d: number): P3 => {
  const k = d / Math.hypot(b[0] - a[0], b[2] - a[2]);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};

export interface Stand { geometry: THREE.BufferGeometry; benches: Seat[]; chairs: Seat[] }

/** `aisle(i)`: a yellow stairway runs up from outline point i. A stand that isn't closed gets side walls. */
export function sweep(ring: readonly RingPt[], profile: (r: RingPt) => Pt[], closed: boolean, aisle: (i: number) => boolean = () => false): Stand {
  const mesh: Mesh = { pos: [], col: [] }, k = new THREE.Color(), benches: Seat[] = [], chairs: Seat[] = [];
  const profs = ring.map(profile), n = ring.length, last = closed ? n : n - 1;
  profs[0]!.forEach((p0, j) => {
    if (!j) return;
    let carry = 0;
    for (let i = 0; i < last; i++) {
      const i2 = (i + 1) % n, r = ring[i]!, r2 = ring[i2]!, lo = profs[i]![j - 1]!, lo2 = profs[i2]![j - 1]!, hi = profs[i]![j]!, hi2 = profs[i2]![j]!;
      const a = at(r, lo.off, lo.y), b = at(r2, lo2.off, lo2.y), c = at(r2, hi2.off, hi2.y), d = at(r, hi.off, hi.y);
      if (!hi.tex) quad(mesh, a, b, c, d, k.set(hi.colour));
      if (!hi.row && !profs[i]![j + 1]?.row) continue;
      const from = aisle(i) ? AISLE : 0, to = aisle(i2) ? AISLE : 0, len = Math.hypot(d[0] - c[0], d[2] - c[2]);
      // Stairs: the face again in yellow, a finger's width in front.
      const lift = (p: P3, by: RingPt): P3 => [p[0] - by.nx * 0.015, p[1] + 0.015, p[2] - by.nz * 0.015];
      if (from) quad(mesh, lift(a, r), lift(toward(a, b, from), r), lift(toward(d, c, from), r), lift(d, r), k.set(STEP));
      if (to) quad(mesh, lift(toward(b, a, to), r2), lift(b, r2), lift(c, r2), lift(toward(c, d, to), r2), k.set(STEP));
      if (!hi.row) continue;
      if (hi.row === 'bench') {
        const plank = (off: number, y: number): [P3, P3] => {
          const s = at(r, hi.off - off, hi.y + y), e = at(r2, hi2.off - off, hi2.y + y);
          return [from ? toward(s, e, from) : s, to ? toward(e, s, to) : e];
        };
        const [f0, f1] = plank(0.56, 0.36), [t0, t1] = plank(0.56, 0.42), [b0, b1] = plank(0.26, 0.42);
        quad(mesh, f0, f1, t1, t0, k.set(BENCH)); quad(mesh, t0, t1, b1, b0, k);
      }
      let s = carry;
      for (; s < len; s += SEAT) {
        if (s < from + 0.25 && from || s > len - to - 0.25 && to) continue;
        const u = s / len, p = toward(at(r, hi.off - 0.42, hi.y), at(r2, hi2.off - 0.42, hi2.y), s);
        (hi.row === 'bench' ? benches : chairs).push({ x: p[0], y: p[1], z: p[2], yaw: Math.atan2(-(r.nx + (r2.nx - r.nx) * u), -(r.nz + (r2.nz - r.nz) * u)) });
      }
      carry = s - len;
    }
  });
  if (!closed) for (const i of [0, n - 1]) {
    const flat = profs[i]!.map((p) => new THREE.Vector2(p.off, p.y));
    for (const t of THREE.ShapeUtils.triangulateShape(flat, [])) {
      for (const v of t) mesh.pos.push(...at(ring[i]!, flat[v]!.x, flat[v]!.y));
      k.set('#26392f');
      for (let v = 0; v < 3; v++) mesh.col.push(k.r, k.g, k.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(mesh.col, 3));
  geometry.computeVertexNormals();
  return { geometry, benches, chairs };
}

/** The faces marked `tex`, for a texture that repeats every `metres` along the outline and reads from the field. */
export function band(ring: readonly RingPt[], profile: (r: RingPt) => Pt[], closed: boolean, tex: string, metres: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], profs = ring.map(profile), n = ring.length;
  profs[0]!.forEach((p, j) => {
    if (p.tex !== tex) return;
    let u = 0;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const i2 = (i + 1) % n, q = (m: number, jj: number) => at(ring[m]!, profs[m]![jj]!.off, profs[m]![jj]!.y);
      const a = q(i, j - 1), b = q(i2, j - 1), c = q(i2, j), d = q(i, j), u2 = u - Math.hypot(b[0] - a[0], b[2] - a[2]) / metres;
      const [lo, hi] = a[1] < d[1] ? [0, 1] : [1, 0];
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(u, lo, u2, lo, u2, hi, u, lo, u2, hi, u, hi);
      u = u2;
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
