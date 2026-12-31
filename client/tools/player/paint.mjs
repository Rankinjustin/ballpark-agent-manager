// Paints one picture for the whole player: every pixel knows its place on the 3D shape, so stripes, piping and hair follow the body.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { coachColours, colours, folded } from './football.mjs';
import { png, readPng, smooth, V } from './makehuman.mjs';
import { CUFF } from './shape.mjs';

// The picture, in pixels: the outfit left, the skin right, and small things where the skin picture isn't used.
export const WIDTH = 2048, HEIGHT = 1024;
const HALF = 1024;
export const BOX = { shoes: [4, 300, 430, 430], cap: [440, 300, 110, 440], brim: [556, 300, 76, 200], eyes: [556, 510, 76, 76],
  belt: [4, 740, 430, 14], sockL: [120, 770, 130, 120], sockR: [260, 770, 130, 120], buckle: [584, 612, 20, 18],
  helmet: [440, 300, 110, 440], lining: [556, 300, 24, 200], mask: [584, 300, 20, 200], strap: [608, 300, 24, 200] };

/** Gives every point its place in the picture (`at`); `uv` stays its place in the source picture. */
export function place(pieces) {
  for (const x of pieces) for (const p of x.pts) {
    const [u, v] = p.uv, box = BOX[x.name];
    if (x.name === 'jersey' || x.name === 'pants') p.at = [(u * HALF) / WIDTH, v];
    else if (box) {
      const [a, b] = x.name === 'cap' || x.name === 'helmet' ? [v, u] : x.name === 'brim' ? [(p.under ? 0.52 : 0) + v * 0.48, u] : x.name === 'buckle' ? [0.5, 0.5] : [u, v];
      p.at = [(HALF + box[0] + 1 + a * (box[2] - 2)) / WIDTH, 1 - (box[1] + 1 + (1 - b) * (box[3] - 2)) / HEIGHT];
    } else p.at = [(HALF + u * HALF) / WIDTH, v];
  }
}

/** `open`: how much sky each point sees, 0 to 1. */
function shade(pieces) {
  const pos = [], index = [];
  for (const x of pieces) { const b = pos.length / 3; for (const p of x.pts) pos.push(...p.p); for (const t of x.tris) index.push(...t.map((i) => i + b)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  const bvh = new MeshBVH(g), ray = new THREE.Ray(), RAYS = 40;
  const dirs = Array.from({ length: RAYS }, (_, i) => {
    const z = Math.sqrt(1 - (i + 0.5) / RAYS), r = Math.sqrt(1 - z * z), a = i * 2.39996;
    return [Math.cos(a) * r, Math.sin(a) * r, z];
  });
  for (const x of pieces) for (const p of x.pts) {
    const t = V.norm(V.cross(Math.abs(p.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], p.n)), b = V.cross(p.n, t);
    let open = 0;
    for (const d of dirs) {
      ray.direction.set(...[0, 1, 2].map((i) => t[i] * d[0] + b[i] * d[1] + p.n[i] * d[2]));
      ray.origin.set(...V.add(p.p, V.mul(p.n, 0.004)));
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
      open += hit && hit.distance < 0.3 ? (hit.distance / 0.3) * 0.6 : 1;
    }
    p.open = open / RAYS;
  }
}

const toLinear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const hex = (h) => [1, 3, 5].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255));
const linear = (c) => c.map((x) => toLinear(x / 255));
const byte = (x) => { const c = Math.min(1, Math.max(0, x)); return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)); };
const NAVY = hex('#13294d'), GOLD = hex('#f2b526'), CREAM = hex('#ece8dc'), DARK = hex('#16181d'), SOLE = hex('#c9c7c0'), UNDER_BRIM = hex('#2c3038');
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
};
/** 1 between a and b, with soft edges. */
const line = (x, a, b) => smooth(a - 0.001, a + 0.001, x + (a ? 0 : 1)) * smooth(b + 0.001, b - 0.001, x);
/** Threads: every pixel a little lighter or darker. */
const weave = (x, y) => 0.95 + 0.1 * hash(x, y);

let sources;
const load = () => (sources ??= { suit: readPng('male_casualsuit04_diffuse.png'), dark: readPng('male_casualsuit04_ao.png'),
  folds: readPng('male_casualsuit04_normal.png'), skin: readPng('young_lightskinned_male_diffuse.png'), shoe: readPng('shoes05_diffuse.png'),
  eye: readPng('brown_eye.png') });

/** The look's picture, and the picture of the folds in the cloth (the same for every look), as PNG. */
export function paint({ pieces, J, side }, look, football = false, coach = false) {
  shade(pieces);
  const S = load(), HAIR = hex(look.hair), eye = J['l-eye'], mouth = J.mouth, piece = (n) => pieces.find((x) => x.name === n);

  // The open edges of the jersey: collar and sleeves.
  const jersey = piece('jersey'), edges = new Map(), key = (p) => p.map((n) => Math.round(n * 2e4)).join();
  for (const t of jersey.tris) for (let i = 0; i < 3; i++) {
    const a = jersey.pts[t[i]].p, b = jersey.pts[t[(i + 1) % 3]].p, k = [key(a), key(b)].sort().join('|');
    edges.set(k, { a, b, n: (edges.get(k)?.n ?? 0) + 1 });
  }
  const open = [...edges.values()].filter((e) => e.n === 1);
  const collar = open.filter((e) => e.a[1] > 0.45 && Math.abs(e.a[0]) < 0.14), hems = open.filter((e) => Math.abs(e.a[0]) > 0.2 && e.a[1] > 0.1);
  const distance = (p, list) => list.reduce((m, { a, b }) => {
    const d = V.sub(b, a), t = Math.min(1, Math.max(0, V.dot(V.sub(p, a), d) / (V.dot(d, d) || 1)));
    return Math.min(m, V.len(V.sub(p, V.add(a, V.mul(d, t)))));
  }, 9);

  // Skin is painted as light and dark around 1; the page multiplies it with the player's skin tone.
  const cheeks = piece('head').pts.filter((p) => p.n[2] > 0.3 && p.p[1] < eye[1] && p.p[1] > 0.6).map((p) => linear(S.skin.at(...p.uv)));
  const mean = V.mul(cheeks.reduce(V.add), 1 / cheeks.length);
  const skin = (u, v) => linear(S.skin.at(u, v, 2)).map((c, i) => 0.62 * (c / mean[i]) ** 0.9);

  const COLOUR = {
    jersey(p, n, u, v, x, y) {
      let c = NAVY, k = weave(x, y);
      const hem = distance(p, hems);
      c = V.mix(c, GOLD, Math.max(line(distance(p, collar), 0, 0.013), line(hem, 0.008, 0.02)));
      if (n[2] > 0.2 && Math.abs(p[0]) < 0.03 && p[1] < 0.53) {
        const fold = Math.abs(p[0] - 0.013), button = Math.hypot(p[0], ((((p[1] - 0.09) / 0.088) % 1 + 1) % 1 - 0.5) * 0.088);
        if (fold < 0.0016) k *= 0.45; else if (fold < 0.0035) k *= 1.25;
        c = V.mix(c, CREAM, 0.85 * line(button, 0, 0.0062));
      }
      return V.mul(c, (k * S.dark.at(u, v, 2)[0]) / 235);
    },
    pants(p, n, u, v, x, y) {
      const side = n[0] * Math.sign(p[0]) > 0.75 ? line(Math.abs(p[2] - 0.02 - Math.max(0, -p[1]) * 0.02), 0, 0.007) : 0;
      const s = S.suit.at(u, v, 2), seam = s[0] > s[2] * 0.95 ? 0.86 : 1;
      return V.mul(V.mix(CREAM, NAVY, side), (seam * (0.97 + 0.06 * hash(x, y)) * S.dark.at(u, v, 2)[0]) / 240);
    },
    belt: (p) => V.mul(DARK, Math.abs(((Math.atan2(p[2] - 0.02, p[0]) * 57.3 + 382) % 45) - 22) < 2.6 ? 0.2 : 1.1),
    buckle: () => V.mul(GOLD, 0.8),
    sleeve: (p, n, u, v, x, y) => V.mul(NAVY, 0.8 * weave(x, y)),
    sock(p, n, u, v, x, y) {
      const down = CUFF - p[1], stripe = line(down, 0.055, 0.07) + line(down, 0.083, 0.098);
      return V.mul(V.mix(NAVY, GOLD, stripe), (0.88 + 0.12 * Math.sin(u * 2 * Math.PI * 60)) * weave(x, y));
    },
    shoes(p, n, u, v) {
      if (p[1] > -0.875 && u > 0.5) return V.mul(NAVY, 0.95); // the sock in the shoe
      const c = S.shoe.at(u, v), light = (c[0] + c[1] + c[2]) / 765;
      return p[1] < -0.952 ? V.mul(SOLE, 0.7 + 0.3 * light) : V.mul(DARK, 0.7 + 1.1 * light);
    },
    cap(p) {
      const a = Math.atan2(p[2] - 0.06, p[0]), r = Math.hypot(p[0], p[2] - 0.06);
      if (r < 0.009) return GOLD;
      const seam = Math.abs(((a / (Math.PI / 3) + 6.5) % 1) - 0.5) * (Math.PI / 3) * r;
      return V.mul(NAVY, seam < 0.0012 ? 0.48 : seam > 0.004 && seam < 0.0052 ? 1.3 : 0.95);
    },
    brim: (p, n, u, v) => V.mul(n[1] < -0.2 ? UNDER_BRIM : GOLD, Math.abs(((v * 7) % 1) - 0.5) < 0.05 ? 0.8 : 1),
    eyes: (p, n, u, v) => V.mul(linear(S.eye.at(u, v, 4)), 0.8),
    hand: (p, n, u, v) => skin(u, v),
    head(p, n, u, v) {
      const X = Math.abs(p[0]), [, y, z] = p, rough = (noise(X * 420, y * 420) - 0.5) * 0.012;
      // Short hair under the cap: behind the ears, down to the neck, with sideburns.
      const back = smooth(0.045, 0.02, z + rough) * smooth(0.592 - 0.02 * look.long, 0.635 - 0.03 * look.long, y + rough);
      const burns = z > 0.02 ? smooth(0.066, 0.06, z + rough) * smooth(eye[1] - 0.012 - 0.025 * look.long, eye[1] + 0.004 - 0.025 * look.long, y + rough) : 0;
      const top = smooth(eye[1] + 0.045, eye[1] + 0.055, y + rough) * smooth(0.12, 0.1, z);
      const ear = X > 0.0735 && z > 0 && z < 0.06 && y < eye[1] + 0.022 && y > eye[1] - 0.05;
      const thin = 1 - look.fade * smooth(eye[1] + 0.03, eye[1] - 0.04, y);
      const hair = ear ? 0 : Math.max(back, burns, top) * 0.93 * thin * (0.86 + 0.14 * noise(X * 900, y * 260 + z * 500));
      const bx = X - eye[0], by = y - (eye[1] + 0.0185 + 0.004 * smooth(-0.02, 0.012, bx) - 0.007 * smooth(0.012, 0.03, bx));
      const brow = n[2] > 0.25 && bx > -0.021 && bx < 0.027
        ? smooth(0.0052, 0.002, Math.abs(by) + 0.0018 * noise(X * 1500, y * 700)) * smooth(0.028, 0.012, bx) * 0.8 : 0;
      // Beard: chin, cheeks and upper lip, not the lips.
      const lips = smooth(0.03, 0.022, X) * smooth(0.011, 0.007, Math.abs(y - mouth[1])) * smooth(0.1, 0.12, z);
      const cheek = mouth[1] + 0.012 + 0.18 * Math.max(0, 0.1 - z);
      const beard = smooth(cheek + 0.006, cheek - 0.02, y + rough) * smooth(0.025, 0.06, z)
        * smooth(0.575, 0.6, y) * (1 - lips) * look.beard * (0.7 + 0.45 * noise(X * 1400, y * 1400));
      return V.mix(V.mix(skin(u, v), V.mul(HAIR, 1.3), Math.min(0.85, beard)), HAIR, Math.max(hair, brow));
    },
  };

  if (football) Object.assign(COLOUR, colours({ hex, line, weave, hash, skin, S, distance, collar, hems }), { ear: [0, eye[1] - 0.012, side[2] + 0.004] });
  if (coach) Object.assign(COLOUR, coachColours({ hex, line, weave, hash, S, distance, collar, hems, brow: Math.min(...piece('cap').pts.filter((p) => p.p[2] > 0.1).map((p) => p.p[1])) }));

  const colour = Buffer.alloc(WIDTH * HEIGHT * 3, 60), folds = Buffer.alloc(WIDTH * HEIGHT * 3), done = new Uint8Array(WIDTH * HEIGHT);
  for (let i = 0; i < folds.length; i += 3) folds.set([128, 128, 255], i);
  const set = (i, c, open3, fold) => {
    const k = 0.35 + 0.65 * Math.min(1, open3 * 1.08);
    colour.set([byte(c[0] * k), byte(c[1] * k), byte(c[2] * k)], i * 3);
    if (fold) folds.set(fold.map(Math.round), i * 3);
  };
  for (const x of pieces) {
    const f = COLOUR[x.name.replace(/[LR]$/, '')].bind(COLOUR), cloth = x.name === 'jersey' || x.name === 'pants';
    if (x.name === 'buckle') {
      const [bx, by, bw, bh] = BOX.buckle;
      for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) set((by + j) * WIDTH + HALF + bx + i, f(), 1);
      continue;
    }
    for (const t of x.tris) {
      const c = t.map((i) => x.pts[i]), [a, b, d] = c.map((p) => [p.at[0] * WIDTH, (1 - p.at[1]) * HEIGHT]);
      const area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-9) continue;
      const slack = -Math.max(0.15, 1.5 / Math.sqrt(Math.abs(area)));
      const from = [0, 1].map((k) => Math.max(0, Math.floor(Math.min(a[k], b[k], d[k])) - 1));
      const to = [WIDTH, HEIGHT].map((m, k) => Math.min(m - 1, Math.ceil(Math.max(a[k], b[k], d[k])) + 1));
      for (let y = from[1]; y <= to[1]; y++) for (let px = from[0]; px <= to[0]; px++) {
        const id = y * WIDTH + px, X = px + 0.5 - a[0], Y = y + 0.5 - a[1];
        const k1 = (X * (d[1] - a[1]) - (d[0] - a[0]) * Y) / area, k2 = ((b[0] - a[0]) * Y - X * (b[1] - a[1])) / area, k0 = 1 - k1 - k2;
        const least = Math.min(k0, k1, k2), inside = least >= -1e-6;
        // 2: inside a triangle. 1: just outside one, so that the edges have no gaps.
        if (done[id] === 2 || (!inside && (done[id] || least < slack))) continue;
        const mix = (g) => g(c[0]).map((_, i) => g(c[0])[i] * k0 + g(c[1])[i] * k1 + g(c[2])[i] * k2), [u, v] = mix((p) => p.uv);
        const p = mix((q) => q.p), deep = football && cloth ? folded(x.name, p) : 1;
        set(id, f(p, V.norm(mix((q) => q.n)), u, v, px, y), c[0].open * k0 + c[1].open * k1 + c[2].open * k2,
          cloth ? V.mix([128, 128, 255], S.folds.at(u, v, 4), deep) : undefined);
        done[id] = inside ? 2 : 1;
      }
    }
  }
  // Spread the edges, so that smaller versions of the picture don't pick up the background.
  for (let r = 0; r < 6; r++) {
    const was = done.slice();
    for (let y = 1; y < HEIGHT - 1; y++) for (let x = 1; x < WIDTH - 1; x++) {
      const i = y * WIDTH + x, n = was[i] ? 0 : [1, -1, WIDTH, -WIDTH].find((d) => was[i + d]);
      if (!n) continue;
      for (const m of [colour, folds]) m.copy(m, i * 3, (i + n) * 3, (i + n) * 3 + 3);
      done[i] = 1;
    }
  }
  return { colour: png(WIDTH, HEIGHT, colour), folds: png(WIDTH, HEIGHT, folds) };
}
