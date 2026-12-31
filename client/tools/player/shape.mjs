// Dresses a body as a ballplayer and ties it to the drills' joints. Metres, with the hips at the origin and the feet at -0.97.
import { CUFF as SHORT, helmet, pads, tight, touch } from './football.mjs';
import { body, obj, smooth, text, V, WEIGHTS } from './makehuman.mjs';

export const BONES = ['hips', 'torso', 'thighL', 'thighR', 'kneeL', 'kneeR', 'shL', 'shR', 'elL', 'elR', 'footL', 'footR'];
/** Lengths of the drills' limbs (RIG in drillMotion.ts); `ankle` is how far down the shin the ankle is. */
const RIG = { hips: 0.97, thigh: 0.45, ankle: 0.44, foot: 0.07, upperArm: 0.27, hand: 0.33 };
const BELT = 0.045;
/** Where the pants end, below the knee. */
export const CUFF = -0.62;
/** The cap's lower edge, higher in front. */
const EDGE = (z) => 0.727 + (z - 0.05) * 0.1;

const DEG = Math.PI / 180;
/** How far each finger joint is bent, thumb first: a relaxed hand, and one around a bat. */
const RELAXED = [[6, 22, 28], [38, 52, 30], [44, 56, 32], [48, 58, 34], [50, 56, 34]];
const FIST = [[14, 38, 42], [66, 88, 48], [70, 90, 50], [74, 90, 50], [76, 88, 50]];

function bend(v, joints, weights, angles) {
  const J = joints(v);
  const out = v.slice();
  for (const S of ['L', 'R']) {
    const at = (n) => J[`${S.toLowerCase()}-${n}`];
    const n = V.norm(V.cross(V.sub(at('finger-3-1'), at('hand')), V.sub(at('finger-5-1'), at('finger-2-1'))));
    const inward = n[1] < 0 ? n : V.mul(n, -1); // the palms look down in the rest pose
    for (let f = 1; f <= 5; f++) {
      const axis = V.norm(V.cross(V.norm(V.sub(at(`finger-${f}-3`), at(`finger-${f}-1`))), inward));
      const pts = [1, 2, 3, 4].map((k) => at(`finger-${f}-${k}`) ?? at(`finger-${f}-3`));
      for (let k = 3; k >= 1; k--) {
        const w = new Map();
        for (let m = k; m <= 3; m++) for (const [i, x] of weights[`finger${f}-${m}.${S}`] ?? []) w.set(i, (w.get(i) ?? 0) + x);
        for (const [i, x] of w) out[i] = V.mix(out[i], V.spin(out[i], pts[k - 1], axis, angles[f - 1][k - 1] * DEG), Math.min(1, x));
        for (let m = k; m < 4; m++) pts[m] = V.spin(pts[m], pts[k - 1], axis, angles[f - 1][k - 1] * DEG);
      }
      J[`${S}${f}`] = pts;
    }
  }
  return { v: out, J };
}

/** Which of the drills' joints a MakeHuman bone moves with. */
function jointsOf(n) {
  const s = n.endsWith('.R') ? 'R' : 'L';
  if (/^(root|pelvis)/.test(n)) return { hips: 1 };
  if (n === 'spine05') return { hips: 0.7, torso: 0.3 };
  if (n === 'spine04') return { hips: 0.25, torso: 0.75 };
  if (/^clavicle/.test(n)) return { torso: 0.92, ['sh' + s]: 0.08 };
  if (/^shoulder01/.test(n)) return { torso: 0.6, ['sh' + s]: 0.4 };
  if (/^upperarm/.test(n)) return { ['sh' + s]: 1 };
  if (/^(lowerarm|wrist|metacarpal|finger)/.test(n)) return { ['el' + s]: 1 };
  if (/^upperleg01/.test(n)) return { hips: 0.12, ['thigh' + s]: 0.88 };
  if (/^upperleg/.test(n)) return { ['thigh' + s]: 1 };
  if (/^lowerleg/.test(n)) return { ['knee' + s]: 1 };
  if (/^(foot|toe)/.test(n)) return { ['foot' + s]: 1 };
  return { torso: 1 };
}
const blend = (list) => {
  const o = {};
  for (const [w, k] of list) for (const [b, x] of Object.entries(w)) o[b] = (o[b] ?? 0) + x * k;
  return o;
};

/**
 * All pieces as { name, pts: { p, w, uv, fist? }[], tris }. Which triangles a piece has is decided on the first look and handed on in
 * `picked`, so that every look has the same points.
 */
export function shape(look, picked, football = false) {
  const cuff = football ? SHORT : CUFF;
  const B = body(look), weights = WEIGHTS();
  const relaxed = bend(B.v, B.joints, weights, RELAXED), fist = bend(B.v, B.joints, weights, FIST);
  const isBody = B.faces.filter((f) => f.g === 'body');
  const onBody = new Set(isBody.flatMap((f) => f.c.map((c) => c[0])));
  const lowest = Math.min(...[...onBody].map((i) => B.v[i][1])), hip = relaxed.J['l-upper-leg'];
  const scale = RIG.hips / (hip[1] - lowest), origin = [0, hip[1], hip[2]];
  const metres = (p) => V.mul(V.sub(p, origin), scale);
  const raw = relaxed.v, P = raw.map(metres), F = fist.v.map(metres);
  const J = Object.fromEntries(Object.entries(relaxed.J).filter(([, p]) => p.length === 3).map(([k, p]) => [k, metres(p)]));

  const skinOf = football && touch(P, isBody), head = football && helmet(P, onBody, J, skinOf);

  const W = P.map(() => ({}));
  for (const [n, list] of Object.entries(weights)) {
    const to = jointsOf(n);
    for (const [i, x] of list) for (const [b, y] of Object.entries(to)) W[i][b] = (W[i][b] ?? 0) + x * y;
  }

  // The rest pose of each joint: -y along the limb, z the way it bends, y as long as the real limb is against the drills' limb.
  const frame = (o, end, toward, want) => {
    const y = V.mul(V.norm(V.sub(end, o)), -1), z = V.norm(V.sub(toward, V.mul(y, V.dot(toward, y))));
    return [...V.cross(y, z), 0, ...V.mul(y, V.len(V.sub(end, o)) / want), 0, ...z, 0, ...o, 1];
  };
  const same = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const bind = { hips: same, torso: same }, grip = {};
  for (const S of ['L', 'R']) {
    const at = (n) => J[`${S.toLowerCase()}-${n}`], knee = at('knee'), ankle = at('ankle'), elbow = at('elbow'), palm = at('hand-2');
    bind['thigh' + S] = frame(at('upper-leg'), knee, [0, 0, 1], RIG.thigh);
    bind['knee' + S] = frame(knee, ankle, [0, 0, 1], RIG.ankle);
    bind['foot' + S] = frame(ankle, [ankle[0], -RIG.hips, ankle[2]], [0, 0, 1], RIG.foot);
    const fore = V.norm(V.sub(palm, elbow)), up = V.norm(V.sub(elbow, at('shoulder')));
    const bends = V.sub(fore, V.mul(up, V.dot(fore, up)));
    bind['sh' + S] = frame(at('shoulder'), elbow, bends, RIG.upperArm);
    bind['el' + S] = frame(elbow, palm, bends, RIG.hand);
    // Where a handle goes through the fist, and toward the thumb: between the finger joints of the index and the little finger.
    const hole = (f) => metres(V.mul(fist.J[S + f].slice(0, 3).reduce(V.add), 1 / 3));
    grip[S] = { c: V.mix(hole(2), hole(5), 0.5), to: V.norm(V.sub(hole(2), hole(5))) };
  }

  const pieces = [];
  const add = (name, pts, tris, keep) => {
    const chosen = keep ? (picked[name] ??= tris.flatMap((t, i) => (keep(t.map((k) => pts[k])) ? [i] : []))).map((i) => tris[i]) : tris;
    const ids = new Map(), used = [];
    const T = chosen.map((t) => t.map((i) => {
      if (!ids.has(i)) { ids.set(i, used.length); used.push(pts[i]); }
      return ids.get(i);
    }));
    pieces.push({ name, pts: used, tris: T });
  };
  /** Points (one per point and texture point) and triangles of a mesh. */
  const mesh = (points, o, faces = o.faces) => {
    const ids = new Map(), pts = [], tris = [];
    for (const f of faces) {
      const c = f.c.map(([a, b]) => {
        const k = `${a}/${b}`;
        if (!ids.has(k)) { ids.set(k, pts.length); pts.push({ ...points[a], p: points[a].p.slice(), uv: o.vt[b] ?? [0, 0] }); }
        return ids.get(k);
      });
      for (let i = 2; i < c.length; i++) tris.push([c[0], c[i - 1], c[i]]);
    }
    return [pts, tris];
  };
  /** Clothes: every point hangs on three points of the body. */
  const clothes = (f) => {
    const size = [1, 1, 1], points = [];
    let on = false;
    for (const line of text(`${f}.mhclo`).split('\n').map((l) => l.trim())) {
      const p = line.split(/\s+/), n = p.map(Number);
      if (/^[xyz]_scale/.test(line)) { const a = 'xyz'.indexOf(line[0]); size[a] = Math.abs(raw[n[1]][a] - raw[n[2]][a]) / n[3]; }
      else if (p[0] === 'verts') on = true;
      else if (p[0] === 'delete_verts') on = false;
      else if (!on || !line || Number.isNaN(n[0])) continue;
      else if (n.length === 1) points.push({ p: metres(raw[n[0]]), w: W[n[0]] });
      else {
        const three = [0, 1, 2], c = three.map((a) => three.reduce((s, i) => s + raw[n[i]][a] * n[3 + i], n[6 + a] * size[a]));
        points.push({ p: metres(c), w: blend(three.map((i) => [W[n[i]], n[3 + i]])) });
      }
    }
    return { points, o: obj(`${f}.obj`) };
  };

  // ---- jersey and pants. The outfit is one mesh of two loose parts; the shirt is the one that goes higher.
  const suit = clothes('male_casualsuit04');
  const parent = suit.points.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (const f of suit.o.faces) for (const [a] of f.c) parent[root(a)] = root(f.c[0][0]);
  const shirtRoot = root(suit.points.reduce((best, x, i) => (x.p[1] > suit.points[best].p[1] ? i : best), 0));
  const isShirt = (f) => root(f.c[0][0]) === shirtRoot;

  // How far the pants are from the middle, by direction, at the belt.
  const N = 36, cz = 0.02, far = new Array(N).fill(0);
  suit.points.forEach((x, i) => {
    if (root(i) === shirtRoot || Math.abs(x.p[1] - BELT) > 0.05) return;
    const k = Math.round(((Math.atan2(x.p[2] - cz, x.p[0]) + Math.PI) / (2 * Math.PI)) * N) % N;
    far[k] = Math.max(far[k], Math.hypot(x.p[0], x.p[2] - cz));
  });
  for (let n = 0; n < N; n++) for (let i = 0; i < N; i++) if (!far[i]) far[i] = Math.max(far[(i + 1) % N], far[(i + N - 1) % N]);
  const ring = (a) => {
    const t = ((((a + Math.PI) / (2 * Math.PI)) % 1) + 1) % 1 * N, i = Math.floor(t), f = t - i;
    return far[i % N] * (1 - f) + far[(i + 1) % N] * f;
  };
  const waist = (a) => (ring(a - 0.35) + 2 * ring(a - 0.17) + 3 * ring(a) + 2 * ring(a + 0.17) + ring(a + 0.35)) / 9;

  // A shirt hangs from the shoulders instead of standing up on them.
  const slim = (pts) => {
    for (const x of pts) {
      const o = J[x.p[0] > 0 ? 'l-shoulder' : 'r-shoulder'], d = V.sub(x.p, o), s = Math.sign(x.p[0]);
      const up = Math.max(0, V.dot(V.norm(d), [s * Math.SQRT1_2, Math.SQRT1_2, 0]));
      x.p = V.add(o, V.mul(d, 1 - 0.2 * up * (1 - smooth(0.1, 0.2, V.len(d)))));
    }
  };
  {
    const [pts, tris] = mesh(suit.points, suit.o, suit.o.faces.filter(isShirt));
    for (const x of pts) {
      const y = x.p[1];
      if (y > 0.2) continue;
      // Tucked in: inside the pants below the belt, a little fold above it.
      const r = Math.hypot(x.p[0], x.p[2] - cz), a = Math.atan2(x.p[2] - cz, x.p[0]);
      const want = waist(a) + 0.012 * smooth(BELT - 0.01, BELT + 0.045, y) - 0.012 * (1 - smooth(BELT - 0.02, BELT + 0.02, y));
      const k = (r + (want - r) * (1 - smooth(BELT + 0.03, 0.2, y))) / r;
      x.p[0] *= k;
      x.p[2] = cz + (x.p[2] - cz) * k;
    }
    const beyond = football ? pads(pts, tris, J, skinOf) : slim(pts);
    add('jersey', pts, tris, (t) => t.some((x) => x.p[1] > BELT - 0.02) && !(football && t.every((x) => beyond.has(x))));
  }
  const shin = (s, y) => {
    const k = J[s > 0 ? 'l-knee' : 'r-knee'], a = J[s > 0 ? 'l-ankle' : 'r-ankle'], t = (y - k[1]) / (a[1] - k[1]);
    return [k[0] + (a[0] - k[0]) * t, k[2] + (a[2] - k[2]) * t - 0.012];
  };
  const legs = [...onBody].map((i) => P[i]).filter((p) => p[1] < cuff + 0.12);
  const calf = (s, y, c, q) => {
    const [ax, az] = shin(s, y);
    let r = 0, k = 0;
    for (const p of legs) {
      if (p[0] * s < 0) continue;
      const dx = p[0] - ax, dz = p[2] - az, l = Math.hypot(dx, dz);
      if (l > 0.12) continue;
      const w = Math.exp(-((p[1] - y) ** 2) / 0.0006) * Math.max(0, (dx * c + dz * q) / l) ** 14;
      r += l * w;
      k += w;
    }
    return r / k;
  };
  {
    const [pts, tris] = mesh(suit.points, suit.o, suit.o.faces.filter((f) => !isShirt(f)));
    const above = pts.map((x) => x.p[1] > cuff);
    const index = new Map(pts.map((x, i) => [x, i]));
    if (football) tight(pts, J, skinOf);
    for (const x of pts) {
      x.p[1] = Math.max(x.p[1], cuff);
      const y = x.p[1], s = Math.sign(x.p[0]);
      if (y > cuff + 0.13) continue;
      const [ax, az] = shin(s, y), dx = x.p[0] - ax, dz = x.p[2] - az, d = Math.hypot(dx, dz);
      const k = (d + (calf(s, y, dx / d, dz / d) + 0.014 - d) * (1 - smooth(cuff, cuff + 0.13, y))) / d;
      x.p[0] = ax + dx * k;
      x.p[2] = az + dz * k;
    }
    add('pants', pts, tris, (t) => t.some((x) => above[index.get(x)]));
  }
  {
    const pts = [], tris = [], n = 40, w = { hips: 0.6, torso: 0.4 };
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 * Math.PI - Math.PI / 2;
      for (const [y, d] of [[-0.024, 0.002], [-0.02, 0.008], [0.018, 0.008], [0.022, 0.002]]) {
        const r = waist(a) + d;
        pts.push({ p: [Math.cos(a) * r, BELT + y, cz + Math.sin(a) * r], w, uv: [i / n, 0.5 + y * 20] });
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = i * 4 + j, b = a + 4; tris.push([a, a + 1, b], [b, a + 1, b + 1]); }
    add('belt', pts, tris);
    const z = cz + waist(Math.PI / 2) + 0.012;
    if (!football) add('buckle', [[-0.026, -0.021], [0.026, -0.021], [0.026, 0.02], [-0.026, 0.02]].map(([x, y]) => ({ p: [x, BELT + y, z], w, uv: [0, 0] })),
      [[0, 1, 2], [0, 2, 3]]);
  }

  // ---- the body where it shows. `along`: 0 at the elbow, 1 at the wrist.
  const [bodyPts, bodyTris] = mesh(P.map((p, i) => ({ p, w: W[i], fist: F[i] })), B, isBody);
  const copy = () => bodyPts.map((x) => ({ ...x, p: x.p.slice() }));
  const share = (x, k) => (x.w[k + 'L'] ?? 0) + (x.w[k + 'R'] ?? 0);
  const along = (p) => {
    const s = p[0] > 0 ? 'l' : 'r', e = J[s + '-elbow'], d = V.sub(J[s + '-hand'], e);
    return V.dot(V.sub(p, e), d) / V.dot(d, d);
  };
  // The inside of the mouth is drawn apart from the face in the skin picture: left out.
  const face = ({ uv: [u, v] }) => v > 0.86 || (u > 0.6 && !(v < 0.165 && u > 0.86));
  add('head', copy(), bodyTris, (t) => t.every((x) => x.p[1] > 0.47 && Math.abs(x.p[0]) < 0.135 && share(x, 'sh') < 0.3 && face(x))
    && !t.every((x) => (football ? head.under(x.p) : x.p[1] - EDGE(x.p[2])) > 0.02));
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    const arm = copy();
    // The undershirt is a little wider than the arm.
    for (const x of arm) {
      if (x.p[0] * s < 0 || share(x, 'sh') + share(x, 'el') < 0.3) continue;
      const q = S.toLowerCase(), low = along(x.p) >= 0, a = J[q + (low ? '-elbow' : '-shoulder')], d = V.sub(J[q + (low ? '-hand' : '-elbow')], a);
      const c = V.add(a, V.mul(d, V.dot(V.sub(x.p, a), d) / V.dot(d, d))), r = V.sub(x.p, c);
      x.t = along(x.p);
      if (!football) x.p = V.add(c, V.mul(r, 1 + 0.003 / V.len(r)));
    }
    slim(arm.filter((x) => x.t !== undefined && x.t < 0));
    add('sleeve' + S, arm, bodyTris, (t) => t.every((x) => x.p[0] * s > 0 && share(x, 'sh') + share(x, 'el') > 0.45 && x.t < 0.93));
    add('hand' + S, copy(), bodyTris, (t) => t.every((x) => x.p[0] * s > 0 && share(x, 'el') > 0.9 && along(x.p) > 0.86));
    // Socks are rings around the leg, so that their stripes are straight.
    const pts = [], tris = [], A = 14, R = 9;
    for (let j = 0; j <= R; j++) {
      const y = cuff + 0.03 + (-0.9 - cuff - 0.03) * (j / R), [ax, az] = shin(s, y), low = smooth(-0.85, -0.9, y);
      for (let i = 0; i <= A; i++) {
        const a = (i / A) * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a), r = calf(s, y, c, q) + 0.005;
        pts.push({ p: [ax + c * r, y, az + q * r], w: { ['knee' + S]: 1 - low * 0.5, ['foot' + S]: low * 0.5 }, uv: [i / A, 1 - j / R] });
      }
    }
    for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + A + 1; tris.push([a, a + 1, b], [b, a + 1, b + 1]); }
    add('sock' + S, pts, tris);
  }
  for (const [name, f] of [['shoes', 'shoes05'], ['eyes', 'low-poly']]) { const c = clothes(f); add(name, ...mesh(c.points, c.o)); }

  // ---- helmet, or cap: a dome on the skull, and a curved brim
  if (football) for (const [name, [pts, tris]] of Object.entries(head.pieces)) add(name, pts, tris);
  else {
    const skull = [...onBody].map((i) => P[i]).filter((p) => p[1] > EDGE(p[2])), w = { torso: 1 };
    const back = Math.min(...skull.map((p) => p[2])), front = Math.max(...skull.map((p) => p[2])), top = Math.max(...skull.map((p) => p[1]));
    const mid = (back + front) / 2, rx = Math.max(...skull.map((p) => p[0])) + 0.009, rz = (front - back) / 2 + 0.009;
    let pts = [], tris = [];
    const n = 32, R = 10;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= R; j++) {
      const a = (i / n) * 2 * Math.PI, u = (j / R) * Math.PI / 2, k = Math.cos(u) ** 0.7, edge = EDGE(mid + Math.sin(a) * rz);
      const high = top + 0.014 + 0.008 * Math.max(0, Math.sin(a)) * Math.sin(2 * u) - edge;
      pts.push({ p: [Math.cos(a) * rx * k, edge + high * Math.sin(u), mid + Math.sin(a) * rz * k], w, uv: [i / n, j / R] });
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) { const a = i * (R + 1) + j, b = a + R + 1; tris.push([a, a + 1, b], [b, a + 1, b + 1]); }
    add('cap', pts, tris);
    pts = [];
    tris = [];
    const A = 16, Q = 3, row = Q + 1, under = (A + 1) * row;
    for (const side of [0, 1]) for (let i = 0; i <= A; i++) for (let j = 0; j <= Q; j++) {
      const t = (i / A) * 2 - 1, u = j / Q, a = Math.PI / 2 - t * 1.12, edge = mid + Math.sin(a) * rz;
      const x = Math.cos(a) * rx * (1 + 0.05 * u * (1 - t * t)), k = Math.max(0, 1 - Math.abs(t) ** 2.6) ** 0.6;
      pts.push({ p: [x, EDGE(edge) + 0.004 - (0.02 * u * u + 0.99 * x * x * u) * k - side * 0.0035, edge + 0.074 * k * u], w, uv: [i / A, u], under: side });
    }
    for (let i = 0; i < A; i++) for (let j = 0; j < Q; j++) {
      const a = i * row + j, b = a + row;
      tris.push([a, a + 1, b], [b, a + 1, b + 1], [under + a, under + b, under + a + 1], [under + b, under + b + 1, under + a + 1]);
    }
    for (let i = 0; i < A; i++) { const a = i * row + Q, b = a + row; tris.push([a, under + a, b], [b, under + a, under + b]); }
    add('brim', pts, tris);
  }

  // ---- normals, smooth across the seams of the pictures
  for (const x of pieces) {
    const key = (p) => p.map((n) => Math.round(n * 2e4)).join();
    for (const [from, to] of [['p', 'n'], ...(x.pts[0].fist && x.name.startsWith('hand') ? [['fist', 'fistN']] : [])]) {
      const sum = new Map();
      for (const t of x.tris) {
        const [a, b, c] = t.map((i) => x.pts[i][from]), n = V.cross(V.sub(b, a), V.sub(c, a));
        for (const p of [a, b, c]) sum.set(key(p), V.add(sum.get(key(p)) ?? [0, 0, 0], n));
      }
      for (const p of x.pts) p[to] = V.norm(sum.get(key(p[from])));
    }
    if (!/belt|cap|sock|brim|helmet|strap/.test(x.name)) continue;
    // The shapes made here: turn them right side out.
    const c = V.mul(x.pts.reduce((a, p) => V.add(a, p.p), [0, 0, 0]), 1 / x.pts.length);
    const out = x.pts.reduce((a, p) => a + (x.name === 'brim' ? p.n[1] * (p.under ? -1 : 1) : V.dot(p.n, [p.p[0] - c[0], 0, p.p[2] - c[2]])), 0);
    if (out < 0) { x.tris = x.tris.map(([a, b, d]) => [a, d, b]); for (const p of x.pts) p.n = V.mul(p.n, -1); }
  }
  return { pieces, bind, grip, J, side: head.side };
}
