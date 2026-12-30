// Shared player-figure geometry. Each rigid body segment is one merged, vertex-coloured geometry, so a whole
// figure is about a dozen draw calls and every figure shares the same buffers and one material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three-stdlib';
import { CREAM, GOLD, NAVY, glowTexture } from './textures';

const C_NAVY = new THREE.Color(NAVY);
const C_GOLD = new THREE.Color(GOLD);
const C_PANTS = new THREE.Color(CREAM);
const C_SHOE = new THREE.Color('#15171b');
const C_LEATHER = new THREE.Color('#7b4a22');
const C_LEATHER_DARK = new THREE.Color('#4e2c12');
const C_ASH = new THREE.Color('#d8b47a');
const C_GRIP = new THREE.Color('#1d1d1d');
const C_EYE = new THREE.Color('#1a1410');
export const SKIN_TONES = ['#f1c7a3', '#d9a27a', '#b07850', '#7d5236', '#5b3a26'].map((c) => new THREE.Color(c));

/** Leg and body dimensions (metres). Hip height when standing is about 0.97. */
export const THIGH = 0.45;
export const SHIN = 0.51;
export const SHOULDER_X = 0.29;
export const SHOULDER_Y = 0.5;
export const UPPER_ARM = 0.29;

type Part = THREE.BufferGeometry;

function paint(g: Part, c: THREE.Color): Part {
  const n = g.attributes.position!.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function at(g: Part, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Part {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(m);
  return g;
}

function clean(g: Part): Part {
  // Keep only the attributes every part has, so merges line up.
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  return g.index ? g.toNonIndexed() : g;
}

function merge(parts: Part[]): Part {
  const g = mergeGeometries(parts.map(clean), false)!;
  g.computeBoundingSphere();
  return g;
}

const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);

function thigh(): Part {
  return merge([
    paint(at(capsule(0.088, 0.3), 0, -0.22, 0), C_PANTS),
    paint(at(new THREE.BoxGeometry(0.012, 0.36, 0.02), 0.088, -0.22, 0), C_NAVY), // side piping
  ]);
}

function shin(): Part {
  return merge([
    paint(at(capsule(0.072, 0.16), 0, -0.13, 0), C_PANTS),
    paint(at(new THREE.CylinderGeometry(0.066, 0.058, 0.2, 10), 0, -0.36, 0), C_NAVY),
    paint(at(new THREE.CylinderGeometry(0.067, 0.067, 0.025, 10), 0, -0.31, 0), C_GOLD),
    paint(at(new THREE.BoxGeometry(0.11, 0.07, 0.27), 0, -0.475, 0.045), C_SHOE),
    paint(at(new THREE.BoxGeometry(0.112, 0.012, 0.272), 0, -0.505, 0.045), C_GOLD), // sole trim
  ]);
}

function torso(): Part {
  const chest = new RoundedBoxGeometry(0.44, 0.52, 0.26, 3, 0.07) as unknown as Part;
  return merge([
    paint(at(chest, 0, 0.3, 0), C_NAVY),
    paint(at(new THREE.TorusGeometry(0.075, 0.018, 6, 16), 0, 0.565, 0.0, Math.PI / 2), C_GOLD), // collar
    paint(at(new THREE.CylinderGeometry(0.2, 0.2, 0.065, 16), 0, 0.02, 0, 0, 0, 0, 1, 1, 0.66), C_NAVY), // belt
    paint(at(new THREE.BoxGeometry(0.06, 0.05, 0.02), 0, 0.02, 0.135), C_GOLD), // buckle
    paint(at(new RoundedBoxGeometry(0.4, 0.17, 0.25, 2, 0.05) as unknown as Part, 0, -0.06, 0), C_PANTS), // seat
    paint(at(new THREE.BoxGeometry(0.445, 0.02, 0.265), 0, 0.045, 0), C_GOLD), // hem trim
  ]);
}

function head(skin: THREE.Color): Part {
  const crown = new THREE.SphereGeometry(0.124, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const brim = new THREE.CylinderGeometry(0.11, 0.11, 0.014, 16, 1, false, -Math.PI / 2, Math.PI);
  return merge([
    paint(at(new THREE.CylinderGeometry(0.052, 0.058, 0.12, 10), 0, 0.04, 0), skin),
    paint(at(new THREE.SphereGeometry(0.112, 16, 12), 0, 0.17, 0, 0, 0, 0, 1, 1.08, 1), skin),
    paint(at(new THREE.SphereGeometry(0.026, 6, 6), 0.11, 0.16, -0.005, 0, 0, 0, 0.6, 1, 1), skin),
    paint(at(new THREE.SphereGeometry(0.026, 6, 6), -0.11, 0.16, -0.005, 0, 0, 0, 0.6, 1, 1), skin),
    paint(at(new THREE.SphereGeometry(0.022, 6, 6), 0, 0.15, 0.108), skin), // nose
    paint(at(new THREE.SphereGeometry(0.012, 6, 6), 0.038, 0.18, 0.1), C_EYE),
    paint(at(new THREE.SphereGeometry(0.012, 6, 6), -0.038, 0.18, 0.1), C_EYE),
    paint(at(crown, 0, 0.19, -0.004, 0, 0, 0, 1, 0.9, 1.04), C_NAVY),
    paint(at(new THREE.SphereGeometry(0.014, 6, 4), 0, 0.302, 0), C_GOLD), // button
    paint(at(new THREE.TorusGeometry(0.124, 0.006, 4, 24), 0, 0.192, -0.004, Math.PI / 2), C_GOLD), // cap band
    paint(at(brim, 0, 0.19, 0.06, 0.12, 0, 0, 1, 1, 1.35), C_GOLD),
  ]);
}

function upperArm(): Part {
  return merge([
    paint(at(capsule(0.068, 0.17), 0, -0.13, 0), C_NAVY),
    paint(at(new THREE.TorusGeometry(0.07, 0.013, 6, 14), 0, -0.2, 0, Math.PI / 2), C_GOLD),
  ]);
}

function forearm(skin: THREE.Color): Part {
  return merge([
    paint(at(capsule(0.052, 0.18), 0, -0.13, 0), C_NAVY), // undershirt sleeve
    paint(at(new THREE.SphereGeometry(0.055, 10, 8), 0, -0.3, 0.01, 0, 0, 0, 0.8, 1.1, 1), skin),
  ]);
}

function glove(): Part {
  return merge([
    paint(at(new THREE.SphereGeometry(0.11, 14, 10), 0, -0.36, 0.035, 0, 0, 0, 1, 1.25, 0.5), C_LEATHER),
    paint(at(capsule(0.035, 0.08), 0.085, -0.31, 0.04, 0, 0, 0.5), C_LEATHER),
    paint(at(new THREE.TorusGeometry(0.1, 0.012, 6, 18, Math.PI), 0, -0.39, 0.05, 0, 0, Math.PI), C_LEATHER_DARK),
    paint(at(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 12), 0, -0.3, -0.02, Math.PI / 2), C_LEATHER_DARK),
  ]);
}

/** Bat along +y, knob at the origin. */
function bat(): Part {
  const prof: THREE.Vector2[] = [];
  const L = 0.86;
  const radius = (u: number) => (u < 0.03 ? 0.024 : u < 0.4 ? 0.0135 + 0.004 * u : 0.015 + 0.019 * Math.min(1, (u - 0.4) / 0.35));
  prof.push(new THREE.Vector2(0, 0));
  for (let i = 0; i <= 20; i++) { const u = i / 20; prof.push(new THREE.Vector2(radius(u), u * L)); }
  prof.push(new THREE.Vector2(0, L));
  const wood = new THREE.LatheGeometry(prof, 12);
  return merge([
    paint(wood, C_ASH),
    paint(at(new THREE.CylinderGeometry(0.0155, 0.0155, 0.22, 10), 0, 0.15, 0), C_GRIP),
  ]);
}

/** Back (left half of the jersey texture) and front (right half) lettering panels on the chest. */
function letterPanels(): THREE.BufferGeometry {
  const w = 0.34, h = 0.42;
  const back = new THREE.PlaneGeometry(w, h);
  back.rotateY(Math.PI);
  back.translate(0, 0.3, -0.1315);
  const uvB = back.attributes.uv!;
  for (let i = 0; i < uvB.count; i++) uvB.setX(i, uvB.getX(i) * 0.5);
  const front = new THREE.PlaneGeometry(w, h);
  front.translate(0, 0.3, 0.1315);
  const uvF = front.attributes.uv!;
  for (let i = 0; i < uvF.count; i++) uvF.setX(i, 0.5 + uvF.getX(i) * 0.5);
  const g = mergeGeometries([back, front], false)!;
  g.computeBoundingSphere();
  return g;
}

let cache: ReturnType<typeof build> | null = null;

function build() {
  return {
    thigh: thigh(),
    shin: shin(),
    torso: torso(),
    heads: SKIN_TONES.map(head),
    upperArm: upperArm(),
    forearms: SKIN_TONES.map(forearm),
    glove: glove(),
    bat: bat(),
    letters: letterPanels(),
    lightBall: new THREE.SphereGeometry(0.085, 14, 10),
    ring: new THREE.RingGeometry(0.42, 0.56, 40).rotateX(-Math.PI / 2),
    material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 }),
    // The shadow under his feet. The sun is high, so it is hardly longer than he is wide.
    spot: new THREE.PlaneGeometry(1.5, 1.2).rotateX(-Math.PI / 2),
    spotMaterial: new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#000000', transparent: true, opacity: 0.6,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
  };
}

export function figureParts() {
  return (cache ??= build());
}
