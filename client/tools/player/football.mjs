// The football outfit: shoulder pads, tight pants, helmet with face mask and chin strap, and the colours. shape.mjs and paint.mjs ask for it.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { smooth, V } from './makehuman.mjs';

/** A quarterback or linebacker, a lean runner or receiver, and a lineman. See LOOKS in makehuman.mjs. */
export const LOOKS = [
  { face: [0.1, 0.2, 0.7], muscle: 0.8, weight: 0.1, hair: '#221913', beard: 0.12, fade: 0, long: 0 },
  { face: [1.3, -0.15, -0.15], muscle: 0.6, weight: -0.5, hair: '#75522f', beard: 0, fade: 0, long: 1 },
  { face: [0.1, 0.95, -0.05], muscle: 0.75, weight: 1.5, hair: '#1b1512', beard: 0.5, fade: 0.45, long: 0 },
];

/** Where the short sleeve ends: 0 at the shoulder, 1 at the elbow. */
const HEM = 0.55;
/** Where the pants end, just below the knee. */
export const CUFF = -0.55;
const key = (p) => p.map((n) => Math.round(n * 2e4)).join();

/** The nearest point of the body, and the first one in a direction. */
export function touch(P, faces) {
  const g = new THREE.BufferGeometry(), index = [];
  for (const { c } of faces) for (let i = 2; i < c.length; i++) index.push(c[0][0], c[i - 1][0], c[i][0]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flat(), 3));
  g.setIndex(index);
  const bvh = new MeshBVH(g), v = new THREE.Vector3(), ray = new THREE.Ray();
  return {
    nearest: (p) => bvh.closestPointToPoint(v.set(...p)).point.toArray(),
    along: (o, d) => { ray.origin.set(...o); ray.direction.set(...d); return bvh.raycastFirst(ray, THREE.DoubleSide)?.distance; },
  };
}

/** Neighbours and normals of the points, with points at the same place taken as one. */
function weld(pts, tris) {
  const ids = new Map(), of = pts.map((x) => { const k = key(x.p); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
  const near = Array.from({ length: ids.size }, () => new Set()), n = Array.from({ length: ids.size }, () => [0, 0, 0]);
  for (const t of tris) {
    const [a, b, c] = t.map((i) => pts[i].p), m = V.cross(V.sub(b, a), V.sub(c, a)), w = t.map((i) => of[i]);
    w.forEach((i, k) => { n[i] = V.add(n[i], m); near[i].add(w[(k + 1) % 3]).add(w[(k + 2) % 3]); });
  }
  return { of, near, n: n.map(V.norm) };
}

/** Makes a jersey over shoulder pads out of the shirt. Says which points were beyond the end of the short sleeve. */
export function pads(pts, tris, J, body) {
  const { of, near, n } = weld(pts, tris), size = near.length, at = new Array(size), pad = new Array(size).fill(0), beyond = new Array(size).fill(false);
  pts.forEach((x, i) => {
    const k = of[i];
    if (at[k]) return;
    const s = Math.sign(x.p[0]) || 1, q = s > 0 ? 'l' : 'r', sh = J[`${q}-shoulder`], d = V.sub(J[`${q}-elbow`], sh), y = x.p[1];
    const arm = (x.w.shL ?? 0) + (x.w.shR ?? 0) + (x.w.elL ?? 0) + (x.w.elR ?? 0), t = arm > 0.3 ? V.dot(V.sub(x.p, sh), d) / V.dot(d, d) : 0;
    let p = x.p;
    if (t > 0.2) {
      // The sleeve lies close to the arm at its end.
      const c = body.nearest(p), out = V.sub(p, c), l = V.len(out) || 1;
      p = V.mix(p, V.add(c, V.mul(out, Math.min(l, 0.012) / l)), smooth(0.2, HEM, t));
      if (t > HEM) { p = V.sub(p, V.mul(d, t - HEM)); beyond[k] = true; }
    }
    const neck = smooth(0.085, 0.13, Math.hypot(x.p[0], x.p[2] - J.neck[2])), high = smooth(0.17, 0.3, y);
    const cap = Math.exp(-(V.len(V.sub(x.p, V.add(sh, [-0.015 * s, 0.025, 0]))) ** 2) / 0.012);
    const sleeve = 1 - smooth(0.05, HEM, t);
    p = V.add(p, V.mul(n[k], (0.024 * high * (y > 0.45 ? neck : 1) + 0.036 * cap) * sleeve));
    p[1] += 0.02 * neck * smooth(0.4, 0.5, y) * sleeve;
    at[k] = p;
    pad[k] = high * neck * sleeve;
  });
  // Pads are smooth: iron out the folds of the shirt.
  for (let r = 0; r < 8; r++) {
    const was = at.slice();
    near.forEach((l, k) => { if (pad[k] > 0.05) at[k] = V.mix(was[k], V.mul([...l].map((i) => was[i]).reduce(V.add), 1 / l.size), 0.5 * pad[k]); });
  }
  pts.forEach((x, i) => {
    const k = of[i], stay = 0.55 * pad[k];
    x.p = at[k].slice();
    // They sit on the chest and give way only a little when the arm moves.
    x.w = Object.fromEntries(Object.entries({ torso: 0, ...x.w }).map(([b, w]) => [b, w * (1 - stay) + (b === 'torso' ? stay : 0)]));
  });
  return new Set(pts.filter((_, i) => beyond[of[i]]));
}

/** Pants as tight as football pants, with thigh and knee pads under them. */
export function tight(pts, J, body) {
  for (const x of pts) {
    const k = smooth(0.02, -0.07, x.p[1]);
    if (!k) continue;
    const s = x.p[0] > 0 ? 'l' : 'r', c = body.nearest(x.p), out = V.sub(x.p, c), l = V.len(out) || 1, hip = J[`${s}-upper-leg`], knee = J[`${s}-knee`];
    const pad = (o, w, h, high) => high * smooth(1.15, 0.75, Math.hypot((x.p[0] - o[0]) / w, (x.p[1] - o[1]) / h)) * smooth(0.1, 0.5, out[2] / l);
    const want = 0.008 + pad(V.mix(hip, knee, 0.52), 0.062, 0.095, 0.014) + pad(V.add(knee, [0, 0.01, 0]), 0.05, 0.06, 0.012);
    x.p = V.mix(x.p, V.add(c, V.mul(out, want / l)), k);
  }
}

const TAU = 2 * Math.PI;
/** A grid of points as triangles; `at(i, j)` gives a point. */
function grid(n, m, at, w) {
  const pts = [], tris = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) pts.push({ w, uv: [i / n, j / m], ...at(i, j) });
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; tris.push([a, a + 1, b], [b, a + 1, b + 1]); }
  return [pts, tris];
}

/** The helmet on this head. `under(p)`: how far a point is up under the shell. */
export function helmet(P, onBody, J, body) {
  const eye = J['l-eye'], mouth = J.mouth[1], w = { torso: 1 };
  const skull = [...onBody].map((i) => P[i]).filter((p) => p[1] > eye[1] + 0.04);
  const back = Math.min(...skull.map((p) => p[2])), front = Math.max(...skull.map((p) => p[2])), top = Math.max(...skull.map((p) => p[1]));
  const cz = (back + front) / 2 - 0.002, cy = eye[1] + 0.018, rx = Math.max(...skull.map((p) => p[0])) + 0.035, rz = (front - back) / 2 + 0.032, high = top + 0.029 - cy;
  const LOW = 0.16;
  /** A point of the shell: `a` from the front (0) round the side to the back (pi), `t` from the crown (0) past the widest place (1) down. */
  const shell = (a, t, inset = 0) => {
    const u = Math.min(1, t) * Math.PI / 2, down = Math.max(0, t - 1), k = Math.sin(u) ** 0.84 * (1 - 0.26 * down * down);
    return [Math.sin(a) * (rx - inset) * k, t < 1 ? cy + (high - inset) * Math.cos(u) ** 0.94 : cy - LOW * down, cz + Math.cos(a) * (rz - inset) * k];
  };
  const brow = (2 / Math.PI) * Math.acos((eye[1] + 0.045 - cy) / high), jaw = 1 + (cy - mouth + 0.03) / LOW;
  const edge = (a) => { const x = Math.abs(a); return brow + (jaw - brow) * smooth(0.7, 0.95, x) + 0.07 * smooth(0.85, 1.0, x) - 0.2 * smooth(1.05, 1.5, x) + 0.09 * smooth(1.7, 2.5, x); };
  // More points where the edge runs down beside the face.
  const half = [0, 0.16, 0.32, 0.48, 0.62, 0.7, 0.74, 0.78, 0.82, 0.86, 0.9, 0.95, 1.02, 1.15, 1.33, 1.52, 1.72, 1.93, 2.15, 2.38, 2.62, 2.88, Math.PI];
  const round = [...half.slice(1).reverse().map((a) => -a), ...half], n = round.length - 1, R = 11, uv = (a, v) => [(a + Math.PI) / TAU, v];
  const outer = grid(n, R, (i, j) => ({ p: shell(round[i], (edge(round[i]) * j) / R), uv: uv(round[i], 1 - j / R) }), w);
  // The rim turns in, and the padding behind it goes up into the shell.
  const inner = [[0, 0], [0.006, 0.012], [0.02, 0.01], [0.024, -0.12], [0.026, -0.4]];
  const lining = grid(n, inner.length - 1, (i, j) => ({ p: shell(round[i], edge(round[i]) + inner[j][1], inner[j][0]), uv: uv(round[i], j / 4) }), w);

  // Face mask: bars around the face, bent out in front of it.
  const bars = [], tris = [];
  const tube = (list, r = 0.0052) => {
    const S = 6, from = bars.length;
    list.forEach((p, i) => {
      const d = V.norm(V.sub(list[Math.min(i + 1, list.length - 1)], list[Math.max(0, i - 1)])), a = V.norm(V.cross(Math.abs(d[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0], d)), b = V.cross(d, a);
      for (let k = 0; k < S; k++) bars.push({ p: V.add(p, V.add(V.mul(a, Math.cos((k / S) * TAU) * r), V.mul(b, Math.sin((k / S) * TAU) * r))), w, uv: [0.5, 0.5] });
      if (i) for (let k = 0; k < S; k++) { const x = from + (i - 1) * S + k, y = from + (i - 1) * S + ((k + 1) % S); tris.push([x, y, x + S], [x + S, y, y + S]); }
    });
  };
  /** In front of the shell at angle `a`: `out` metres further than the shell is wide. */
  const guard = (a, y, out) => [Math.sin(a) * (rx + out), y, cz + Math.cos(a) * (rz + out)];
  const bar = (wide, y, out, ends, steps) => tube(Array.from({ length: steps + 1 }, (_, i) => {
    const t = (i / steps) * 2 - 1, k = Math.cos((t * Math.PI) / 2) ** 0.75;
    return guard(t * wide, y + (ends - y) * (1 - k), 0.003 + out * k);
  }));
  const B = eye[1] - 0.042, C = mouth - 0.004, D = mouth - 0.043;
  bar(0.74, eye[1] + 0.046, 0.022, eye[1] + 0.032, 12);
  bar(1.02, B, 0.056, eye[1] - 0.03, 16);
  bar(1.02, C, 0.062, mouth + 0.01, 16);
  bar(0.62, D, 0.058, C, 10);
  const on = (a, wide, out) => 0.003 + out * Math.cos(((a / wide) * Math.PI) / 2) ** 0.75;
  for (const s of [-1, 1]) {
    tube([0, 0.5, 1].map((t) => guard(s * 0.2, B + (D - B) * t, on(0.2, 1.02, 0.056) + 0.004 * t)));
    tube([0, 0.33, 0.66, 1].map((t) => guard(s * (0.72 + 0.03 * t), eye[1] + 0.034 + (C + 0.006 - eye[1] - 0.034) * t, on(0.72, 1.02, 0.056) * Math.min(1, 0.25 + 1.6 * t))));
  }

  // Chin strap: a cup on the chin and a band to each side of the shell.
  const chin = mouth - 0.05, face = (a, y) => { const o = [Math.sin(a) * 0.3, y, cz + Math.cos(a) * 0.3], d = body.along(o, [-Math.sin(a), 0, -Math.cos(a)]); return d === undefined ? 0.06 : 0.3 - d; };
  const strap = grid(26, 3, (i, j) => {
    const a = ((i / 26) * 2 - 1) * 1.12, x = Math.abs(a), y = chin + 0.034 * smooth(0.35, 1.1, x) + (j / 3 - 0.5) * (0.013 + 0.021 * smooth(0.46, 0.3, x));
    const r = Math.max(face(a, y), face(a, y + 0.012)) + 0.005 + 0.004 * smooth(0.5, 0.2, x) + 0.012 * smooth(0.8, 1.1, x);
    return { p: [Math.sin(a) * r, y, cz + Math.cos(a) * r] };
  }, w);
  return {
    pieces: { helmet: outer, lining, mask: [bars, tris], strap },
    under: (p) => p[1] - shell(Math.atan2(p[0], p[2] - cz), edge(Math.atan2(p[0], p[2] - cz)))[1],
    side: [0, cy + 0.022, cz - 0.012],
  };
}

// Pictures that lie on the outfit: numbers on front, back and shoulders, and the logo on the helmet. Each has its own place in the lettering
// picture, which football/paint.ts draws. `u` and `v` are 0 to 1 across that place; `size` is how many metres it covers.
export function decals(J, side) {
  const flat = (s) => ({ on: 'jersey', size: [0.36, 0.44], way: [0, 0, s], place: s < 0 ? [0, 0.375, 0.5, 0.625] : [0.5, 0.375, 0.5, 0.625], at: (p) => [s * p[0], p[1] - 0.3] });
  const list = { back: flat(-1), front: flat(1) };
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    const o = J[`${S.toLowerCase()}-shoulder`], up = V.norm([-s * 0.8, 0.6, 0]);
    list[`logo${S}`] = { on: 'helmet', size: [0.2, 0.15], way: [s, 0, 0], place: [0, 0, 0.5, 0.375], at: (p) => [-s * (p[2] - side[2]), p[1] - side[1]] };
    list[`number${S}`] = { on: 'jersey', size: [0.2, 0.15], way: [s * 0.6, 0.8, 0], place: [0.5, 0, 0.5, 0.375], at: (p) => [-s * (p[2] - o[2]), V.dot(V.sub(p, V.add(o, [-s * 0.005, 0.07, 0])), up)] };
  }
  return list;
}

/** How deep the folds in the cloth are here: none on the pads, few in tight pants. */
export const folded = (name, p) => (name === 'pants' ? 0.42 : 1 - 0.95 * smooth(0.12, 0.25, p[1]));

/** The colours; the helpers are paint.mjs's own. */
export function colours({ hex, line, weave, hash, skin, S, distance, collar, hems }) {
  const GREEN = hex('#1d3a30'), GOLD = hex('#f7a90b'), WHITE = hex('#eceae2'), DARK = hex('#14201b'), SOLE = hex('#22302a');
  return {
    jersey(p, n, u, v, x, y) {
      const hem = distance(p, hems), neck = distance(p, collar);
      let c = V.mix(GREEN, GOLD, Math.max(line(hem, 0.012, 0.03), line(hem, 0.046, 0.064), line(neck, 0, 0.01), line(neck, 0.018, 0.028)));
      c = V.mix(c, WHITE, Math.max(line(hem, 0.0325, 0.0435), line(neck, 0.0105, 0.0175)));
      // The mesh of a jersey: fine holes in rows.
      // No creases on the pads.
      const dark = Math.max(200, S.dark.at(u, v, 2)[0]) / 240;
      return V.mul(c, weave(x, y) * ((x + y) % 2 ? 1 : 0.93) * (dark + (1 - dark) * smooth(0.12, 0.25, p[1])));
    },
    pants(p, n, u, v, x, y) {
      const back = Math.abs(p[2] - 0.012 - Math.max(0, -p[1]) * 0.02), side = n[0] * Math.sign(p[0]) > 0.6 ? 1 : 0;
      let c = V.mix(GOLD, GREEN, side * line(back, 0, 0.024));
      c = V.mix(c, WHITE, side * line(back, 0, 0.0095));
      return V.mul(c, ((0.97 + 0.06 * hash(x, y)) * Math.max(190, S.dark.at(u, v, 2)[0])) / 240);
    },
    belt: () => V.mul(GOLD, 0.82),
    sleeve: (p, n, u, v) => skin(u, v),
    sock: (p, n, u, v, x, y) => V.mul(GREEN, (0.9 + 0.1 * Math.sin(u * TAU * 60)) * weave(x, y)),
    shoes(p, n, u, v) {
      if (p[1] > -0.875 && u > 0.5) return V.mul(GREEN, 0.95);
      const c = S.shoe.at(u, v), light = (c[0] + c[1] + c[2]) / 765;
      return p[1] < -0.952 ? V.mul(SOLE, 0.7 + 0.3 * light) : V.mul(WHITE, 0.55 + 0.5 * light);
    },
    helmet(p, n) {
      const x = Math.abs(p[0]);
      let c = V.mix(GOLD, GREEN, line(x, 0, 0.0235));
      c = V.mix(c, WHITE, line(x, 0, 0.0105));
      // The hole at the ear.
      return Math.abs(n[0]) > 0.7 ? V.mix(c, DARK, line(Math.hypot(p[1] - this.ear[1], p[2] - this.ear[2]), 0, 0.0125)) : c;
    },
    lining: () => DARK,
    mask: () => V.mul(GREEN, 1.5),
    strap: () => WHITE,
  };
}

/** The coaches: the ballplayer's body with cap, in a green jacket and dark pants. */
export function coachColours({ hex, line, weave, hash, S, distance, collar, hems, brow }) {
  const GREEN = hex('#1b3a2f'), GOLD = hex('#f7a90b'), WHITE = hex('#eceae2'), DARK = hex('#23262a'), SOLE = hex('#5b5f63');
  const dark = (u, v) => S.dark.at(u, v, 2)[0] / 235;
  return {
    jersey(p, n, u, v, x, y) {
      const neck = distance(p, collar), zip = n[2] > 0.2 && p[1] < 0.55 ? line(Math.abs(p[0]), 0, 0.0035) : 0;
      let c = V.mix(GREEN, WHITE, Math.max(line(neck, 0.012, 0.018), zip * 0.7));
      // A gold stripe over the shoulders and down the side of the sleeve.
      c = V.mix(c, GOLD, p[1] > 0.3 && n[1] > 0.1 && Math.abs(p[0]) > 0.1 ? line(Math.abs(p[2] + 0.004), 0, 0.008) : 0);
      return V.mul(c, weave(x, y) * dark(u, v) * (distance(p, hems) < 0.004 ? 0.8 : 1));
    },
    pants: (p, n, u, v, x, y) => V.mul(DARK, (0.95 + 0.1 * hash(x, y)) * dark(u, v)),
    belt: () => V.mul(GREEN, 0.75),
    buckle: () => V.mul(GREEN, 0.75),
    sleeve: (p, n, u, v, x, y) => V.mul(GREEN, 0.95 * weave(x, y)),
    sock: (p, n, u, v, x, y) => V.mul(DARK, 0.95 + 0.1 * hash(x, y)),
    shoes(p, n, u, v) {
      if (p[1] > -0.875 && u > 0.5) return DARK;
      const c = S.shoe.at(u, v), light = (c[0] + c[1] + c[2]) / 765;
      return p[1] < -0.952 ? V.mul(SOLE, 0.7 + 0.3 * light) : V.mul(WHITE, 0.55 + 0.5 * light);
    },
    cap(p) {
      const a = Math.atan2(p[2] - 0.06, p[0]), r = Math.hypot(p[0], p[2] - 0.06), seam = Math.abs(((a / (Math.PI / 3) + 6.5) % 1) - 0.5) * (Math.PI / 3) * r;
      // The logo, simplified: a white oval with a green ring open to the right.
      const x = p[0] / 0.03, y = (p[1] - brow - 0.036) / 0.02, o = Math.hypot(x, y), front = p[2] > 0.1;
      if (front && o < 1) return o > 0.9 || (o < 0.72 && !(x > -0.05 && Math.abs(y + 0.12) < 0.2)) || (x > 0.2 && y > 0.08 && y < 0.4) ? (o > 0.9 ? GOLD : WHITE) : V.mul(GREEN, 0.9);
      return V.mul(r < 0.009 ? GOLD : GREEN, seam < 0.0012 ? 0.5 : 0.95);
    },
    brim: (p, n, u, v) => V.mul(n[1] < -0.2 ? DARK : GREEN, Math.abs(((v * 7) % 1) - 0.5) < 0.05 ? 0.75 : 0.95),
  };
}
