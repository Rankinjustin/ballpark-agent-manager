// What the players practice with: bags to step over, blocking sled, tackling dummy, nets, and bags of balls.
import { useMemo, type RefObject } from 'react';
import * as THREE from 'three';
import type { Gear } from '../scene';
import { at, merge, paint } from '../figureParts';
import { toTexture } from '../textures';
import { ballShape } from './ball';
import { DUMMY_R, PAD } from './drills';
import { GOLD, GREEN } from './paint';

const colour = (c: string) => new THREE.Color(c);
const green = colour(GREEN), gold = colour(GOLD), steel = colour('#3b4147'), sand = colour('#23282b');
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.Color, rx = 0) => paint(at(new THREE.BoxGeometry(w, h, d), x, y, z, rx), c);
const pipe = (r: number, long: number, x: number, y: number, z: number, c: THREE.Color, rx = 0, rz = 0) => paint(at(new THREE.CylinderGeometry(r, r, long, 12), x, y, z, rx, 0, rz), c);
const NET_W = 2.7, NET_H = 2.9;

/** Each thing's fixed part, and the part that gives way when it is hit: it turns around the ground at the thing's place. */
const SHAPES: Record<Gear['kind'], () => { fixed?: THREE.BufferGeometry; gives?: THREE.BufferGeometry }> = {
  // Lies across the way.
  bag: () => ({ fixed: merge([paint(at(new THREE.CapsuleGeometry(0.11, 0.85, 4, 10), 0, 0.1, 0, 0, 0, Math.PI / 2), green),
    ...[-0.36, 0.36].map((x) => pipe(0.114, 0.07, x, 0.1, 0, gold, 0, Math.PI / 2))]) }),
  sled: () => ({
    fixed: merge([...[-0.5, 0.5].map((x) => box(0.09, 0.1, 2, x, 0.05, 0.75, steel)), box(1.1, 0.08, 0.1, 0, 0.12, 0.05, steel), box(1.1, 0.08, 0.1, 0, 0.12, 1.6, steel),
      box(0.9, 0.16, 0.5, 0, 0.18, 1.35, sand)]),
    // The front of the pad is PAD in front of the place.
    gives: merge([box(0.6, 0.95, 2 * PAD, 0, 1.05, 0, green), box(0.61, 0.08, 2 * PAD + 0.01, 0, 1.4, 0, gold), box(0.61, 0.08, 2 * PAD + 0.01, 0, 0.7, 0, gold),
      pipe(0.045, 1.1, 0, 0.55, PAD + 0.03, steel), pipe(0.035, 1.45, 0, 0.62, 0.68, steel, -0.95)]),
  }),
  dummy: () => ({ gives: merge([pipe(DUMMY_R, 1.3, 0, 0.82, 0, green), pipe(DUMMY_R + 0.005, 0.1, 0, 1.3, 0, gold), pipe(DUMMY_R + 0.005, 0.1, 0, 0.45, 0, gold),
    paint(at(new THREE.SphereGeometry(DUMMY_R, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 1.47, 0, 0, 0, 0, 1, 0.35, 1), green),
    paint(at(new THREE.SphereGeometry(0.36, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0, 0, 0, 0, 0, 1, 0.55, 1), sand)]) }),
  net: () => ({ fixed: merge([...[-1, 1].flatMap((s) => [pipe(0.035, NET_H, (s * NET_W) / 2, NET_H / 2, 0, gold), pipe(0.03, 1.3, (s * NET_W) / 2, 0.03, 0.4, gold, Math.PI / 2)]),
    pipe(0.035, NET_W, 0, NET_H, 0, gold, 0, Math.PI / 2)]) }),
  balls: () => ({ fixed: merge([paint(at(new THREE.CylinderGeometry(0.27, 0.22, 0.3, 14), 0, 0.15, 0), green),
    ...[[-0.1, 0.02, 0.3], [0.1, 0.06, -0.4], [0, -0.11, 1.2]].map(([x, z, turn]) => at(ballShape(), x!, 0.34, z!, 0, turn, Math.PI / 2))]) }),
};
const built = new Map<Gear['kind'], ReturnType<(typeof SHAPES)[Gear['kind']]>>();
const shape = (k: Gear['kind']) => built.get(k) ?? built.set(k, SHAPES[k]()).get(k)!;

let materials: { solid: THREE.Material; net: THREE.Material } | null = null;
function paints() {
  if (materials) return materials;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 7;
  g.strokeRect(0, 0, 64, 64);
  const map = toTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(NET_W / 0.12, NET_H / 0.12);
  return (materials = { solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
    net: new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }) });
}

/** `tilts`: gets the part that gives way. */
export function GearView({ gear, tilts }: { gear: Gear; tilts: RefObject<THREE.Group> }) {
  const { fixed, gives } = useMemo(() => shape(gear.kind), [gear.kind]), { solid, net } = paints();
  return (
    <group position={[gear.x, 0, gear.z]} rotation-y={gear.yaw ?? 0}>
      {fixed && <mesh geometry={fixed} material={solid} castShadow receiveShadow />}
      {gives && <group ref={tilts}><mesh geometry={gives} material={solid} castShadow receiveShadow /></group>}
      {gear.kind === 'net' && <mesh material={net} position-y={NET_H / 2}><planeGeometry args={[NET_W, NET_H]} /></mesh>}
    </group>
  );
}
