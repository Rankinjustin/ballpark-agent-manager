// The players' body: one smooth skin over the drills' joints, with the uniform painted on it. client/tools/player makes the files.
import * as THREE from 'three';
import { invalidate } from '@react-three/fiber';
import { SKIN_TONES } from './figureParts';
import type { Bones } from './Rig';
import { isFootball } from './sport';

/** The files of one sport's players. */
export const bodyFiles = (sport: 'player' | 'football') => [`${sport}.bin`, `${sport}-0.jpg`, `${sport}-1.jpg`, `${sport}-2.jpg`, `${sport}-folds.jpg`];
const SPORT_FILES = isFootball ? 'football' : 'player';
export const LOOKS = 3;
/** Football's coaches are the ballplayer with this look in other clothes. */
export const COACH = { look: 2, picture: 'coach.jpg' };

type Range = [start: number, count: number];
/** Left hand, body, right hand, lettering: in this order in the list of triangles. */
type Parts = [Range, Range, Range, Range];
type Numbers = Int16Array | Int8Array | Uint8Array | Uint16Array;
const ARRAYS = { Int16Array, Int8Array, Uint8Array, Uint16Array };

export interface BodyFile {
  span: number; bones: (keyof Bones)[]; parts: { near: Parts; far: Parts }; glove: { near: Range; far: Range };
  looks: { bind: Record<string, number[]>; grip: Record<'L' | 'R', { c: number[]; to: number[] }> }[];
  /** Where something shiny, the helmet, is in the picture: x, y, width and height, 0 to 1. */
  shiny?: [number, number, number, number];
  get(name: string): Numbers;
  /** Points in metres. */
  metres(name: string): Float32Array;
}

/** player.bin: the length of the table of contents, the table as JSON, then the numbers. */
export function readBody(file: ArrayBuffer): BodyFile {
  const size = new DataView(file).getUint32(0, true);
  const table = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as
    BodyFile & { contents: Record<string, [keyof typeof ARRAYS, number, number]> };
  const get = (name: string): Numbers => {
    const [type, at, length] = table.contents[name]!;
    return new ARRAYS[type](file, 4 + size + at, length);
  };
  return { ...table, get, metres: (name) => Float32Array.from(get(name), (x) => (x / 32767) * table.span) };
}

/** Where a handle goes through the closed hand, and which way it points at the thumb; in the forearm's frame. */
export interface Hold { c: THREE.Vector3; to: THREE.Vector3 }

interface Look {
  inverses: THREE.Matrix4[]; hold: { L: Hold; R: Hold }; open: THREE.BufferAttribute[]; fist: THREE.BufferAttribute[];
  material: THREE.MeshStandardMaterial;
}
interface Body {
  file: BodyFile; looks: Look[]; shared: Record<string, THREE.BufferAttribute>; tones: THREE.BufferAttribute[];
  gloves: Record<'L' | 'R', { near: THREE.BufferGeometry; far: THREE.BufferGeometry }>; leather: THREE.Material;
  geometries: Map<string, THREE.BufferGeometry>;
}

/** Hands over a plain pixel at once and the picture when it is there. When it can't be loaded, the plain colour stays. */
function picture(name: string, plain: [number, number, number], colour: boolean, use: (t: THREE.Texture) => void) {
  const pixel = new THREE.DataTexture(new Uint8Array([...plain, 255]), 1, 1);
  pixel.needsUpdate = true;
  use(pixel);
  new THREE.TextureLoader().load(`/look/${name}`, (t) => {
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    use(t);
    invalidate();
  });
}

const loading: { player?: Promise<Body>; coach?: Promise<Body> } = {};
export function loadBody(who: 'player' | 'coach' = 'player'): Promise<Body> {
  const files = who === 'coach' ? 'player' : SPORT_FILES;
  return (loading[who] ??= fetch(`/look/${files}.bin`).then((r) => {
    if (!r.ok) throw new Error(`${files}.bin: ${r.status}`);
    return r.arrayBuffer();
  }).then((b) => build(b, files, who === 'coach')));
}

/** How rough each part of the picture is: cloth and skin, and a polished helmet. */
function roughness([x, y, w, h]: [number, number, number, number]): THREE.Texture {
  const [W, H] = [128, 64], data = new Uint8Array(W * H * 4).fill(255);
  for (let j = Math.floor(y * H); j < (y + h) * H; j++) for (let i = Math.floor(x * W); i < (x + w) * W; i++) data[(j * W + i) * 4 + 1] = 70;
  const t = new THREE.DataTexture(data, W, H);
  t.needsUpdate = true;
  return t;
}

function build(buffer: ArrayBuffer, files: string, coach: boolean): Body {
  const file = readBody(buffer), whole = (name: string, n: number) => new THREE.BufferAttribute(file.get(name), n, true);
  const hands = file.get('hands'), skin = file.get('skin');
  const looks = file.looks.map((l, i): Look => {
    const inverses = file.bones.map((b) => new THREE.Matrix4().fromArray(l.bind[b]!).invert());
    const hold = (S: 'L' | 'R'): Hold => {
      const m = inverses[file.bones.indexOf(`el${S}`)]!;
      return { c: new THREE.Vector3(...l.grip[S].c).applyMatrix4(m), to: new THREE.Vector3(...l.grip[S].to).transformDirection(m) };
    };
    const p = file.metres(`p${i}`), n = file.get(`n${i}`), closed = p.slice(), closedN = n.slice();
    const fp = file.metres(`fp${i}`), fn = file.get(`fn${i}`);
    hands.forEach((at, k) => { for (let a = 0; a < 3; a++) { closed[at * 3 + a] = fp[k * 3 + a]!; closedN[at * 3 + a] = fn[k * 3 + a]!; } });
    const pair = (q: Float32Array, m: Numbers) => [new THREE.BufferAttribute(q, 3), new THREE.BufferAttribute(m, 3, true)];
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
    if (!coach || i === COACH.look) picture(coach ? COACH.picture : `${files}-${i}.jpg`, [4, 8, 24], true, (t) => { material.map = t; });
    return { inverses, hold: { L: hold('L'), R: hold('R') }, open: pair(p, n), fist: pair(closed, closedN), material };
  });
  if (file.shiny) for (const l of looks) l.material.roughnessMap = roughness(file.shiny);
  picture(`${files}-folds.jpg`, [128, 128, 255], false, (t) => { for (const l of looks) l.material.normalMap = t; });
  const glove = (S: 'L' | 'R', level: 'near' | 'far') => {
    const g = new THREE.BufferGeometry(), p = file.metres('gp'), n = file.get('gn').slice(), index = file.get('gi').slice();
    if (S === 'R') {
      for (let i = 0; i < p.length; i += 3) { p[i] = -p[i]!; n[i] = -n[i]!; }
      for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!];
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3, true));
    g.setAttribute('color', whole('gc', 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setDrawRange(...file.glove[level]);
    return g;
  };
  return {
    file, looks, leather: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
    shared: { uv: whole('uv', 2), skinIndex: new THREE.BufferAttribute(file.get('joint'), 4), skinWeight: whole('weight', 4),
      index: new THREE.BufferAttribute(file.get('index'), 1) },
    // The painted skin is grey, 0.62 on average.
    tones: SKIN_TONES.map((c) => new THREE.BufferAttribute(Float32Array.from({ length: skin.length * 3 }, (_, i) =>
      (skin[Math.floor(i / 3)] ? [c.r, c.g, c.b][i % 3]! / 0.62 : 1)), 3)),
    geometries: new Map(),
    gloves: { L: { near: glove('L', 'near'), far: glove('L', 'far') }, R: { near: glove('R', 'near'), far: glove('R', 'far') } },
  };
}

function geometry(b: Body, look: number, tone: number, hands: 'open' | 'fist', from: Range, to: Range): THREE.BufferGeometry {
  const key = [look, tone, hands, from[0], to[0]].join();
  let g = b.geometries.get(key);
  if (!g) {
    g = new THREE.BufferGeometry();
    const [position, normal] = b.looks[look]![hands];
    const { index, ...rest } = b.shared;
    for (const [k, a] of Object.entries({ position: position!, normal: normal!, color: b.tones[tone]!, ...rest })) g.setAttribute(k, a);
    g.setIndex(index!);
    g.setDrawRange(from[0], to[0] + to[1] - from[0]);
    b.geometries.set(key, g);
  }
  return g;
}

/** Farther away than this, the simple shapes are enough. */
const FAR = 24;
/** An arm's length around the figure in any pose. */
const REACH = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.7);

export interface Wear { look: number; tone: number; gloved: 'L' | 'R' | null; bat: boolean; letters: THREE.Material | null }

/** Puts the body on the joints. Returns what takes it off again. */
export function wear(bones: Bones, b: Body, { look, tone, gloved, bat, letters }: Wear): () => void {
  const L = b.looks[look]!, skeleton = new THREE.Skeleton(b.file.bones.map((n) => bones[n]) as unknown as THREE.Bone[], L.inverses);
  bones.hold = L.hold;
  const level = (l: 'near' | 'far') => {
    const [left, body, right, lettering] = b.file.parts[l];
    const pick = (from: Range, to: Range) => geometry(b, look, tone, bat ? 'fist' : 'open', from, to);
    return { body: pick(gloved === 'L' ? body : left, gloved === 'R' ? body : right), letters: pick(lettering, lettering) };
  };
  const near = level('near'), far = level('far');
  const added: THREE.Object3D[] = [], swap: ((far: boolean) => void)[] = [];
  const skin = (part: 'body' | 'letters', material: THREE.Material) => {
    const m = new THREE.SkinnedMesh(near[part], material);
    m.bind(skeleton, new THREE.Matrix4());
    m.boundingSphere = REACH;
    m.raycast = () => {}; // clicks go to the simple shape in Rig
    bones.root.add(m);
    added.push(m);
    swap.push((f) => { m.geometry = f ? far[part] : near[part]; });
    return m;
  };
  const eye = new THREE.Vector3(), at = new THREE.Vector3();
  let isFar = false;
  skin('body', L.material).onBeforeRender = (_r, _s, camera) => {
    const now = eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(at.setFromMatrixPosition(bones.root.matrixWorld)) > FAR;
    if (now !== isFar) { isFar = now; for (const f of swap) f(now); invalidate(); }
  };
  if (letters) skin('letters', letters);
  if (gloved) {
    const g = b.gloves[gloved], m = new THREE.Mesh(g.near, b.leather);
    m.raycast = () => {};
    bones[`el${gloved}`].add(m);
    added.push(m);
    swap.push((f) => { m.geometry = f ? g.far : g.near; });
  }
  return () => { for (const m of added) m.removeFromParent(); skeleton.dispose(); };
}
