// Reads MakeHuman's data files and mixes a body. Own reader: none of MakeHuman's program code is used.
import { readFileSync } from 'node:fs';
import { inflateSync, deflateSync, crc32 } from 'node:zlib';

const file = (f) => new URL(`./source/${f}`, import.meta.url);
export const text = (f) => readFileSync(file(f), 'utf8');

export const V = {
  add: (a, b) => a.map((x, i) => x + b[i]),
  sub: (a, b) => a.map((x, i) => x - b[i]),
  mul: (a, k) => a.map((x) => x * k),
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(...a),
  norm: (a) => V.mul(a, 1 / (Math.hypot(...a) || 1)),
  mix: (a, b, t) => a.map((x, i) => x + (b[i] - x) * t),
  /** `p` turned around the axis `ax` through `o`. */
  spin(p, o, ax, angle) {
    const d = V.sub(p, o), c = Math.cos(angle), s = Math.sin(angle), k = V.dot(ax, d) * (1 - c), x = V.cross(ax, d);
    return [0, 1, 2].map((i) => o[i] + d[i] * c + x[i] * s + ax[i] * k);
  },
};
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Points, texture points and faces ({ g: group, c: [point, texture point][] }) of an OBJ file. */
export function obj(f) {
  const v = [], vt = [], faces = [];
  let g = '';
  for (const line of text(f).split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') v.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'vt') vt.push(p.slice(1, 3).map(Number));
    else if (p[0] === 'g') g = p[1];
    else if (p[0] === 'f') faces.push({ g, c: p.slice(1).map((c) => { const [a, b] = c.split('/'); return [a - 1, b ? b - 1 : -1]; }) });
  }
  return { v, vt, faces };
}

/** Mixes. `face`: how much of each of MakeHuman's three faces; `muscle` and `weight`: from average to most
 * (weight also to least); above 1 is more than MakeHuman's own most. */
export const LOOKS = [
  { face: [0.1, 0.2, 0.7], muscle: 0.35, weight: 0, hair: '#221913', beard: 0.12, fade: 0, long: 0 },
  { face: [1.3, -0.15, -0.15], muscle: 0, weight: -1.5, hair: '#75522f', beard: 0, fade: 0, long: 1 },
  { face: [0.1, 0.95, -0.05], muscle: 0.4, weight: 1.2, hair: '#1b1512', beard: 0.5, fade: 0.45, long: 0 },
];

export const WEIGHTS = () => JSON.parse(text('default_weights.mhw')).weights;

/** The body in MakeHuman's own units, and the middle of each joint. */
export function body(look) {
  const b = obj('base.obj');
  const morph = (f, k) => {
    if (!k) return;
    for (const line of text(`${f}.target`).split('\n')) {
      if (!line || line[0] === '#') continue;
      const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
      if (b.v[i]) b.v[i] = V.add(b.v[i], [x * k, y * k, z * k]);
    }
  };
  ['caucasian', 'african', 'asian'].forEach((r, i) => morph(`${r}-male-young`, look.face[i]));
  const m = look.muscle, w = Math.max(0, look.weight), thin = Math.max(0, -look.weight), u = 'universal-male-young-';
  morph(`${u}averagemuscle-averageweight`, (1 - m) * Math.max(0, 1 - w - thin));
  morph(`${u}averagemuscle-maxweight`, (1 - m) * w);
  morph(`${u}averagemuscle-minweight`, (1 - m) * thin);
  morph(`${u}maxmuscle-averageweight`, m * Math.max(0, 1 - w));
  morph(`${u}maxmuscle-maxweight`, m * w);
  morph('male-young-averagemuscle-averageweight-idealproportions', 0.6);
  morph('male-young-averagemuscle-averageweight-maxheight', 0.35);
  const sets = {};
  for (const f of b.faces) if (f.g.startsWith('joint-')) for (const [i] of f.c) (sets[f.g.slice(6)] ??= new Set()).add(i);
  const joints = (v) => Object.fromEntries(Object.entries(sets).map(([k, s]) =>
    [k, V.mul([...s].reduce((a, i) => V.add(a, v[i]), [0, 0, 0]), 1 / s.size)]));
  return { ...b, joints };
}

export function readPng(f) {
  const b = readFileSync(file(f)), w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = b[25] === 6 ? 4 : 3, parts = [];
  if (b[24] !== 8 || b[28]) throw new Error(`unknown kind of PNG: ${f}`);
  for (let p = 8; p < b.length;) {
    const l = b.readUInt32BE(p);
    if (b.toString('latin1', p + 4, p + 8) === 'IDAT') parts.push(b.subarray(p + 8, p + 8 + l));
    p += 12 + l;
  }
  const r = inflateSync(Buffer.concat(parts)), W = w * n, d = Buffer.alloc(W * h);
  for (let y = 0; y < h; y++) {
    const how = r[y * (W + 1)], o = y * (W + 1) + 1;
    for (let x = 0; x < W; x++) {
      const a = x >= n ? d[y * W + x - n] : 0, u = y ? d[(y - 1) * W + x] : 0, c = x >= n && y ? d[(y - 1) * W + x - n] : 0;
      let v = r[o + x];
      if (how === 1) v += a;
      else if (how === 2) v += u;
      else if (how === 3) v += (a + u) >> 1;
      else if (how === 4) {
        const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      }
      d[y * W + x] = v;
    }
  }
  /** The colour at (u, v), averaged over `box` pixels each way. */
  const at = (u, v, box = 1) => {
    const x0 = Math.floor((((u % 1) + 1) % 1) * w), y0 = Math.floor((1 - (((v % 1) + 1) % 1)) * h), o = [0, 0, 0];
    for (let j = 0; j < box; j++) for (let i = 0; i < box; i++) {
      const q = (Math.min(h - 1, y0 + j) * w + Math.min(w - 1, x0 + i)) * n;
      for (let k = 0; k < 3; k++) o[k] += d[q + k] / (box * box);
    }
    return o;
  };
  return { at };
}

export function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const chunk = (type, d) => {
    const o = Buffer.alloc(12 + d.length);
    o.writeUInt32BE(d.length);
    o.write(type, 4, 'latin1');
    d.copy(o, 8);
    o.writeUInt32BE(crc32(o.subarray(4, 8 + d.length)) >>> 0, 8 + d.length);
    return o;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 3 })),
    chunk('IEND', Buffer.alloc(0))]);
}
