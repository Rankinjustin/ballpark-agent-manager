// The football field: grass with its paint, the ground around it, goal posts and pylons.
import { useMemo } from 'react';
import * as THREE from 'three';
import { groundMaterial } from '../photos';
import { toTexture } from '../textures';
import { END_LINE, GOAL_LINE, SIDELINE, wallRing, YD } from './layout';
import { fieldPaint, GREEN, logoPanel, PAINT } from './paint';

const SIZE = 150;

/** Where grass is and how it is mown (see groundMaterial): stripes of 5 yards across the field. The rest is grey ground. */
function groundMap(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d')!, s = 1024 / SIZE;
  ctx.setTransform(s, 0, 0, s, 512, 512);
  ctx.fillStyle = '#000000';
  ctx.fillRect(-SIZE / 2, -SIZE / 2, SIZE, SIZE);
  // Grass up to a few metres from the wall.
  ctx.beginPath();
  wallRing().forEach((r) => ctx.lineTo(r.x - r.nx * 4.6, r.z - r.nz * 3.2));
  ctx.clip();
  for (let i = -15; i < 15; i++) {
    ctx.fillStyle = i % 2 ? '#00cc00' : '#00ff00';
    ctx.fillRect(-SIZE / 2, i * 5 * YD, SIZE, 5 * YD);
  }
  return toTexture(c, { srgb: false });
}

const POST = { bar: 3.05, half: 2.82, top: 13.7 };

/** One tube from a base behind the end line, forward and up to the bar; two uprights with ribbons. */
function Goal({ end }: { end: -1 | 1 }) {
  const { neck, pad } = useMemo(() => {
    const path = new THREE.CatmullRomCurve3([[0, 0, 2.1], [0, 1.6, 2.1], [0, 2.5, 1.7], [0, 2.95, 0.8], [0, POST.bar, 0]].map((p) => new THREE.Vector3(...p)));
    return { neck: new THREE.TubeGeometry(path, 24, 0.11, 10), pad: logoPanel(512, 256, GREEN, 0.3) };
  }, []);
  const yellow = <meshStandardMaterial color="#ffd21f" roughness={0.4} />;
  return (
    <group position={[0, 0, end * END_LINE]} rotation-y={end > 0 ? 0 : Math.PI}>
      <mesh geometry={neck} castShadow>{yellow}</mesh>
      <mesh position={[0, 1, 2.1]} rotation-y={Math.PI / 2} castShadow><cylinderGeometry args={[0.34, 0.34, 2, 20]} /><meshStandardMaterial map={pad} roughness={0.7} /></mesh>
      <mesh position={[0, POST.bar, 0]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.085, 0.085, 2 * POST.half + 0.17, 10]} />{yellow}</mesh>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * POST.half, 0, 0]}>
          <mesh position={[0, (POST.bar + POST.top) / 2, 0]} castShadow><cylinderGeometry args={[0.055, 0.075, POST.top - POST.bar, 10]} />{yellow}</mesh>
          <mesh position={[0.12, POST.top - 0.55, 0]}><boxGeometry args={[0.1, 1.05, 0.01]} /><meshStandardMaterial color="#d8432b" /></mesh>
        </group>
      ))}
    </group>
  );
}

export function Field() {
  const ground = useMemo(() => groundMaterial({ mask: groundMap(), x0: SIZE / 2, z0: -SIZE / 2, size: SIZE, paint: { map: fieldPaint(), ...PAINT } }), []);
  return (
    <group>
      <mesh material={ground} rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[SIZE, SIZE]} /></mesh>
      <Goal end={-1} />
      <Goal end={1} />
      {[-1, 1].flatMap((x) => [-END_LINE, -GOAL_LINE, GOAL_LINE, END_LINE].map((z) => (
        <mesh key={`${x}${z}`} position={[x * (SIDELINE + 0.1), 0.23, z]} castShadow><boxGeometry args={[0.1, 0.46, 0.1]} /><meshStandardMaterial color="#ff6a13" /></mesh>
      )))}
    </group>
  );
}
