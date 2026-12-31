// Small shapes every figure shares: the bat, the status light, the ring and the soft shadow. The body itself is in playerBody.ts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glowTexture } from './textures';

const C_ASH = new THREE.Color('#d8b47a');
const C_GRIP = new THREE.Color('#1d1d1d');
/** In the sky's blue light; that is why they are warmer than skin. */
export const SKIN_TONES = ['#dc946a', '#c6814f', '#a0633a', '#75462c', '#50301e'].map((c) => new THREE.Color(c));

type Part = THREE.BufferGeometry;

export function paint(g: Part, c: THREE.Color): Part {
  const n = g.attributes.position!.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function at(g: Part, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Part {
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

export function merge(parts: Part[]): Part {
  const g = mergeGeometries(parts.map(clean), false)!;
  g.computeBoundingSphere();
  return g;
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

let cache: ReturnType<typeof build> | null = null;

function build() {
  return {
    bat: bat(),
    simple: new THREE.CapsuleGeometry(0.28, 1.28, 3, 10),
    simpleMaterial: new THREE.MeshStandardMaterial({ color: '#1d3157', roughness: 0.8 }),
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
