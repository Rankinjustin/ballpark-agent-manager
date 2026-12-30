// A fielder's glove from rounded shapes melted together, in the frame of the left forearm: fingers down, pocket to +z, thumb to +x.
import { V } from './makehuman.mjs';

const clamp = (x) => Math.min(1, Math.max(0, x));
const melt = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };
const cut = (a, b, k) => -melt(-a, b, k);
/** Distance to a rod from a to b that is r0 thick at a and r1 at b. */
const rod = (p, a, b, r0, r1) => {
  const d = V.sub(b, a), t = clamp(V.dot(V.sub(p, a), d) / V.dot(d, d));
  return V.len(V.sub(p, V.add(a, V.mul(d, t)))) - (r0 + (r1 - r0) * t);
};
const egg = (p, c, r) => (V.len(p.map((x, i) => (x - c[i]) / r[i])) - 1) * Math.min(...r);

/** Each finger: where it starts and ends (x, y). */
const FINGERS = [[-0.056, -0.32, -0.058, -0.438], [-0.025, -0.33, -0.024, -0.464], [0.007, -0.33, 0.011, -0.472], [0.039, -0.325, 0.045, -0.462]];
const WEB = { c: [0.093, -0.423, 0.04], half: [0.05, 0.057, 0.005], tilt: 0.2 };

function parts(p) {
  let fingers = 9;
  for (const [x0, y0, x1, y1] of FINGERS) {
    const mid = [(x0 + x1) / 2, (y0 + y1) / 2, -0.014];
    fingers = melt(fingers, melt(rod(p, [x0, y0, -0.006], mid, 0.0225, 0.0235), rod(p, mid, [x1, y1, 0.036], 0.0235, 0.021), 0.012), 0.02);
  }
  const knuckle = [0.112, -0.352, 0.026];
  const thumb = melt(rod(p, [0.052, -0.285, 0.006], knuckle, 0.029, 0.027), rod(p, knuckle, [0.14, -0.447, 0.05], 0.027, 0.021), 0.012);
  const palm = melt(egg(p, [-0.002, -0.3, 0], [0.08, 0.075, 0.031]), rod(p, [-0.05, -0.256, 0.018], [0.044, -0.252, 0.02], 0.029, 0.029), 0.018);
  const wrist = rod(p, [-0.022, -0.222, 0.01], [0.026, -0.222, 0.01], 0.037, 0.037);
  const [x, y, z] = V.sub(p, WEB.c), [hx, hy, hz] = WEB.half;
  const web = cut(cut(Math.abs(z - x * WEB.tilt) - hz, -(Math.abs(x) - hx), 0.004), -(Math.abs(y) - hy), 0.006);
  return { fingers, thumb, palm, wrist, web };
}

function surface(p) {
  const q = parts(p);
  let d = melt(melt(q.palm, q.wrist, 0.02), q.fingers, 0.014);
  d = melt(melt(d, q.thumb, 0.018), q.web, 0.006);
  d = cut(d, V.len(V.sub(p, [0.022, -0.36, 0.092])) - 0.074, 0.012); // the pocket
  return cut(d, rod(p, [0.003, -0.18, 0.01], [0.004, -0.24, 0.013], 0.031, 0.026), 0.004); // the arm goes in here
}

/** Lighter straps in the web, and a lace along the fingertips: flat bars, which make.mjs leaves as they are. */
export function laces() {
  const pts = [], tris = [], c = [0.5, 0.29, 0.13];
  /** A bar from a to b, `w` wide and `t` thick, lying flat against `n`. */
  const bar = (a, b, w, t, n) => {
    const d = V.norm(V.sub(b, a)), side = V.norm(V.cross(n, d)), up = V.cross(d, side);
    for (const [out, across, half, wide] of [[up, side, t / 2, w / 2], [V.mul(up, -1), V.mul(side, -1), t / 2, w / 2],
      [side, V.mul(up, -1), w / 2, t / 2], [V.mul(side, -1), up, w / 2, t / 2]]) {
      const i = pts.length, at = (e, k) => V.add(V.add(e, V.mul(out, half)), V.mul(across, k * wide));
      for (const p of [at(a, -1), at(a, 1), at(b, 1), at(b, -1)]) pts.push({ p, n: out, c });
      tris.push([i, i + 2, i + 1], [i, i + 3, i + 2]);
    }
  };
  const flat = V.norm([-WEB.tilt, 0, 1]), at = (x, y) => [WEB.c[0] + x, WEB.c[1] + y, WEB.c[2] + x * WEB.tilt];
  for (const y of [-0.05, -0.024, 0.002]) bar(at(-0.034, y), at(0.034, y), 0.011, 0.016, flat);
  for (const x of [-0.014, 0.008]) bar(at(x, -0.053), at(x, 0.03), 0.009, 0.019, flat);
  const tips = FINGERS.map(([, , x, y]) => [x, y + 0.004, 0.0575]);
  tips.slice(1).forEach((p, i) => bar(tips[i], p, 0.006, 0.004, [0, 0, 1]));
  return { pts, tris };
}

/** Points { p, n, c } and triangles, fine; make.mjs takes triangles out. */
export function glove() {
  const h = 0.004, o = [-0.12, -0.525, -0.05], n = [72, 88, 44];
  const id = (i, j, k) => (k * n[1] + j) * n[0] + i, val = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) val[id(i, j, k)] = surface([o[0] + i * h, o[1] + j * h, o[2] + k * h]);
  // Surface nets: a point in every cell the surface goes through, joined across every edge it crosses.
  const corner = (a) => [a & 1, (a >> 1) & 1, (a >> 2) & 1], sides = [];
  for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) sides.push([a, a | b]);
  const cell = new Map(), pts = [], tris = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((a) => { const [x, y, z] = corner(a); return val[id(i + x, j + y, k + z)]; });
    const cuts = sides.filter(([a, b]) => v[a] > 0 !== v[b] > 0).map(([a, b]) => V.mix(corner(a), corner(b), v[a] / (v[a] - v[b])));
    if (!cuts.length) continue;
    cell.set(id(i, j, k), pts.length);
    pts.push(V.mul(cuts.reduce(V.add), 1 / cuts.length).map((x, q) => o[q] + ([i, j, k][q] + x) * h));
  }
  const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) for (let a = 0; a < 3; a++) {
    const q = axes[a], s = axes[(a + 1) % 3], t = axes[(a + 2) % 3], outside = val[id(i, j, k)] > 0;
    if (outside === val[id(i + q[0], j + q[1], k + q[2])] > 0) continue;
    const at = (x, y) => cell.get(id(i - s[0] * x - t[0] * y, j - s[1] * x - t[1] * y, k - s[2] * x - t[2] * y));
    const c = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
    if (c.includes(undefined)) continue;
    tris.push(...(outside ? [[c[0], c[2], c[1]], [c[0], c[3], c[2]]] : [[c[0], c[1], c[2]], [c[0], c[2], c[3]]]));
  }
  const step = 0.0015;
  return { tris, pts: pts.map((p) => {
    const g = axes.map((a) => surface(V.add(p, V.mul(a, step))) - surface(V.sub(p, V.mul(a, step)))), normal = V.norm(g);
    const open = [0.006, 0.014, 0.028, 0.05].reduce((s, d) => s + clamp(surface(V.add(p, V.mul(normal, d))) / d) / 4, 0);
    const q = parts(p), web = q.web < 0.002 && q.web < q.fingers && q.web < q.thumb;
    const c = web ? [0.1, 0.042, 0.018] : p[1] > -0.232 ? [0.1, 0.045, 0.021] : [0.27, 0.108, 0.036];
    return { p, n: normal, c: V.mul(c, 0.2 + 0.8 * open) };
  }) };
}
