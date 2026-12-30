// The seats and the fans in them, one section at a time: a section out of view isn't drawn, and one close by gets finer shapes.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { fanGeometry, seatGeometry, sections, type Seat } from './crowdParts';
import { CREAM, GOLD, NAVY, rng } from './textures';

/** Metres from the edge of a section. */
const NEAR = 16;
const FANS = 0.24;
const SHIRTS = [NAVY, NAVY, NAVY, GOLD, GOLD, CREAM, '#ffffff', '#6e7783', '#2f5fa8', '#b8292f'];
// Dark green seats, as in the Milwaukee park.
const GREENS = ['#1e5a3a', '#174a2f'];

type Shapes = Record<'seat' | 'fan', { near: THREE.BufferGeometry; far: THREE.BufferGeometry }> & { mat: THREE.Material };

function Section({ seats, seed, shapes }: { seats: Seat[]; seed: number; shapes: Shapes }) {
  const seatRef = useRef<THREE.InstancedMesh>(null);
  const fanRef = useRef<THREE.InstancedMesh>(null);
  const taken = useMemo(() => { const r = rng(seed); return seats.filter(() => r() < FANS); }, [seats, seed]);

  useLayoutEffect(() => {
    const o = new THREE.Object3D(), c = new THREE.Color(), r = rng(seed + 1);
    const fill = (m: THREE.InstancedMesh, list: Seat[], colours: string[], down: number, loose: number) => {
      list.forEach((s, i) => {
        o.position.set(s.x, s.y - down, s.z);
        o.rotation.set(0, s.yaw + (r() - 0.5) * loose, 0);
        o.scale.setScalar(1 + (r() - 0.5) * loose * 0.32);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, c.set(colours[Math.floor(r() * colours.length)]!));
      });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    };
    fill(seatRef.current!, seats, GREENS, 0, 0);
    fill(fanRef.current!, taken, SHIRTS, 0.12, 0.5);
  }, [seats, taken, seed]);

  useFrame(({ camera }) => {
    const seat = seatRef.current!, fan = fanRef.current!, s = seat.boundingSphere!;
    const size = camera.position.distanceTo(s.center) - s.radius < NEAR ? 'near' : 'far';
    seat.geometry = shapes.seat[size];
    fan.geometry = shapes.fan[size];
  });

  return (
    <>
      <instancedMesh ref={seatRef} args={[shapes.seat.far, shapes.mat, seats.length]} receiveShadow />
      <instancedMesh ref={fanRef} args={[shapes.fan.far, shapes.mat, taken.length]} receiveShadow />
    </>
  );
}

export function Crowd({ seats }: { seats: Seat[] }) {
  const parts = useMemo(() => sections(seats), [seats]);
  const shapes = useMemo<Shapes>(() => ({
    seat: { near: seatGeometry(true), far: seatGeometry(false) },
    fan: { near: fanGeometry(true), far: fanGeometry(false) },
    mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
  }), []);
  return <>{parts.map((s, i) => <Section key={i} seats={s} seed={i * 2 + 9} shapes={shapes} />)}</>;
}
