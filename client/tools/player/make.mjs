// Makes the players: shapes into out/player.bin, pictures into out/*.png; with `football` as the first word, the football players
// (out/football*), with `coach` the coaches' picture (out/coach.png, for the baseball body). Each look is painted by its own process.
import { fork } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js';
import { decals, LOOKS as FOOTBALL } from './football.mjs';
import { glove, laces } from './glove.mjs';
import { LOOKS as BASEBALL, V } from './makehuman.mjs';
import { BOX, HEIGHT, paint, place, WIDTH } from './paint.mjs';
import { BONES, shape } from './shape.mjs';

const OUT = new URL('./out/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const picked = {}, args = process.argv.slice(2), football = args[0] === 'football', NAME = football ? 'football' : 'player', LOOKS = football ? FOOTBALL : BASEBALL;
if (football) args.shift();
if (args[0] === 'coach') {
  shape(LOOKS[0], picked);
  const s = shape(LOOKS[2], picked);
  place(s.pieces);
  writeFileSync(new URL('coach.png', OUT), paint(s, LOOKS[2], false, true).colour);
  process.exit();
}
if (args[0]) {
  const i = Number(args[0]);
  if (i) shape(LOOKS[0], picked, football);
  const s = shape(LOOKS[i], picked, football);
  place(s.pieces);
  const { colour, folds } = paint(s, LOOKS[i], football);
  writeFileSync(new URL(`${NAME}-${i}.png`, OUT), colour);
  if (!i) writeFileSync(new URL(`${NAME}-folds.png`, OUT), folds);
  process.exit();
}
const painted = LOOKS.map((_, i) => new Promise((ok, no) => fork(fileURLToPath(import.meta.url), [...process.argv.slice(2), String(i)]).on('exit', (c) => (c ? no(new Error(`look ${i}`)) : ok()))));

/** Triangles of each piece close by, and of the whole figure far away. */
const NEAR = { head: 2600, handL: 700, handR: 700, shoes: 1000, sleeveL: 380, sleeveR: 380, cap: 460, belt: 160, eyes: 110, ...(football ? { sleeveL: 520, sleeveR: 520 } : {}) };
const FAR = { head: 200, handL: 50, handR: 50, shoes: 100, sleeveL: 80, sleeveR: 80, cap: 80, brim: 40, belt: 40, eyes: 0, buckle: 0, jersey: 260, pants: 260,
  sockL: 60, sockR: 60, back: 60, front: 60, helmet: 170, lining: 60, mask: 90, strap: 0, logoL: 24, logoR: 24, numberL: 20, numberR: 20 };

await MeshoptSimplifier.ready;
const fewer = (index, pts, goal, error, edges = []) => {
  if (goal === 0) return new Uint32Array();
  if (!goal || goal * 3 >= index.length) return index;
  return MeshoptSimplifier.simplify(index, new Float32Array(pts.flatMap((p) => p.p)), 3, goal * 3, error, edges)[0];
};

const looks = LOOKS.map((l) => { const s = shape(l, picked, football); place(s.pieces); return s; });
// Name, number and logo lie on the outfit: its triangles once more, with their place in the lettering picture.
const flat = (s) => ({ on: 'jersey', size: [0.36, 0.44], way: [0, 0, s], place: [s < 0 ? 0 : 0.5, 0, 0.5, 1], at: (p) => [s * p[0], p[1] - 0.3] });
const lettering = football ? decals(looks[0].J, looks[0].side) : { back: flat(-1), front: flat(1) };
for (const [name, { on, size: [w, h], way, place: [u, v, du, dv], at }] of Object.entries(lettering)) {
  const j = looks[0].pieces.find((x) => x.name === on), inside = (p) => { const [x, y] = at(p); return Math.abs(x) < w / 2 && Math.abs(y) < h / 2; };
  const tris = j.tris.filter((t) => t.every((i) => V.dot(j.pts[i].n, way) > 0.15) && t.some((i) => inside(j.pts[i].p)));
  const ids = [...new Set(tris.flat())], places = ids.map((i) => { const [x, y] = at(j.pts[i].p); return [u + (0.5 + x / w) * du, v + (0.5 + y / h) * dv]; });
  for (const l of looks) {
    const from = l.pieces.find((x) => x.name === on);
    l.pieces.push({ name, pts: ids.map((i, k) => ({ ...from.pts[i], at: places[k] })), tris: tris.map((t) => t.map((i) => ids.indexOf(i))) });
  }
}

// In the order in which the page can leave parts out: a hand that is in a glove, and the lettering, which has its own material.
const names = looks[0].pieces.map((x) => x.name), groups = [['handL'], names.filter((n) => !/^hand/.test(n) && !(n in lettering)), ['handR'], Object.keys(lettering)];
const order = groups.flat(), at = {}, chosen = [];
let count = 0;
const near = {}, far = {};
for (const n of order) {
  const x = looks[0].pieces.find((q) => q.name === n), all = fewer(new Uint32Array(x.tris.flat()), x.pts, NEAR[n], 0.05, /sleeve/.test(n) ? ['LockBorder'] : []);
  // Taking the far shape from the near one gets stuck where the picture has seams; football takes it from the full shape.
  const light = football && fewer(new Uint32Array(x.tris.flat()), x.pts, FAR[n], 0.5);
  const keep = [...new Set(light ? [...all, ...light] : all)], ids = new Map(keep.map((i, k) => [i, k]));
  near[n] = all.map((i) => ids.get(i));
  far[n] = light ? Array.from(light, (i) => ids.get(i)) : fewer(near[n], keep.map((i) => x.pts[i]), FAR[n], 0.5);
  at[n] = count;
  count += keep.length;
  chosen.push(...keep.map((i) => [n, i]));
}
const index = [], parts = {};
for (const [level, list] of [['near', near], ['far', far]]) parts[level] = groups.map((g) => {
  const start = index.length;
  for (const n of g) for (const i of list[n]) index.push(i + at[n]);
  return [start, index.length - start];
});

const points = looks.map((l) => { const by = Object.fromEntries(l.pieces.map((x) => [x.name, x])); return chosen.map(([n, i]) => by[n].pts[i]); });
const SPAN = 1.2; // metres; every point is closer than this to the hips
const int16 = (list) => Int16Array.from(list, (x) => Math.round(Math.max(-1, Math.min(1, x / SPAN)) * 32767));
const int8 = (list) => Int8Array.from(list, (x) => Math.round(x * 127));
const four = (p) => {
  const l = Object.entries(p.w).filter((e) => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = l.reduce((a, e) => a + e[1], 0);
  const b = l.map((e) => Math.round((e[1] / sum) * 255));
  b[0] += 255 - b.reduce((x, y) => x + y, 0);
  return [0, 1, 2, 3].map((i) => [l[i] ? BONES.indexOf(l[i][0]) : 0, b[i] ?? 0]);
};
const g = glove(), gNear = fewer(new Uint32Array(g.tris.flat()), g.pts, 1500, 0.02), gKeep = [...new Set(gNear)], gIds = new Map(gKeep.map((i, k) => [i, k]));
const gPts = gKeep.map((i) => g.pts[i]), leather = gNear.map((i) => gIds.get(i)), gFar = fewer(leather, gPts, 160, 0.5);
const lace = laces(), gIndex = [...leather, ...lace.tris.flat().map((i) => i + gPts.length)];
gPts.push(...lace.pts);

const hands = chosen.flatMap(([n], i) => (n.startsWith('hand') ? [i] : []));
const data = {
  index: Uint16Array.from(index), uv: Uint16Array.from(points[0].flatMap((p) => p.at), (x) => Math.round(Math.max(0, Math.min(1, x)) * 65535)),
  joint: Uint8Array.from(points[0].flatMap((p) => four(p).map((e) => e[0]))), weight: Uint8Array.from(points[0].flatMap((p) => four(p).map((e) => e[1]))),
  skin: Uint8Array.from(chosen, ([n]) => ((football ? /head|hand|sleeve/ : /head|hand/).test(n) ? 1 : 0)), hands: Uint16Array.from(hands),
  ...Object.fromEntries(points.flatMap((l, i) => [[`p${i}`, int16(l.flatMap((p) => p.p))], [`n${i}`, int8(l.flatMap((p) => p.n))],
    [`fp${i}`, int16(hands.flatMap((k) => l[k].fist))], [`fn${i}`, int8(hands.flatMap((k) => l[k].fistN))]])),
  gp: int16(gPts.flatMap((p) => p.p)), gn: int8(gPts.flatMap((p) => p.n)), gc: Uint8Array.from(gPts.flatMap((p) => p.c), (x) => Math.round(x * 255)),
  gi: Uint16Array.from([...gIndex, ...gFar]),
};
// One file: the length of the table of contents, the table (JSON), then the numbers.
let offset = 0;
const contents = {}, chunks = [];
for (const [k, a] of Object.entries(data)) {
  contents[k] = [a.constructor.name, offset, a.length];
  const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4;
  chunks.push(b, Buffer.alloc(pad));
  offset += b.length + pad;
}
const table = JSON.stringify({ span: SPAN, bones: BONES, parts, glove: { near: [0, gIndex.length], far: [gIndex.length, gFar.length] },
  looks: looks.map((l) => ({ bind: l.bind, grip: l.grip })), contents,
  // Where the shiny helmet is in the picture.
  ...(football ? { shiny: [(1024 + BOX.helmet[0]) / WIDTH, 1 - (BOX.helmet[1] + BOX.helmet[3]) / HEIGHT, BOX.helmet[2] / WIDTH, BOX.helmet[3] / HEIGHT] } : {}) });
const head = Buffer.from(table + ' '.repeat((4 - (Buffer.byteLength(table) % 4)) % 4)), size = Buffer.alloc(4);
size.writeUInt32LE(head.length);
writeFileSync(new URL(`${NAME}.bin`, OUT), Buffer.concat([size, head, ...chunks]));
const tris = (l) => parts[l].map((p) => p[1] / 3);
console.log(count, 'points; triangles near', tris('near').join(' + '), '| far', tris('far').join(' + '), '| glove', gIndex.length / 3, gFar.length / 3, '|', Math.round((offset + head.length) / 1024), 'KB');
await Promise.all(painted);
